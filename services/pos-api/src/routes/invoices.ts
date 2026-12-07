import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { invoiceItems, invoices, payments, products, productVariants, stores } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';

const createInvoiceSchema = z.object({
  requestId: z.string().uuid().optional(),
  customerName: z.string().max(120).optional().default('Walk-in Guest'),
  customerPhone: z.string().max(20).optional().default(''),
  discountAmount: z.number().nonnegative().optional().default(0),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        variantId: z.string().uuid().optional().nullable(),
        quantity: z.number().int().positive(),
      })
    )
    .min(1, 'At least one item is required'),
  payments: z
    .array(
      z.object({
        method: z.enum(['CASH', 'UPI', 'CARD', 'OTHER']),
        amount: z.number().positive(),
        referenceNo: z.string().max(100).optional().default(''),
      })
    )
    .min(1, 'At least one payment entry is required'),
});

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function formatInvoice(
  store: typeof stores.$inferSelect,
  createdInvoice: typeof invoices.$inferSelect,
  insertedItems: (typeof invoiceItems.$inferSelect)[],
  insertedPayments: (typeof payments.$inferSelect)[],
) {
  return {
    store: {
      id: store.id,
      name: store.name,
      address: store.address,
      gstin: store.gstin,
      phone: store.phone,
    },
    invoice: {
      id: createdInvoice.id,
      invoiceNumber: createdInvoice.invoiceNumber,
      customerName: createdInvoice.customerName,
      customerPhone: createdInvoice.customerPhone,
      subtotal: Number(createdInvoice.subtotal),
      discountAmount: Number(createdInvoice.discountAmount),
      taxAmount: Number(createdInvoice.taxAmount),
      totalAmount: Number(createdInvoice.totalAmount),
      status: createdInvoice.status,
      createdAt: createdInvoice.createdAt,
      items: insertedItems.map((it) => ({
        id: it.id,
        productId: it.productId,
        variantId: it.variantId,
        itemName: it.itemName,
        variantName: it.variantName,
        sku: it.sku,
        hsnCode: it.hsnCode,
        quantity: it.quantity,
        unitPrice: Number(it.unitPrice),
        taxRate: Number(it.taxRate),
        taxAmount: Number(it.taxAmount),
        lineTotal: Number(it.lineTotal),
      })),
      payments: insertedPayments.map((p) => ({
        id: p.id,
        method: p.method,
        amount: Number(p.amount),
        referenceNo: p.referenceNo,
        createdAt: p.createdAt,
      })),
    },
  };
}

