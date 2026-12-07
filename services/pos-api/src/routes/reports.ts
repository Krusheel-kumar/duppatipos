import type { FastifyInstance } from 'fastify';
import { and, eq, gte, lt } from 'drizzle-orm';
import { db } from '../db/index.js';
import { invoices, payments } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';

export async function reportRoutes(app: FastifyInstance) {
  app.get('/api/v1/reports/daily', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.authUser!.storeId;
    const { date } = request.query as { date?: string };

    const targetDate = date ? new Date(`${date}T00:00:00.000Z`) : new Date();
    const startOfDay = new Date(Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), targetDate.getUTCDate()));
    const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);

    const dayInvoices = await db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.storeId, storeId),
          eq(invoices.status, 'PAID'),
          gte(invoices.createdAt, startOfDay),
          lt(invoices.createdAt, endOfDay)
        )
      );

    let grossSales = 0;
    let totalTax = 0;
    let totalDiscount = 0;
    let netSales = 0;

    const paymentBreakdown: Record<'CASH' | 'UPI' | 'CARD' | 'OTHER', number> = {
      CASH: 0,
      UPI: 0,
      CARD: 0,
      OTHER: 0,
    };

    for (const inv of dayInvoices) {
      grossSales += Number(inv.subtotal);
      totalTax += Number(inv.taxAmount);
      totalDiscount += Number(inv.discountAmount);
      netSales += Number(inv.totalAmount);

      const invPayments = await db.select().from(payments).where(eq(payments.invoiceId, inv.id));
      for (const p of invPayments) {
        paymentBreakdown[p.method] = (paymentBreakdown[p.method] ?? 0) + Number(p.amount);
      }
    }

    return {
      date: startOfDay.toISOString().slice(0, 10),
      billCount: dayInvoices.length,
      grossSales: Math.round(grossSales * 100) / 100,
      totalTax: Math.round(totalTax * 100) / 100,
      totalDiscount: Math.round(totalDiscount * 100) / 100,
      netSales: Math.round(netSales * 100) / 100,
      paymentBreakdown,
    };
  });
}
