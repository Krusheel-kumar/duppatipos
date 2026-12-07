import type { FastifyInstance } from 'fastify';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { categories, products, productVariants } from '../db/schema.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';

const createCategorySchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().optional().default(''),
  sortOrder: z.number().int().optional().default(0),
});

const createProductSchema = z.object({
  categoryId: z.string().uuid().optional().nullable(),
  name: z.string().min(1).max(200),
  description: z.string().optional().default(''),
  sku: z.string().optional().default(''),
  barcode: z.string().optional().default(''),
  fabric: z.string().optional().default(''),
  hsnCode: z.string().optional().default('6302'),
  brand: z.string().optional().default('Krunnex'),
  mrp: z.number().nonnegative(),
  basePrice: z.number().nonnegative(),
  taxRate: z.number().nonnegative().max(28).default(5),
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
        currentStock: z.number().int().nonnegative().default(0),
      })
    )
    .optional()
    .default([]),
});

export async function catalogRoutes(app: FastifyInstance) {
  app.get('/api/v1/categories', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.authUser!.storeId;
    const rows = await db
      .select()
      .from(categories)
      .where(and(eq(categories.storeId, storeId), eq(categories.isActive, true)))
      .orderBy(asc(categories.sortOrder), asc(categories.name));

    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? '',
      displayOrder: c.sortOrder,
      isActive: c.isActive,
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
        name: parsed.data.name,
        description: parsed.data.description,
        sortOrder: parsed.data.sortOrder,
      })
      .returning();

    return reply.status(201).send({
      id: created.id,
      name: created.name,
      description: created.description ?? '',
      displayOrder: created.sortOrder,
      isActive: created.isActive,
    });
  });

  app.get('/api/v1/products', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.authUser!.storeId;
    const query = request.query as { q?: string; barcode?: string; categoryId?: string };

    const allCats = await db.select().from(categories).where(eq(categories.storeId, storeId));
    const catMap = new Map(allCats.map((c) => [c.id, c]));

    const prodRows = await db
      .select()
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.isActive, true)))
      .orderBy(asc(products.name));

    const variantRows = await db
      .select()
      .from(productVariants)
      .where(eq(productVariants.isActive, true))
      .orderBy(asc(productVariants.displayOrder), asc(productVariants.name));

    const variantsByProduct = new Map<string, typeof variantRows>();
    for (const v of variantRows) {
      const list = variantsByProduct.get(v.productId) ?? [];
      list.push(v);
      variantsByProduct.set(v.productId, list);
    }

    const search = query.q?.trim().toLowerCase();
    const barcodeFilter = query.barcode?.trim().toLowerCase();
    const categoryFilter = query.categoryId?.trim();

    const mapped = prodRows
      .filter((p) => {
        if (categoryFilter && categoryFilter !== 'cat-all' && p.categoryId !== categoryFilter) {
          return false;
        }
        const pVars = variantsByProduct.get(p.id) ?? [];
        if (barcodeFilter) {
          const prodMatch = p.barcode?.toLowerCase() === barcodeFilter || p.sku?.toLowerCase() === barcodeFilter;
          const varMatch = pVars.some(
            (v) => v.barcode?.toLowerCase() === barcodeFilter || v.sku?.toLowerCase() === barcodeFilter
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
              (v.barcode ?? '').toLowerCase().includes(search)
          );
          if (!inProd && !inVar) return false;
        }
        return true;
      })
      .map((p) => {
        const cat = p.categoryId ? catMap.get(p.categoryId) : undefined;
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
          isActive: p.isActive,
          imageUrl: p.imageUrl ?? '',
          category: cat
            ? {
                id: cat.id,
                name: cat.name,
                description: cat.description ?? '',
                displayOrder: cat.sortOrder,
                isActive: cat.isActive,
              }
            : undefined,
          taxRate: {
            id: `tax-${taxPct}`,
            name: `GST ${taxPct}%`,
            ratePercent: taxPct,
            isInclusive: false,
          },
          variants: pVars.map((v) => ({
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
            isActive: v.isActive,
            displayOrder: v.displayOrder,
          })),
          addOns: [],
        };
      });

    return mapped;
  });

  app.post('/api/v1/products', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const parsed = createProductSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const storeId = request.authUser!.storeId;
    const d = parsed.data;

    const created = await db.transaction(async (tx) => {
      const [prod] = await tx
        .insert(products)
        .values({
          storeId,
          categoryId: d.categoryId ?? null,
          name: d.name,
          description: d.description,
          sku: d.sku,
          barcode: d.barcode,
          fabric: d.fabric,
          hsnCode: d.hsnCode,
          brand: d.brand,
          mrp: d.mrp.toFixed(2),
          basePrice: d.basePrice.toFixed(2),
          taxRate: d.taxRate.toFixed(2),
          imageUrl: d.imageUrl,
        })
        .returning();

      const variantsToInsert =
        d.variants.length > 0
          ? d.variants.map((v, idx) => ({
              productId: prod.id,
              name: v.name,
              sizeLabel: v.sizeLabel,
              sku: v.sku || d.sku,
              barcode: v.barcode || d.barcode,
              color: v.color,
              threadCount: v.threadCount,
              dimensions: v.dimensions,
              mrp: v.mrp.toFixed(2),
              price: v.price.toFixed(2),
              currentStock: v.currentStock,
              displayOrder: idx + 1,
            }))
          : [
              {
                productId: prod.id,
                name: 'Standard',
                sku: d.sku,
                barcode: d.barcode,
                mrp: d.mrp.toFixed(2),
                price: d.basePrice.toFixed(2),
                currentStock: 0,
                displayOrder: 1,
              },
            ];

      const insertedVars = await tx.insert(productVariants).values(variantsToInsert).returning();
      return { prod, insertedVars };
    });

    return reply.status(201).send(created);
  });
}