export async function invoiceRoutes(app: FastifyInstance) {
  app.post('/api/v1/invoices', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = createInvoiceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    const { storeId, userId } = request.authUser!;
    const payload = parsed.data;

    try {
      const result = await db.transaction(async (tx) => {
        // Serialize invoice numbering and repeat submissions within each store.
        const [store] = await tx.select().from(stores).where(eq(stores.id, storeId)).for('update').limit(1);
        if (!store) throw new Error('STORE_NOT_FOUND');

        if (payload.requestId) {
          const [existingInvoice] = await tx.select().from(invoices)
            .where(and(eq(invoices.id, payload.requestId), eq(invoices.storeId, storeId))).limit(1);
          if (existingInvoice) {
            if (existingInvoice.cashierId !== userId) throw new Error('SALE_REQUEST_CONFLICT');
            const existingItems = await tx.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, existingInvoice.id));
            const existingPayments = await tx.select().from(payments).where(eq(payments.invoiceId, existingInvoice.id));
            return formatInvoice(store, existingInvoice, existingItems, existingPayments);
          }
        }


        const prodIds = [...new Set(payload.items.map((i) => i.productId))];
        const prodRows = await tx
          .select()
          .from(products)
          .where(and(eq(products.storeId, storeId), inArray(products.id, prodIds)));
        const prodMap = new Map(prodRows.map((p) => [p.id, p]));

        const varIds = payload.items.map((i) => i.variantId).filter((v): v is string => Boolean(v));
        const varRows =
          varIds.length > 0
            ? await tx.select().from(productVariants).where(inArray(productVariants.id, varIds))
            : [];
        const varMap = new Map(varRows.map((v) => [v.id, v]));

        let subtotal = 0;
        let totalTax = 0;
        const computedItems: Array<{
          productId: string;
          variantId: string | null;
          itemName: string;
          variantName: string;
          sku: string;
          hsnCode: string;
          quantity: number;
          unitPrice: number;
          taxRate: number;
          taxAmount: number;
          lineTotal: number;
        }> = [];

        for (const reqItem of payload.items) {
          const prod = prodMap.get(reqItem.productId);
          if (!prod || !prod.isActive) {
            throw new Error(`PRODUCT_UNAVAILABLE:${reqItem.productId}`);
          }

          let variant = reqItem.variantId ? varMap.get(reqItem.variantId) : undefined;
          if (reqItem.variantId && (!variant || variant.productId !== prod.id || !variant.isActive)) {
            throw new Error(`VARIANT_INVALID:${reqItem.variantId}`);
          }

          const unitPrice = variant ? Number(variant.price) : Number(prod.basePrice);
          const taxRate = Number(prod.taxRate);
          const lineSub = round2(unitPrice * reqItem.quantity);
          const lineTax = round2(lineSub * (taxRate / 100));
          const lineTotal = round2(lineSub + lineTax);

          subtotal = round2(subtotal + lineSub);
          totalTax = round2(totalTax + lineTax);

          computedItems.push({
            productId: prod.id,
            variantId: variant?.id ?? null,
            itemName: prod.name,
            variantName: variant?.name ?? 'Standard',
            sku: variant?.sku || prod.sku || '',
            hsnCode: prod.hsnCode || '',
            quantity: reqItem.quantity,
            unitPrice,
            taxRate,
            taxAmount: lineTax,
            lineTotal,
          });

          if (variant) {
            const [updatedVariant] = await tx.update(productVariants)
              .set({ currentStock: sql`${productVariants.currentStock} - ${reqItem.quantity}` })
              .where(and(eq(productVariants.id, variant.id), gte(productVariants.currentStock, reqItem.quantity)))
              .returning({ id: productVariants.id });
            if (!updatedVariant) throw new Error(`OUT_OF_STOCK:${prod.name} (${variant.name})`);
          }
        }

        const discountAmount = round2(Math.min(payload.discountAmount, subtotal + totalTax));
        const totalAmount = round2(Math.max(0, subtotal + totalTax - discountAmount));
        const paidTotal = round2(payload.payments.reduce((acc, p) => acc + p.amount, 0));

        if (payload.requestId && paidTotal !== totalAmount) {
          throw new Error('SALE_TOTAL_CHANGED');
        }
        if (paidTotal + 0.01 < totalAmount) {
          throw new Error(`INSUFFICIENT_PAYMENT:${paidTotal}:${totalAmount}`);
        }

        // Generate sequential invoice number for the store
        const year = new Date().getFullYear();
        const [{ count }] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(invoices)
          .where(eq(invoices.storeId, storeId));
        const seq = String(count + 1).padStart(4, '0');
        const invoiceNumber = `${store.invoicePrefix || 'INV'}-${year}-${seq}`;

        const [createdInvoice] = await tx
          .insert(invoices)
          .values({
            id: payload.requestId,
            storeId,
            cashierId: userId,
            invoiceNumber,
            customerName: payload.customerName || 'Walk-in Guest',
            customerPhone: payload.customerPhone || '',
            subtotal: subtotal.toFixed(2),
            discountAmount: discountAmount.toFixed(2),
            taxAmount: totalTax.toFixed(2),
            totalAmount: totalAmount.toFixed(2),
            status: 'PAID',
          })
          .returning();

        const insertedItems = await tx
          .insert(invoiceItems)
          .values(
            computedItems.map((it) => ({
              invoiceId: createdInvoice.id,
              productId: it.productId,
              variantId: it.variantId,
              itemName: it.itemName,
              variantName: it.variantName,
              sku: it.sku,
              hsnCode: it.hsnCode,
              quantity: it.quantity,
              unitPrice: it.unitPrice.toFixed(2),
              taxRate: it.taxRate.toFixed(2),
              taxAmount: it.taxAmount.toFixed(2),
              lineTotal: it.lineTotal.toFixed(2),
            }))
          )
          .returning();

        const insertedPayments = await tx
          .insert(payments)
          .values(
            payload.payments.map((p) => ({
              invoiceId: createdInvoice.id,
              method: p.method,
              amount: p.amount.toFixed(2),
              referenceNo: p.referenceNo,
            }))
          )
          .returning();

        return formatInvoice(store, createdInvoice, insertedItems, insertedPayments);
      });

      return reply.status(201).send(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create invoice';
      if (msg === 'SALE_TOTAL_CHANGED') {
        return reply.status(409).send({ error: 'Item prices or tax changed. Reload items and rescan before recording payment.' });
      }
      if (msg.startsWith('OUT_OF_STOCK:')) {
        return reply.status(409).send({ error: `Insufficient stock for ${msg.slice('OUT_OF_STOCK:'.length)}.` });
      }
      if (msg === 'SALE_REQUEST_CONFLICT') {
        return reply.status(409).send({ error: 'This sale request belongs to another cashier.' });
      }
      if (msg.startsWith('PRODUCT_UNAVAILABLE') || msg.startsWith('VARIANT_INVALID') || msg.startsWith('INSUFFICIENT_PAYMENT')) {
        return reply.status(400).send({ error: msg });
      }
      request.log.error(err);
      return reply.status(500).send({ error: 'Internal server error while creating invoice' });
    }
  });

  app.get('/api/v1/invoices', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.authUser!.storeId;
    const rows = await db
      .select()
      .from(invoices)
      .where(eq(invoices.storeId, storeId))
      .orderBy(desc(invoices.createdAt))
      .limit(50);

    return rows.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      customerName: inv.customerName,
      customerPhone: inv.customerPhone,
      subtotal: Number(inv.subtotal),
      discountAmount: Number(inv.discountAmount),
      taxAmount: Number(inv.taxAmount),
      totalAmount: Number(inv.totalAmount),
      status: inv.status,
      createdAt: inv.createdAt,
    }));
  });

  app.get('/api/v1/invoices/:invoiceNumber', { preHandler: [requireAuth] }, async (request, reply) => {
    const storeId = request.authUser!.storeId;
    const { invoiceNumber } = request.params as { invoiceNumber: string };

    const [inv] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.storeId, storeId), eq(invoices.invoiceNumber, invoiceNumber)))
      .limit(1);

    if (!inv) {
      return reply.status(404).send({ error: 'Invoice not found' });
    }

    const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
    const pays = await db.select().from(payments).where(eq(payments.invoiceId, inv.id));
    const [store] = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);

    return {
      store,
      invoice: {
        ...inv,
        subtotal: Number(inv.subtotal),
        discountAmount: Number(inv.discountAmount),
        taxAmount: Number(inv.taxAmount),
        totalAmount: Number(inv.totalAmount),
        items: items.map((it) => ({
          ...it,
          unitPrice: Number(it.unitPrice),
          taxRate: Number(it.taxRate),
          taxAmount: Number(it.taxAmount),
          lineTotal: Number(it.lineTotal),
        })),
        payments: pays.map((p) => ({
          ...p,
          amount: Number(p.amount),
        })),
      },
    };
  });

  // Public customer-facing digital bill endpoint
  app.get('/api/v1/public/bills/:invoiceNumber', async (request, reply) => {
    const { invoiceNumber } = request.params as { invoiceNumber: string };
    const [inv] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.invoiceNumber, invoiceNumber))
      .limit(1);

    if (!inv) {
      return reply.status(404).send({ error: 'Digital bill not found' });
    }

    const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
    const pays = await db.select().from(payments).where(eq(payments.invoiceId, inv.id));
    const [store] = await db.select().from(stores).where(eq(stores.id, inv.storeId)).limit(1);

    return {
      store: store
        ? { name: store.name, address: store.address, gstin: store.gstin, phone: store.phone }
        : null,
      invoice: {
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customerName,
        customerPhone: inv.customerPhone,
        subtotal: Number(inv.subtotal),
        discountAmount: Number(inv.discountAmount),
        taxAmount: Number(inv.taxAmount),
        totalAmount: Number(inv.totalAmount),
        status: inv.status,
        createdAt: inv.createdAt,
        items: items.map((it) => ({
          itemName: it.itemName,
          variantName: it.variantName,
          hsnCode: it.hsnCode,
          quantity: it.quantity,
          unitPrice: Number(it.unitPrice),
          taxRate: Number(it.taxRate),
          taxAmount: Number(it.taxAmount),
          lineTotal: Number(it.lineTotal),
        })),
        payments: pays.map((p) => ({
          method: p.method,
          amount: Number(p.amount),
        })),
      },
    };
  });
}
