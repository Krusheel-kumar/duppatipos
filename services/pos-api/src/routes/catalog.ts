import type { FastifyInstance } from 'fastify';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { barcodeUnits, categories, invoices, products, productVariants, stores } from '../db/schema.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { generateUniqueBarcode } from '../utils/barcodeGenerator.js';

const createCategorySchema = z.object({
  parentId: z.string().uuid().optional().nullable(),
  name: z.string().min(1).max(100),
  description: z.string().optional().default(''),
  sortOrder: z.number().int().optional().default(0),
});

const createProductSchema = z.object({
  categoryId: z.string().uuid().optional().nullable(),
  subcategoryId: z.string().uuid().optional().nullable(),
  name: z.string().min(1).max(200),
  description: z.string().optional().default(''),
  sku: z.string().optional().default(''),
  barcode: z.string().optional().default(''),
  fabric: z.string().optional().default(''),
  hsnCode: z.string().optional().default('6302'),
  brand: z.string().optional().default('Duppati'),
  mrp: z.number().nonnegative(),
  basePrice: z.number().nonnegative(),
  taxRate: z.number().nonnegative().max(28).default(5),
  trackingMode: z.enum(['SERIALIZED', 'BULK']).optional().default('SERIALIZED'),
  imageUrl: z.string().optional().default(''),
  variants: z
    .array(
      z.object({
        name: z.string().min(1),
        sizeLabel: z.string().optional().default(''),
        sku: z.string().optional().default(''),
        barcode: z.string().optional().default(''),
        color: z.string().optional().default(''),
        threadCount: z.string().optional().default(''),
        dimensions: z.string().optional().default(''),
        mrp: z.number().nonnegative(),
        price: z.number().nonnegative(),
        currentStock: z.number().int().nonnegative().default(1),
      })
    )
    .optional()
    .default([]),
});

const updateProductSchema = z.object({
  categoryId: z.string().uuid().optional().nullable(),
  subcategoryId: z.string().uuid().optional().nullable(),
  name: z.string().min(1).max(200).optional(),
  description: z.string().optional(),
  fabric: z.string().optional(),
  hsnCode: z.string().optional(),
  brand: z.string().optional(),
  mrp: z.number().nonnegative().optional(),
  basePrice: z.number().nonnegative().optional(),
  taxRate: z.number().nonnegative().max(28).optional(),
  isActive: z.boolean().optional(),
});

const adjustStockSchema = z.object({
  addQuantity: z.number().int(),
});

const editBarcodeSchema = z.object({
  barcode: z.string().min(3).max(64),
});

