import type { FastifyInstance } from 'fastify';
import { and, eq, gte, inArray, lt } from 'drizzle-orm';
import { db } from '../db/index.js';
import { invoiceItems, invoices, payments } from '../db/schema.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';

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
    let totalCgst = 0;
    let totalSgst = 0;
    let totalDiscount = 0;
    let netSales = 0;

    const paymentBreakdown: Record<'CASH' | 'UPI' | 'CARD' | 'OTHER', number> = {
      CASH: 0,
      UPI: 0,
      CARD: 0,
      OTHER: 0,
    };

    const invIds = dayInvoices.map((i) => i.id);
    const allPays =
      invIds.length > 0 ? await db.select().from(payments).where(inArray(payments.invoiceId, invIds)) : [];

    for (const inv of dayInvoices) {
      grossSales += Number(inv.subtotal);
      totalTax += Number(inv.taxAmount);
      totalCgst += Number(inv.cgstAmount);
      totalSgst += Number(inv.sgstAmount);
      totalDiscount += Number(inv.discountAmount);
      netSales += Number(inv.totalAmount);
    }

    for (const p of allPays) {
      paymentBreakdown[p.method] = (paymentBreakdown[p.method] ?? 0) + Number(p.amount);
    }

    return {
      date: startOfDay.toISOString().slice(0, 10),
      billCount: dayInvoices.length,
      grossSales: Math.round(grossSales * 100) / 100,
      totalTax: Math.round(totalTax * 100) / 100,
      totalCgst: Math.round(totalCgst * 100) / 100,
      totalSgst: Math.round(totalSgst * 100) / 100,
      totalDiscount: Math.round(totalDiscount * 100) / 100,
      netSales: Math.round(netSales * 100) / 100,
      paymentBreakdown,
    };
  });

  // GSTR-1 HSN-wise Summary + optional CSV export (?format=csv)
  app.get('/api/v1/reports/gstr1', { preHandler: [requireAuth, requireAdmin] }, async (request, reply) => {
    const storeId = request.authUser!.storeId;
    const { from, to, format } = request.query as { from?: string; to?: string; format?: string };

    const startDate = from ? new Date(`${from}T00:00:00.000Z`) : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const endDate = to ? new Date(`${to}T23:59:59.999Z`) : new Date();

    const periodInvoices = await db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.storeId, storeId),
          eq(invoices.status, 'PAID'),
          gte(invoices.createdAt, startDate),
          lt(invoices.createdAt, endDate)
        )
      );

    const invIds = periodInvoices.map((i) => i.id);
    const items =
      invIds.length > 0 ? await db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, invIds)) : [];

    const hsnMap = new Map<
      string,
      { hsnCode: string; taxRate: number; quantity: number; taxableValue: number; cgst: number; sgst: number; total: number }
    >();

    for (const it of items) {
      const hsn = it.hsnCode || '6302';
      const rate = Number(it.taxRate);
      const key = `${hsn}:${rate}`;
      const existing = hsnMap.get(key) ?? {
        hsnCode: hsn,
        taxRate: rate,
        quantity: 0,
        taxableValue: 0,
        cgst: 0,
        sgst: 0,
        total: 0,
      };
      const taxable = Number(it.unitPrice) * it.quantity;
      existing.quantity += it.quantity;
      existing.taxableValue = Math.round((existing.taxableValue + taxable) * 100) / 100;
      existing.cgst = Math.round((existing.cgst + Number(it.cgstAmount)) * 100) / 100;
      existing.sgst = Math.round((existing.sgst + Number(it.sgstAmount)) * 100) / 100;
      existing.total = Math.round((existing.total + Number(it.lineTotal)) * 100) / 100;
      hsnMap.set(key, existing);
    }

    const summary = [...hsnMap.values()];

    if (format === 'csv') {
      const header = 'HSN Code,GST Rate %,Total Qty,Taxable Value,CGST,SGST,Total Value\n';
      const rows = summary
        .map((r) => `${r.hsnCode},${r.taxRate},${r.quantity},${r.taxableValue},${r.cgst},${r.sgst},${r.total}`)
        .join('\n');
      reply.header('Content-Type', 'text/csv');
      reply.header('Content-Disposition', 'attachment; filename="gstr1-hsn-summary.csv"');
      return header + rows;
    }

    return {
      from: startDate.toISOString().slice(0, 10),
      to: endDate.toISOString().slice(0, 10),
      invoiceCount: periodInvoices.length,
      hsnSummary: summary,
    };
  });
}
