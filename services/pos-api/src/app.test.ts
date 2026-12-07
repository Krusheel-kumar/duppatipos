import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { signToken } from './middleware/auth.js';

describe('Krunnex POS API (Node.js + Fastify)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://krunnex:krunnex_secret@127.0.0.1:5433/krunnex_pos';
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects unauthenticated requests to protected endpoints with 401', async () => {
    const endpoints = [
      { method: 'GET' as const, url: '/api/v1/categories' },
      { method: 'GET' as const, url: '/api/v1/products' },
      { method: 'GET' as const, url: '/api/v1/invoices' },
      { method: 'GET' as const, url: '/api/v1/reports/daily' },
    ];

    for (const ep of endpoints) {
      const res = await app.inject({ method: ep.method, url: ep.url });
      expect(res.statusCode).toBe(401);
    }
  });

  it('validates login payload format with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'not-an-email', password: '' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('validates invoice payload with 400 when items are empty', async () => {
    const token = signToken({
      userId: '00000000-0000-0000-0000-000000000001',
      storeId: '00000000-0000-0000-0000-000000000002',
      role: 'cashier',
      name: 'Test Cashier',
      email: 'cashier@krunnex.com',
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/invoices',
      headers: { Authorization: `Bearer ${token}` },
      payload: { items: [], payments: [] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('enforces admin role on product creation (403 for cashier)', async () => {
    const cashierToken = signToken({
      userId: '00000000-0000-0000-0000-000000000001',
      storeId: '00000000-0000-0000-0000-000000000002',
      role: 'cashier',
      name: 'Test Cashier',
      email: 'cashier@krunnex.com',
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: { Authorization: `Bearer ${cashierToken}` },
      payload: { name: 'Silk Saree', mrp: 2000, basePrice: 1500 },
    });
    expect(res.statusCode).toBe(403);
  });
});
