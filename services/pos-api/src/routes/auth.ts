import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.js';
import { stores, users } from '../db/schema.js';
import { requireAuth, signToken } from '../middleware/auth.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  rememberMe: z.boolean().optional().default(false),
});

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/v1/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid email or password format' });
    }

    const emailLower = parsed.data.email.trim().toLowerCase();
    const [user] = await db.select().from(users).where(eq(users.email, emailLower)).limit(1);

    if (!user || !user.isActive) {
      return reply.status(401).send({ error: 'Invalid credentials' });
    }

    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) {
      return reply.status(401).send({ error: 'Invalid credentials' });
    }

    const [store] = await db.select().from(stores).where(eq(stores.id, user.storeId)).limit(1);
    if (!store) {
      return reply.status(500).send({ error: 'Store configuration missing' });
    }

    const token = signToken(
      {
        userId: user.id,
        storeId: user.storeId,
        role: user.role,
        name: user.name,
        email: user.email,
      },
      parsed.data.rememberMe ? '7d' : '24h'
    );

    return reply.send({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      store: {
        id: store.id,
        name: store.name,
        address: store.address,
        gstin: store.gstin,
        phone: store.phone,
        invoicePrefix: store.invoicePrefix,
      },
    });
  });

  app.get('/api/v1/auth/me', { preHandler: [requireAuth] }, async (request, reply) => {
    const authUser = request.authUser!;
    const [store] = await db.select().from(stores).where(eq(stores.id, authUser.storeId)).limit(1);
    return reply.send({ user: authUser, store: store ?? null });
  });
}
