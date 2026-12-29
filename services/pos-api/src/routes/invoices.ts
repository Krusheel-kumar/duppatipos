import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import {
  sendCustomerDigitalBillWhatsApp,
  sendOwnerSaleAlertWhatsApp,
  verifySignedBillToken,
} from '../services/whatsappService.js';
import {
  barcodeUnits,
  customers,
  heldBills,
  invoiceCounters,
  invoiceItems,
  invoices,
  payments,
  products,
  productVariants,
  returnItems,
  returns,
  stores,
} from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';

const createInvoiceSchema = z.object({
  customerName: z.string().max(120).optional().default('Walk-in Guest'),
  customerPhone: z.string().max(20).optional().default(''),
  discountAmount: z.number().nonnegative().optional().default(0),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        variantId: z.string().uuid().optional().nullable(),
        barcodeUnitId: z.string().uuid().optional().nullable(),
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

const returnInvoiceSchema = z.object({
  reason: z.string().max(200).optional().default('Size / Color Exchange'),
  refundMethod: z.enum(['CASH', 'UPI', 'STORE_CREDIT']).optional().default('STORE_CREDIT'),
  restockBarcodes: z.boolean().optional().default(true),
  items: z
    .array(
      z.object({
        invoiceItemId: z.string().uuid(),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
});

const holdBillSchema = z.object({
  label: z.string().max(120).optional().default('Held Customer Bill'),
  customerName: z.string().max(120).optional().default(''),
  customerPhone: z.string().max(20).optional().default(''),
  items: z.array(z.any()).min(1),
});

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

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
        const [store] = await tx.select().from(stores).where(eq(stores.id, storeId)).limit(1);
        if (!store) throw new Error('STORE_NOT_FOUND');

        // Lock & verify any piece-level barcodeUnits passed in the bill
        const unitIds = payload.items
          .map((i) => i.barcodeUnitId)
          .filter((id): id is string => Boolean(id));

        const lockedUnitsMap = new Map<string, typeof barcodeUnits.$inferSelect>();
        if (unitIds.length > 0) {
          const uniqueUnitIds = [...new Set(unitIds)];
          if (uniqueUnitIds.length !== unitIds.length) {
            throw new Error('BARCODE_DUPLICATE_IN_CART');
          }

          const lockedRows = await tx
            .select()
            .from(barcodeUnits)
            .where(and(eq(barcodeUnits.storeId, storeId), inArray(barcodeUnits.id, uniqueUnitIds)))
            .for('update');

          for (const u of lockedRows) {
            if (u.status !== 'AVAILABLE') {
              throw new Error(`BARCODE_ALREADY_USED:${u.barcode}`);
            }
            lockedUnitsMap.set(u.id, u);
          }

          for (const uid of uniqueUnitIds) {
            if (!lockedUnitsMap.has(uid)) {
              throw new Error(`BARCODE_NOT_FOUND:${uid}`);
            }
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
          barcodeUnitId: string | null;
          barcodeSnapshot: string;
          itemName: string;
          variantName: string;
          sku: string;
          hsnCode: string;
          quantity: number;
          unitPrice: number;
          taxRate: number;
          taxAmount: number;
          cgstAmount: number;
          sgstAmount: number;
          lineTotal: number;
        }> = [];

        for (const reqItem of payload.items) {
          const prod = prodMap.get(reqItem.productId);
          if (!prod || !prod.isActive) {
            throw new Error(`PRODUCT_UNAVAILABLE:${reqItem.productId}`);
          }

          const variant = reqItem.variantId ? varMap.get(reqItem.variantId) : undefined;
          if (reqItem.variantId && (!variant || variant.productId !== prod.id)) {
            throw new Error(`VARIANT_INVALID:${reqItem.variantId}`);
          }

          let unit = reqItem.barcodeUnitId ? lockedUnitsMap.get(reqItem.barcodeUnitId) : undefined;
          // If added via catalog pill without scanning a specific sticker, auto-claim next AVAILABLE unit(s) (FIFO)
          if (!unit && variant && prod.trackingMode === 'SERIALIZED') {
            const fifoUnits = await tx
              .select()
              .from(barcodeUnits)
              .where(
                and(
                  eq(barcodeUnits.storeId, storeId),
                  eq(barcodeUnits.variantId, variant.id),
                  eq(barcodeUnits.status, 'AVAILABLE')
                )
              )
              .limit(reqItem.quantity)
              .for('update');
            for (const fu of fifoUnits) {
              lockedUnitsMap.set(fu.id, fu);
            }
            unit = fifoUnits[0];
          }
          const unitPrice = variant ? Number(variant.price) : Number(prod.basePrice);
          const taxRate = Number(prod.taxRate);
          const lineSub = round2(unitPrice * reqItem.quantity);
          const lineTax = round2(lineSub * (taxRate / 100));
          const halfTax = round2(lineTax / 2);
          const sgst = round2(lineTax - halfTax);
          const lineTotal = round2(lineSub + lineTax);

          subtotal = round2(subtotal + lineSub);
          totalTax = round2(totalTax + lineTax);

          computedItems.push({
            productId: prod.id,
            variantId: variant?.id ?? null,
            barcodeUnitId: unit?.id ?? null,
            barcodeSnapshot: unit?.barcode || variant?.barcode || prod.barcode || '',
            itemName: prod.name,
            variantName: variant?.name ?? 'Standard',
            sku: variant?.sku || prod.sku || '',
            hsnCode: prod.hsnCode || '',
            quantity: reqItem.quantity,
            unitPrice,
            taxRate,
            taxAmount: lineTax,
            cgstAmount: halfTax,
            sgstAmount: sgst,
            lineTotal,
          });

          if (variant) {
            await tx
              .update(productVariants)
              .set({
                currentStock: sql`GREATEST(0, ${productVariants.currentStock} - ${reqItem.quantity})`,
              })
              .where(eq(productVariants.id, variant.id));
          }
        }

        const discountAmount = round2(Math.min(payload.discountAmount, subtotal + totalTax));
        const totalAmount = round2(Math.max(0, subtotal + totalTax - discountAmount));
        const paidTotal = round2(payload.payments.reduce((acc, p) => acc + p.amount, 0));

        if (paidTotal + 0.01 < totalAmount) {
          throw new Error(`INSUFFICIENT_PAYMENT:${paidTotal}:${totalAmount}`);
        }

        const totalCgst = round2(totalTax / 2);
        const totalSgst = round2(totalTax - totalCgst);

        // Concurrency-safe atomic sequence increment (initializes from existing count if counter row is new)
        const year = new Date().getFullYear();
        const [{ existingCount }] = await tx
          .select({ existingCount: sql<number>`count(*)::int` })
          .from(invoices)
          .where(eq(invoices.storeId, storeId));

        const [counter] = await tx
          .insert(invoiceCounters)
          .values({ storeId, year, lastSeq: existingCount + 1 })
          .onConflictDoUpdate({
            target: [invoiceCounters.storeId, invoiceCounters.year],
            set: { lastSeq: sql`GREATEST(${invoiceCounters.lastSeq} + 1, ${existingCount + 1})` },
          })
          .returning();

        const seq = String(counter.lastSeq).padStart(4, '0');
        const invoiceNumber = `${store.invoicePrefix || 'INV'}-${year}-${seq}`;

        // Upsert customer if phone provided
        let customerId: string | null = null;
        const cleanPhone = payload.customerPhone.trim();
        if (cleanPhone.length >= 6) {
          const [cust] = await tx
            .insert(customers)
            .values({
              storeId,
              phone: cleanPhone,
              name: payload.customerName.trim() || 'Valued Guest',
            })
            .onConflictDoUpdate({
              target: [customers.storeId, customers.phone],
              set: { name: payload.customerName.trim() || sql`${customers.name}` },
            })
            .returning();
          customerId = cust.id;
        }

        const [createdInvoice] = await tx
          .insert(invoices)
          .values({
            storeId,
            cashierId: userId,
            customerId,
            invoiceNumber,
            customerName: payload.customerName || 'Walk-in Guest',
            customerPhone: cleanPhone,
            subtotal: subtotal.toFixed(2),
            discountAmount: discountAmount.toFixed(2),
            taxAmount: totalTax.toFixed(2),
            cgstAmount: totalCgst.toFixed(2),
            sgstAmount: totalSgst.toFixed(2),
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
              barcodeUnitId: it.barcodeUnitId,
              barcodeSnapshot: it.barcodeSnapshot,
              itemName: it.itemName,
              variantName: it.variantName,
              sku: it.sku,
              hsnCode: it.hsnCode,
              quantity: it.quantity,
              unitPrice: it.unitPrice.toFixed(2),
              taxRate: it.taxRate.toFixed(2),
              taxAmount: it.taxAmount.toFixed(2),
              cgstAmount: it.cgstAmount.toFixed(2),
              sgstAmount: it.sgstAmount.toFixed(2),
              lineTotal: it.lineTotal.toFixed(2),
            }))
          )
          .returning();

        // Mark scanned piece barcodes as SOLD
        if (lockedUnitsMap.size > 0) {
          await tx
            .update(barcodeUnits)
            .set({
              status: 'SOLD',
              soldInvoiceId: createdInvoice.id,
              soldAt: new Date(),
            })
            .where(inArray(barcodeUnits.id, [...lockedUnitsMap.keys()]));
        }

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

        return {
          store: {
            id: store.id,
            name: store.name,
            address: store.address,
            gstin: store.gstin,
            phone: store.phone,
            receiptTitle: store.receiptTitle,
            receiptFooter: store.receiptFooter,
            receiptLogoUrl: store.receiptLogoUrl,
            receiptOptions: store.receiptOptions,
          },
          invoice: {
            id: createdInvoice.id,
            invoiceNumber: createdInvoice.invoiceNumber,
            customerName: createdInvoice.customerName,
            customerPhone: createdInvoice.customerPhone,
            subtotal: Number(createdInvoice.subtotal),
            discountAmount: Number(createdInvoice.discountAmount),
            taxAmount: Number(createdInvoice.taxAmount),
            cgstAmount: Number(createdInvoice.cgstAmount),
            sgstAmount: Number(createdInvoice.sgstAmount),
            totalAmount: Number(createdInvoice.totalAmount),
            status: createdInvoice.status,
            createdAt: createdInvoice.createdAt,
            items: insertedItems.map((it) => ({
              id: it.id,
              productId: it.productId,
              variantId: it.variantId,
              barcodeUnitId: it.barcodeUnitId,
              barcodeSnapshot: it.barcodeSnapshot,
              itemName: it.itemName,
              variantName: it.variantName,
              sku: it.sku,
              hsnCode: it.hsnCode,
              quantity: it.quantity,
              unitPrice: Number(it.unitPrice),
              taxRate: Number(it.taxRate),
              taxAmount: Number(it.taxAmount),
              cgstAmount: Number(it.cgstAmount),
              sgstAmount: Number(it.sgstAmount),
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
      });

      if (result.invoice.customerPhone) {
        void sendCustomerDigitalBillWhatsApp({
          customerName: result.invoice.customerName,
          customerPhone: result.invoice.customerPhone,
          storeName: result.store?.name || 'Duppati',
          invoiceNumber: result.invoice.invoiceNumber,
          createdAt: result.invoice.createdAt,
          totalAmount: result.invoice.totalAmount,
        });
      }

      void sendOwnerSaleAlertWhatsApp({
        invoiceNumber: result.invoice.invoiceNumber,
        createdAt: result.invoice.createdAt,
        customerName: result.invoice.customerName,
        customerPhone: result.invoice.customerPhone,
        totalAmount: result.invoice.totalAmount,
        paymentMode: result.invoice.payments?.[0]?.method || 'PAID',
        items: result.invoice.items,
      });

      return reply.status(201).send(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create invoice';
      if (msg.startsWith('BARCODE_ALREADY_USED:') || msg === 'BARCODE_DUPLICATE_IN_CART') {
        return reply.status(409).send({ code: 'BARCODE_ALREADY_USED', error: msg });
      }
      if (
        msg.startsWith('PRODUCT_UNAVAILABLE') ||
        msg.startsWith('VARIANT_INVALID') ||
        msg.startsWith('INSUFFICIENT_PAYMENT') ||
        msg.startsWith('BARCODE_NOT_FOUND')
      ) {
        return reply.status(400).send({ error: msg });
      }
      request.log.error(err);
      return reply.status(500).send({ error: 'Internal server error while creating invoice' });
    }
  });

  // Return / Exchange Endpoint (Restores stock & piece barcodes)
  app.post('/api/v1/invoices/:invoiceNumber/return', { preHandler: [requireAuth] }, async (request, reply) => {
    const { invoiceNumber } = request.params as { invoiceNumber: string };
    const parsed = returnInvoiceSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const storeId = request.authUser!.storeId;
    const d = parsed.data;

    try {
      const result = await db.transaction(async (tx) => {
        const [inv] = await tx
          .select()
          .from(invoices)
          .where(and(eq(invoices.storeId, storeId), eq(invoices.invoiceNumber, invoiceNumber)))
          .limit(1);
        if (!inv) throw new Error('INVOICE_NOT_FOUND');

        const invItems = await tx.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
        const itemMap = new Map(invItems.map((it) => [it.id, it]));

        let totalRefund = 0;
        const retItemsToInsert: Array<{
          invoiceItemId: string;
          barcodeUnitId: string | null;
          quantity: number;
          refundAmount: string;
        }> = [];

        for (const reqRet of d.items) {
          const item = itemMap.get(reqRet.invoiceItemId);
          if (!item || reqRet.quantity > item.quantity) {
            throw new Error(`INVALID_RETURN_ITEM:${reqRet.invoiceItemId}`);
          }
          const perUnitTotal = Number(item.lineTotal) / item.quantity;
          const itemRefund = round2(perUnitTotal * reqRet.quantity);
          totalRefund = round2(totalRefund + itemRefund);

          if (item.variantId) {
            await tx
              .update(productVariants)
              .set({ currentStock: sql`${productVariants.currentStock} + ${reqRet.quantity}` })
              .where(eq(productVariants.id, item.variantId));
          }

          if (item.barcodeUnitId) {
            await tx
              .update(barcodeUnits)
              .set({
                status: d.restockBarcodes ? 'AVAILABLE' : 'RETURNED',
                soldInvoiceId: null,
                soldAt: null,
              })
              .where(eq(barcodeUnits.id, item.barcodeUnitId));
          }

          retItemsToInsert.push({
            invoiceItemId: item.id,
            barcodeUnitId: item.barcodeUnitId,
            quantity: reqRet.quantity,
            refundAmount: itemRefund.toFixed(2),
          });
        }

        const returnNumber = `RET-${inv.invoiceNumber}`;
        const [createdReturn] = await tx
          .insert(returns)
          .values({
            storeId,
            invoiceId: inv.id,
            returnNumber,
            reason: d.reason,
            refundMethod: d.refundMethod,
            refundAmount: totalRefund.toFixed(2),
          })
          .returning();

        await tx.insert(returnItems).values(
          retItemsToInsert.map((ri) => ({
            returnId: createdReturn.id,
            ...ri,
          }))
        );

        const newStatus = totalRefund + 0.01 >= Number(inv.totalAmount) ? 'RETURNED' : 'PARTIAL_RETURN';
        await tx.update(invoices).set({ status: newStatus }).where(eq(invoices.id, inv.id));

        return {
          returnRecord: {
            ...createdReturn,
            refundAmount: Number(createdReturn.refundAmount),
          },
          invoiceStatus: newStatus,
        };
      });

      return reply.status(201).send(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Return failed';
      if (msg === 'INVOICE_NOT_FOUND') return reply.status(404).send({ error: msg });
      if (msg.startsWith('INVALID_RETURN_ITEM')) return reply.status(400).send({ error: msg });
      request.log.error(err);
      return reply.status(500).send({ error: 'Internal server error during return' });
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
      cgstAmount: Number(inv.cgstAmount),
      sgstAmount: Number(inv.sgstAmount),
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

    if (!inv) return reply.status(404).send({ error: 'Invoice not found' });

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
        cgstAmount: Number(inv.cgstAmount),
        sgstAmount: Number(inv.sgstAmount),
        totalAmount: Number(inv.totalAmount),
        items: items.map((it) => ({
          ...it,
          unitPrice: Number(it.unitPrice),
          taxRate: Number(it.taxRate),
          taxAmount: Number(it.taxAmount),
          cgstAmount: Number(it.cgstAmount),
          sgstAmount: Number(it.sgstAmount),
          lineTotal: Number(it.lineTotal),
        })),
        payments: pays.map((p) => ({ ...p, amount: Number(p.amount) })),
      },
    };
  });

  app.get('/api/v1/public/bills/:invoiceNumber', async (request, reply) => {
    const { invoiceNumber: rawTokenOrInv } = request.params as { invoiceNumber: string };
    const verifiedInvoiceNumber = verifySignedBillToken(rawTokenOrInv);
    if (!verifiedInvoiceNumber) {
      return reply.status(403).send({ error: 'Invalid or unauthorized digital bill link' });
    }
    const [inv] = await db.select().from(invoices).where(eq(invoices.invoiceNumber, verifiedInvoiceNumber)).limit(1);
    if (!inv) return reply.status(404).send({ error: 'Digital bill not found' });

    const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
    const pays = await db.select().from(payments).where(eq(payments.invoiceId, inv.id));
    const [store] = await db.select().from(stores).where(eq(stores.id, inv.storeId)).limit(1);

    return {
      store: store
        ? {
            name: store.name,
            address: store.address,
            gstin: store.gstin,
            phone: store.phone,
            receiptTitle: store.receiptTitle,
            receiptFooter: store.receiptFooter,
            receiptLogoUrl: store.receiptLogoUrl,
          }
        : null,
      invoice: {
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customerName,
        customerPhone: inv.customerPhone,
        subtotal: Number(inv.subtotal),
        discountAmount: Number(inv.discountAmount),
        taxAmount: Number(inv.taxAmount),
        cgstAmount: Number(inv.cgstAmount),
        sgstAmount: Number(inv.sgstAmount),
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
          cgstAmount: Number(it.cgstAmount),
          sgstAmount: Number(it.sgstAmount),
          lineTotal: Number(it.lineTotal),
        })),
        payments: pays.map((p) => ({ method: p.method, amount: Number(p.amount) })),
      },
    };
  });

  app.post('/api/v1/invoices/:invoiceNumber/whatsapp', { preHandler: [requireAuth] }, async (request, reply) => {
    const { invoiceNumber } = request.params as { invoiceNumber: string };
    const body = (request.body as { phone?: string; customerName?: string } | undefined) || {};
    const storeId = request.authUser!.storeId;

    const [inv] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.storeId, storeId), eq(invoices.invoiceNumber, invoiceNumber)))
      .limit(1);
    if (!inv) return reply.status(404).send({ error: 'Invoice not found' });

    const [store] = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
    const targetPhone = body.phone || inv.customerPhone;
    const sendResult = await sendCustomerDigitalBillWhatsApp({
      customerName: body.customerName || inv.customerName,
      customerPhone: targetPhone,
      storeName: store?.name || 'Duppati',
      invoiceNumber: inv.invoiceNumber,
      createdAt: inv.createdAt,
      totalAmount: Number(inv.totalAmount),
    });

    if (!sendResult.sent) {
      return reply.status(sendResult.skipped ? 400 : 502).send({
        error: sendResult.reason || 'Failed to send WhatsApp digital bill',
        ...sendResult,
      });
    }

    return { ok: true, invoiceNumber: inv.invoiceNumber };
  });

  // Hold / Park Bill Endpoints
  app.get('/api/v1/held-bills', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.authUser!.storeId;
    return db.select().from(heldBills).where(eq(heldBills.storeId, storeId)).orderBy(desc(heldBills.createdAt));
  });

  app.post('/api/v1/held-bills', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = holdBillSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const { storeId, userId } = request.authUser!;
    const [created] = await db
      .insert(heldBills)
      .values({
        storeId,
        cashierId: userId,
        label: parsed.data.label,
        customerName: parsed.data.customerName,
        customerPhone: parsed.data.customerPhone,
        itemsJson: parsed.data.items,
      })
      .returning();

    return reply.status(201).send(created);
  });

  app.delete('/api/v1/held-bills/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const storeId = request.authUser!.storeId;
    const [deleted] = await db
      .delete(heldBills)
      .where(and(eq(heldBills.id, id), eq(heldBills.storeId, storeId)))
      .returning();
    if (!deleted) return reply.status(404).send({ error: 'Held bill not found' });
    return { success: true };
  });

  // Customer Phone Lookup
  app.get('/api/v1/customers/lookup', { preHandler: [requireAuth] }, async (request, reply) => {
    const storeId = request.authUser!.storeId;
    const { phone } = request.query as { phone?: string };
    if (!phone || phone.trim().length < 6) {
      return reply.status(400).send({ error: 'Valid phone query param is required' });
    }
    const cleanPhone = phone.trim();
    const [cust] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.storeId, storeId), eq(customers.phone, cleanPhone)))
      .limit(1);

    if (!cust) return { found: false, customer: null };

    const pastBills = await db
      .select({ invoiceNumber: invoices.invoiceNumber, totalAmount: invoices.totalAmount, createdAt: invoices.createdAt })
      .from(invoices)
      .where(and(eq(invoices.storeId, storeId), eq(invoices.customerId, cust.id)))
      .orderBy(desc(invoices.createdAt))
      .limit(5);

    return {
      found: true,
      customer: { id: cust.id, name: cust.name, phone: cust.phone },
      recentInvoices: pastBills.map((b) => ({ ...b, totalAmount: Number(b.totalAmount) })),
    };
  });
}
