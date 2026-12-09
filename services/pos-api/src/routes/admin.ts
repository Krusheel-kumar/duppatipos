import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { stores, users } from '../db/schema.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';

const createUserSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum(['admin', 'cashier']).default('cashier'),
});

const updateUserSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  password: z.string().min(6).optional(),
  role: z.enum(['admin', 'cashier']).optional(),
  isActive: z.boolean().optional(),
});

const updateStoreSchema = z.object({
  name: z.string().min(1).max(150).optional(),
  address: z.string().max(300).optional(),
  gstin: z.string().max(30).optional(),
  phone: z.string().max(30).optional(),
  invoicePrefix: z.string().min(1).max(10).optional(),
  receiptTitle: z.string().min(1).max(80).optional(),
  receiptFooter: z.string().max(600).optional(),
  receiptLogoUrl: z.string().max(350000).optional(),
  receiptOptions: z
    .object({
      showLogo: z.boolean().optional(),
      logoWidthPx: z.number().int().min(60).max(260).optional(),
      showHsn: z.boolean().optional(),
      showGstBreakup: z.boolean().optional(),
      showMrpSavings: z.boolean().optional(),
      showInvoiceBarcode: z.boolean().optional(),
      fontStyle: z.enum(['THERMAL_MONO', 'RETAIL_SANS']).optional(),
    })
    .optional(),
  lowStockThreshold: z.number().int().min(0).max(100).optional(),
});

export async function adminRoutes(app: FastifyInstance) {
  // Staff / Users Management
  app.get('/api/v1/users', { preHandler: [requireAuth, requireAdmin] }, async (request) => {
    const storeId = request.authUser!.storeId;
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.storeId, storeId));
    return rows;
  });

  app.post('/api/v1/users', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const parsed = createUserSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const emailLower = parsed.data.email.trim().toLowerCase();
    const [existing] = await db.select().from(users).where(eq(users.email, emailLower)).limit(1);
    if (existing) return reply.status(409).send({ error: 'Email already registered' });

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const [created] = await db
      .insert(users)
      .values({
        storeId: request.authUser!.storeId,
        name: parsed.data.name,
        email: emailLower,
        passwordHash,
        role: parsed.data.role,
      })
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });

    return reply.status(201).send(created);
  });

  app.patch('/api/v1/users/:id', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updateUserSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const updateVals: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) updateVals.name = parsed.data.name;
    if (parsed.data.role !== undefined) updateVals.role = parsed.data.role;
    if (parsed.data.isActive !== undefined) updateVals.isActive = parsed.data.isActive;
    if (parsed.data.password !== undefined) {
      updateVals.passwordHash = await bcrypt.hash(parsed.data.password, 10);
    }

    const [updated] = await db
      .update(users)
      .set(updateVals)
      .where(and(eq(users.id, id), eq(users.storeId, request.authUser!.storeId)))
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
      });

    if (!updated) return reply.status(404).send({ error: 'User not found' });
    return updated;
  });

  // Store Settings Management
  app.get('/api/v1/store', { preHandler: [requireAuth] }, async (request, reply) => {
    const [store] = await db.select().from(stores).where(eq(stores.id, request.authUser!.storeId)).limit(1);
    if (!store) return reply.status(404).send({ error: 'Store not found' });
    return store;
  });

  app.patch('/api/v1/store', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const parsed = updateStoreSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const [updated] = await db
      .update(stores)
      .set(parsed.data)
      .where(eq(stores.id, request.authUser!.storeId))
      .returning();

    if (!updated) return reply.status(404).send({ error: 'Store not found' });
    return updated;
  });
}
