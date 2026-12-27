import Fastify from 'fastify';
import cors from '@fastify/cors';
import { sql } from 'drizzle-orm';
import { env } from './config/env.js';
import { db } from './db/index.js';
import { authRoutes } from './routes/auth.js';
import { catalogRoutes } from './routes/catalog.js';
import { invoiceRoutes } from './routes/invoices.js';
import { reportRoutes } from './routes/reports.js';
import { adminRoutes } from './routes/admin.js';
import { syncRoutes } from './routes/sync.js';

export async function buildApp() {
  const app = Fastify({
    logger: env.NODE_ENV !== 'test',
  });

  // Allow empty JSON bodies (e.g. DELETE requests sent with Content-Type: application/json)
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const str = typeof body === 'string' ? body.trim() : '';
    if (!str) {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(str));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim());
  await app.register(cors, {
    origin: allowedOrigins.includes('*')
      ? true
      : (origin, cb) => {
          if (!origin || origin === 'null' || origin.startsWith('file://') || allowedOrigins.includes(origin)) {
            cb(null, true);
            return;
          }
          cb(null, false);
        },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'X-Tenant-ID'],
    credentials: true,
  });

  app.get('/api/v1/health', async (_request, reply) => {
    try {
      await db.execute(sql`SELECT 1`);
      return { status: 'ok', service: 'krunnex-pos-api', database: 'connected' };
    } catch (err) {
      return reply.status(503).send({
        status: 'error',
        service: 'krunnex-pos-api',
        database: 'disconnected',
        error: err instanceof Error ? err.message : 'Unknown DB error',
      });
    }
  });

  await app.register(authRoutes);
  await app.register(catalogRoutes);
  await app.register(invoiceRoutes);
  await app.register(reportRoutes);
  await app.register(adminRoutes);
  await app.register(syncRoutes);

  return app;
}