export async function catalogRoutes(app: FastifyInstance) {
  app.get('/api/v1/categories', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.authUser!.storeId;
    const rows = await db
      .select()
      .from(categories)
      .where(and(eq(categories.storeId, storeId), eq(categories.isActive, true)))
      .orderBy(asc(categories.sortOrder), asc(categories.name));

    const mains = rows.filter((c) => !c.parentId);
    const subsByParent = new Map<string, typeof rows>();
    for (const r of rows) {
      if (r.parentId) {
        const list = subsByParent.get(r.parentId) ?? [];
        list.push(r);
        subsByParent.set(r.parentId, list);
      }
    }

    return mains.map((c) => ({
      id: c.id,
      parentId: null,
      name: c.name,
      description: c.description ?? '',
      displayOrder: c.sortOrder,
      isActive: c.isActive,
      subcategories: (subsByParent.get(c.id) ?? []).map((s) => ({
        id: s.id,
        parentId: s.parentId,
        name: s.name,
        description: s.description ?? '',
        displayOrder: s.sortOrder,
        isActive: s.isActive,
      })),
    }));
  });

  app.post('/api/v1/categories', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const parsed = createCategorySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const [created] = await db
      .insert(categories)
      .values({
        storeId: request.authUser!.storeId,
        parentId: parsed.data.parentId ?? null,
        name: parsed.data.name,
        description: parsed.data.description,
        sortOrder: parsed.data.sortOrder,
      })
      .returning();

    return reply.status(201).send({
      id: created.id,
      parentId: created.parentId,
      name: created.name,
      description: created.description ?? '',
      displayOrder: created.sortOrder,
      isActive: created.isActive,
    });
  });

  app.patch('/api/v1/categories/:id', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = createCategorySchema.partial().extend({ isActive: z.boolean().optional() }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const vals: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) vals.name = parsed.data.name;
    if (parsed.data.description !== undefined) vals.description = parsed.data.description;
    if (parsed.data.parentId !== undefined) vals.parentId = parsed.data.parentId;
    if (parsed.data.sortOrder !== undefined) vals.sortOrder = parsed.data.sortOrder;
    if (parsed.data.isActive !== undefined) vals.isActive = parsed.data.isActive;

    const [updated] = await db
      .update(categories)
      .set(vals)
      .where(and(eq(categories.id, id), eq(categories.storeId, request.authUser!.storeId)))
      .returning();

    if (!updated) return reply.status(404).send({ error: 'Category not found' });
    return {
      id: updated.id,
      parentId: updated.parentId,
      name: updated.name,
      description: updated.description ?? '',
      displayOrder: updated.sortOrder,
      isActive: updated.isActive,
    };
  });

  app.delete('/api/v1/categories/:id', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const storeId = request.authUser!.storeId;
    const [deleted] = await db
      .update(categories)
      .set({ isActive: false })
      .where(and(eq(categories.id, id), eq(categories.storeId, storeId)))
      .returning();

    if (!deleted) return reply.status(404).send({ error: 'Category not found' });
    // Also soft-deactivate child subcategories if this was a main category
    await db
      .update(categories)
      .set({ isActive: false })
      .where(and(eq(categories.parentId, id), eq(categories.storeId, storeId)));

    return { success: true, id: deleted.id };
  });

  app.get('/api/v1/products', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.authUser!.storeId;
    const query = request.query as { q?: string; barcode?: string; categoryId?: string };

    const [store] = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
    const lowStockThreshold = store?.lowStockThreshold ?? 3;

    const allCats = await db.select().from(categories).where(eq(categories.storeId, storeId));
    const catMap = new Map(allCats.map((c) => [c.id, c]));

    const prodRows = await db
      .select()
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.isActive, true)))
      .orderBy(asc(products.name));

    const prodIds = prodRows.map((p) => p.id);
    const variantRows =
      prodIds.length > 0
        ? await db
            .select()
            .from(productVariants)
            .where(and(inArray(productVariants.productId, prodIds), eq(productVariants.isActive, true)))
            .orderBy(asc(productVariants.displayOrder), asc(productVariants.name))
        : [];

    const unitRows =
      prodIds.length > 0
        ? await db.select().from(barcodeUnits).where(eq(barcodeUnits.storeId, storeId))
        : [];

    const variantsByProduct = new Map<string, typeof variantRows>();
    for (const v of variantRows) {
      const list = variantsByProduct.get(v.productId) ?? [];
      list.push(v);
      variantsByProduct.set(v.productId, list);
    }

    const unitsByVariant = new Map<string, typeof unitRows>();
    for (const u of unitRows) {
      const list = unitsByVariant.get(u.variantId) ?? [];
      list.push(u);
      unitsByVariant.set(u.variantId, list);
    }

    const search = query.q?.trim().toLowerCase();
    const barcodeFilter = query.barcode?.trim().toLowerCase();
    const categoryFilter = query.categoryId?.trim();

    return prodRows
      .filter((p) => {
        if (categoryFilter && categoryFilter !== 'cat-all') {
          if (p.categoryId !== categoryFilter && p.subcategoryId !== categoryFilter) return false;
        }
        const pVars = variantsByProduct.get(p.id) ?? [];
        if (barcodeFilter) {
          const prodMatch = p.barcode?.toLowerCase() === barcodeFilter || p.sku?.toLowerCase() === barcodeFilter;
          const varMatch = pVars.some(
            (v) =>
              v.barcode?.toLowerCase() === barcodeFilter ||
              v.sku?.toLowerCase() === barcodeFilter ||
              (unitsByVariant.get(v.id) ?? []).some((u) => u.barcode.toLowerCase() === barcodeFilter)
          );
          if (!prodMatch && !varMatch) return false;
        }
        if (search) {
          const inProd =
            p.name.toLowerCase().includes(search) ||
            (p.sku ?? '').toLowerCase().includes(search) ||
            (p.barcode ?? '').toLowerCase().includes(search) ||
            (p.fabric ?? '').toLowerCase().includes(search);
          const inVar = pVars.some(
            (v) =>
              v.name.toLowerCase().includes(search) ||
              (v.sku ?? '').toLowerCase().includes(search) ||
              (v.barcode ?? '').toLowerCase().includes(search) ||
              (unitsByVariant.get(v.id) ?? []).some((u) => u.barcode.toLowerCase().includes(search))
          );
          if (!inProd && !inVar) return false;
        }
        return true;
      })
      .map((p) => {
        const cat = p.categoryId ? catMap.get(p.categoryId) : undefined;
        const subcat = p.subcategoryId ? catMap.get(p.subcategoryId) : undefined;
        const pVars = variantsByProduct.get(p.id) ?? [];
        const taxPct = Number(p.taxRate);

        return {
          id: p.id,
          name: p.name,
          description: p.description ?? '',
          sku: p.sku ?? '',
          barcode: p.barcode ?? '',
          fabric: p.fabric ?? '',
          hsnCode: p.hsnCode ?? '',
          brand: p.brand ?? '',
          mrp: Number(p.mrp),
          basePrice: Number(p.basePrice),
          trackingMode: p.trackingMode,
          isActive: p.isActive,
          imageUrl: p.imageUrl ?? '',
          category: cat
            ? { id: cat.id, name: cat.name, description: cat.description ?? '', displayOrder: cat.sortOrder, isActive: cat.isActive }
            : undefined,
          subcategory: subcat
            ? { id: subcat.id, parentId: subcat.parentId, name: subcat.name }
            : undefined,
          taxRate: { id: `tax-${taxPct}`, name: `GST ${taxPct}%`, ratePercent: taxPct, isInclusive: false },
          variants: pVars.map((v) => {
            const vUnits = unitsByVariant.get(v.id) ?? [];
            return {
              id: v.id,
              name: v.name,
              sizeLabel: v.sizeLabel ?? '',
              sku: v.sku ?? '',
              barcode: v.barcode ?? '',
              color: v.color ?? '',
              threadCount: v.threadCount ?? '',
              dimensions: v.dimensions ?? '',
              mrp: Number(v.mrp),
              price: Number(v.price),
              currentStock: v.currentStock,
              lowStock: v.currentStock <= lowStockThreshold,
              isActive: v.isActive,
              displayOrder: v.displayOrder,
              barcodeUnits: vUnits.map((u) => ({
                id: u.id,
                barcode: u.barcode,
                status: u.status,
                soldInvoiceId: u.soldInvoiceId,
                soldAt: u.soldAt,
              })),
            };
          }),
          addOns: [],
        };
      });
  });

  app.post('/api/v1/products', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const parsed = createProductSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const storeId = request.authUser!.storeId;
    const d = parsed.data;

    try {
      const created = await db.transaction(async (tx) => {
        const existingRows = await tx
          .select({ barcode: barcodeUnits.barcode })
          .from(barcodeUnits)
          .where(eq(barcodeUnits.storeId, storeId));
        const usedCodes = new Set(existingRows.map((r) => r.barcode.toUpperCase()));

        const nextUnusedKrnCode = (): string => {
          for (let attempt = 0; attempt < 900; attempt++) {
            const code = `KRN-BS-${Math.floor(100 + Math.random() * 900)}`;
            if (!usedCodes.has(code)) {
              usedCodes.add(code);
              return code;
            }
          }
          for (let attempt = 0; attempt < 900; attempt++) {
            const code = `KRN-BS-${Math.floor(1000 + Math.random() * 9000)}`;
            if (!usedCodes.has(code)) {
              usedCodes.add(code);
              return code;
            }
          }
          const fallback = generateUniqueBarcode('KRN');
          usedCodes.add(fallback.toUpperCase());
          return fallback;
        };

        const requestedMaster = d.barcode.trim();
        if (requestedMaster && usedCodes.has(requestedMaster.toUpperCase())) {
          throw new Error(`BARCODE_EXISTS:${requestedMaster}`);
        }
        const masterBarcode = requestedMaster || nextUnusedKrnCode();
        usedCodes.add(masterBarcode.toUpperCase());

        const [prod] = await tx
          .insert(products)
          .values({
            storeId,
            categoryId: d.categoryId ?? null,
            subcategoryId: d.subcategoryId ?? null,
            name: d.name,
            description: d.description,
            sku: d.sku || masterBarcode,
            barcode: masterBarcode,
            fabric: d.fabric,
            hsnCode: d.hsnCode,
            brand: d.brand,
            mrp: d.mrp.toFixed(2),
            basePrice: d.basePrice.toFixed(2),
            taxRate: d.taxRate.toFixed(2),
            trackingMode: d.trackingMode,
            imageUrl: d.imageUrl,
          })
          .returning();

        const variantsInput =
          d.variants.length > 0
            ? d.variants
            : [
                {
                  name: 'Standard',
                  sizeLabel: '',
                  sku: prod.sku || masterBarcode,
                  barcode: masterBarcode,
                  color: '',
                  threadCount: '',
                  dimensions: '',
                  mrp: d.mrp,
                  price: d.basePrice,
                  currentStock: 1,
                },
              ];

        const insertedVariants = [];
        const generatedBarcodes = [];

        for (let idx = 0; idx < variantsInput.length; idx++) {
          const v = variantsInput[idx];
          const requestedVarCode = v.barcode?.trim();
          if (requestedVarCode && idx > 0 && usedCodes.has(requestedVarCode.toUpperCase())) {
            throw new Error(`BARCODE_EXISTS:${requestedVarCode}`);
          }
          const varBarcode = requestedVarCode || (idx === 0 ? masterBarcode : nextUnusedKrnCode());
          usedCodes.add(varBarcode.toUpperCase());

          const [insertedVar] = await tx
            .insert(productVariants)
            .values({
              productId: prod.id,
              name: v.name,
              sizeLabel: v.sizeLabel,
              sku: v.sku || varBarcode,
              barcode: varBarcode,
              color: v.color,
              threadCount: v.threadCount,
              dimensions: v.dimensions,
              mrp: v.mrp.toFixed(2),
              price: v.price.toFixed(2),
              currentStock: v.currentStock,
              displayOrder: idx + 1,
            })
            .returning();
          insertedVariants.push(insertedVar);

          const unitsCount = Math.max(1, v.currentStock);
          const unitValues = Array.from({ length: unitsCount }, (_, uIdx) => ({
            storeId,
            productId: prod.id,
            variantId: insertedVar.id,
            barcode: uIdx === 0 ? varBarcode : nextUnusedKrnCode(),
            status: 'AVAILABLE' as const,
          }));
          const insertedUnits = await tx.insert(barcodeUnits).values(unitValues).returning();
          generatedBarcodes.push(...insertedUnits);
        }

        return { product: prod, variants: insertedVariants, barcodeUnits: generatedBarcodes };
      });

      return reply.status(201).send(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('BARCODE_EXISTS:')) {
        return reply.status(409).send({ error: `Barcode "${msg.replace('BARCODE_EXISTS:', '')}" already exists` });
      }
      throw err;
    }
  });

  app.patch('/api/v1/products/:id', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updateProductSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const storeId = request.authUser!.storeId;
    const d = parsed.data;

    const updateValues: Record<string, unknown> = {};
    if (d.categoryId !== undefined) updateValues.categoryId = d.categoryId;
    if (d.subcategoryId !== undefined) updateValues.subcategoryId = d.subcategoryId;
    if (d.name !== undefined) updateValues.name = d.name;
    if (d.description !== undefined) updateValues.description = d.description;
    if (d.fabric !== undefined) updateValues.fabric = d.fabric;
    if (d.hsnCode !== undefined) updateValues.hsnCode = d.hsnCode;
    if (d.brand !== undefined) updateValues.brand = d.brand;
    if (d.mrp !== undefined) updateValues.mrp = d.mrp.toFixed(2);
    if (d.basePrice !== undefined) updateValues.basePrice = d.basePrice.toFixed(2);
    if (d.taxRate !== undefined) updateValues.taxRate = d.taxRate.toFixed(2);
    if (d.isActive !== undefined) updateValues.isActive = d.isActive;

    const [updated] = await db
      .update(products)
      .set(updateValues)
      .where(and(eq(products.id, id), eq(products.storeId, storeId)))
      .returning();

    if (!updated) return reply.status(404).send({ error: 'Product not found' });

    if (d.basePrice !== undefined || d.mrp !== undefined) {
      const varUpdate: Record<string, unknown> = {};
      if (d.basePrice !== undefined) varUpdate.price = d.basePrice.toFixed(2);
      if (d.mrp !== undefined) varUpdate.mrp = d.mrp.toFixed(2);
      await db.update(productVariants).set(varUpdate).where(eq(productVariants.productId, id));
    }

    return updated;
  });

  app.delete('/api/v1/products/:id', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const storeId = request.authUser!.storeId;
    const [deleted] = await db
      .update(products)
      .set({ isActive: false })
      .where(and(eq(products.id, id), eq(products.storeId, storeId)))
      .returning();

    if (!deleted) return reply.status(404).send({ error: 'Product not found' });

    // Free unsold AVAILABLE barcode units so the printed sticker code can be reused if re-added
    await db
      .delete(barcodeUnits)
      .where(and(eq(barcodeUnits.productId, id), eq(barcodeUnits.storeId, storeId), eq(barcodeUnits.status, 'AVAILABLE')));

    return { success: true, id: deleted.id };
  });

  app.patch('/api/v1/variants/:id/stock', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = adjustStockSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const storeId = request.authUser!.storeId;
    const addQty = parsed.data.addQuantity;

    const result = await db.transaction(async (tx) => {
      const [variant] = await tx.select().from(productVariants).where(eq(productVariants.id, id)).limit(1);
      if (!variant) return null;

      const [prod] = await tx
        .select()
        .from(products)
        .where(and(eq(products.id, variant.productId), eq(products.storeId, storeId)))
        .limit(1);
      if (!prod) return null;

      const newStock = Math.max(0, variant.currentStock + addQty);
      const [updatedVar] = await tx
        .update(productVariants)
        .set({ currentStock: newStock })
        .where(eq(productVariants.id, id))
        .returning();

      let newUnits: Array<typeof barcodeUnits.$inferSelect> = [];
      if (addQty > 0) {
        newUnits = await tx
          .insert(barcodeUnits)
          .values(
            Array.from({ length: addQty }, () => ({
              storeId,
              productId: prod.id,
              variantId: variant.id,
              barcode: generateUniqueBarcode('DUP'),
              status: 'AVAILABLE' as const,
            }))
          )
          .returning();
      }
      return { variant: updatedVar, newBarcodes: newUnits };
    });

    if (!result) return reply.status(404).send({ error: 'Variant not found' });
    return result;
  });

  // Strict piece-level barcode scan endpoint
  app.get('/api/v1/barcodes/scan/:code', { preHandler: [requireAuth] }, async (request, reply) => {
    const { code } = request.params as { code: string };
    const storeId = request.authUser!.storeId;
    const cleanCode = code.trim();

    const [unit] = await db
      .select()
      .from(barcodeUnits)
      .where(and(eq(barcodeUnits.storeId, storeId), sql`LOWER(${barcodeUnits.barcode}) = ${cleanCode.toLowerCase()}`))
      .limit(1);

    if (!unit) {
      return reply.status(404).send({ error: `Barcode "${cleanCode}" not found in inventory` });
    }

    if (unit.status === 'SOLD') {
      let soldInvoiceNumber = '';
      if (unit.soldInvoiceId) {
        const [inv] = await db.select().from(invoices).where(eq(invoices.id, unit.soldInvoiceId)).limit(1);
        soldInvoiceNumber = inv?.invoiceNumber ?? '';
      }
      return reply.status(409).send({
        code: 'BARCODE_ALREADY_USED',
        error: `Barcode "${cleanCode}" is already used (Sold${soldInvoiceNumber ? ` in ${soldInvoiceNumber}` : ''})`,
        soldInvoiceNumber,
        soldAt: unit.soldAt,
      });
    }

    if (unit.status !== 'AVAILABLE') {
      return reply.status(409).send({
        code: 'BARCODE_UNAVAILABLE',
        error: `Barcode "${cleanCode}" is currently ${unit.status}`,
      });
    }

    const [prod] = await db.select().from(products).where(eq(products.id, unit.productId)).limit(1);
    const [variant] = await db.select().from(productVariants).where(eq(productVariants.id, unit.variantId)).limit(1);

    if (!prod || !variant) {
      return reply.status(404).send({ error: 'Product data missing for barcode' });
    }

    return {
      barcodeUnitId: unit.id,
      barcode: unit.barcode,
      status: unit.status,
      product: {
        id: prod.id,
        name: prod.name,
        brand: prod.brand,
        fabric: prod.fabric,
        hsnCode: prod.hsnCode,
        taxRate: Number(prod.taxRate),
        mrp: Number(prod.mrp),
        basePrice: Number(prod.basePrice),
      },
      variant: {
        id: variant.id,
        name: variant.name,
        sizeLabel: variant.sizeLabel,
        price: Number(variant.price),
        mrp: Number(variant.mrp),
        currentStock: variant.currentStock,
      },
    };
  });

  // Dedicated row-level barcode edit endpoint
  app.patch('/api/v1/barcodes/:id', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = editBarcodeSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const storeId = request.authUser!.storeId;
    const newCode = parsed.data.barcode.trim();

    const [existing] = await db
      .select()
      .from(barcodeUnits)
      .where(and(eq(barcodeUnits.id, id), eq(barcodeUnits.storeId, storeId)))
      .limit(1);

    if (!existing) return reply.status(404).send({ error: 'Barcode record not found' });
    if (existing.status === 'SOLD') {
      return reply.status(409).send({ error: 'Cannot edit a barcode that has already been sold' });
    }

    const [conflict] = await db
      .select()
      .from(barcodeUnits)
      .where(and(eq(barcodeUnits.storeId, storeId), eq(barcodeUnits.barcode, newCode)))
      .limit(1);

    if (conflict && conflict.id !== id) {
      return reply.status(409).send({ error: `Barcode "${newCode}" already exists` });
    }

    const [updated] = await db
      .update(barcodeUnits)
      .set({ barcode: newCode })
      .where(eq(barcodeUnits.id, id))
      .returning();

    // Keep variant's primary barcode synced if it matched the old code
    await db
      .update(productVariants)
      .set({ barcode: newCode })
      .where(and(eq(productVariants.id, existing.variantId), eq(productVariants.barcode, existing.barcode)));

    return updated;
  });
}
