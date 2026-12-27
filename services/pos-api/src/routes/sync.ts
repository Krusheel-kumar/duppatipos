import type { FastifyInstance } from 'fastify';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import { barcodeUnits, categories, products, productVariants, stores } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';

export async function syncRoutes(app: FastifyInstance) {
  app.get('/api/v1/sync/pull', { preHandler: [requireAuth] }, async (request, reply) => {
    const storeId = request.authUser!.storeId;

    const [store] = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
    if (!store) {
      return reply.status(404).send({ error: 'Store not found' });
    }

    const storeCategories = await db
      .select()
      .from(categories)
      .where(and(eq(categories.storeId, storeId), eq(categories.isActive, true)))
      .orderBy(asc(categories.sortOrder), asc(categories.name));

    const storeProducts = await db
      .select()
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.isActive, true)))
      .orderBy(asc(products.name));

    const productIds = storeProducts.map((p) => p.id);
    const variants =
      productIds.length > 0
        ? await db
            .select()
            .from(productVariants)
            .where(and(inArray(productVariants.productId, productIds), eq(productVariants.isActive, true)))
            .orderBy(asc(productVariants.displayOrder))
        : [];

    const variantsByProduct = new Map<string, typeof variants>();
    for (const v of variants) {
      const existing = variantsByProduct.get(v.productId) || [];
      existing.push(v);
      variantsByProduct.set(v.productId, existing);
    }

    const storeBarcodeUnits = await db
      .select({
        id: barcodeUnits.id,
        productId: barcodeUnits.productId,
        variantId: barcodeUnits.variantId,
        barcode: barcodeUnits.barcode,
        status: barcodeUnits.status,
        soldInvoiceId: barcodeUnits.soldInvoiceId,
        soldAt: barcodeUnits.soldAt,
      })
      .from(barcodeUnits)
      .where(eq(barcodeUnits.storeId, storeId));

    return {
      store,
      categories: storeCategories,
      products: storeProducts.map((p) => ({
        ...p,
        mrp: Number(p.mrp),
        basePrice: Number(p.basePrice),
        taxRate: Number(p.taxRate),
        variants: (variantsByProduct.get(p.id) || []).map((v) => ({
          ...v,
          mrp: Number(v.mrp),
          price: Number(v.price),
        })),
      })),
      barcodeUnits: storeBarcodeUnits,
      syncedAt: new Date().toISOString(),
    };
  });
}
