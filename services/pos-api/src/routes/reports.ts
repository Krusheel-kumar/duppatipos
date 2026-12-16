import type { FastifyInstance } from 'fastify';
import { and, eq, gte, inArray, lt } from 'drizzle-orm';
import { db } from '../db/index.js';
import { invoiceItems, invoices, payments } from '../db/schema.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';

const IST_OFFSET_MS = 330 * 60 * 1000;

function toIstDateStr(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function istStartUtc(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - IST_OFFSET_MS);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function reportRoutes(app: FastifyInstance) {
  app.get('/api/v1/reports/daily', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.authUser!.storeId;
    const { date } = request.query as { date?: string };

    const targetDateStr = date || toIstDateStr(new Date());
    const startOfDay = istStartUtc(targetDateStr);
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
    let itemsSold = 0;

    const paymentBreakdown: Record<'CASH' | 'UPI' | 'CARD' | 'OTHER', number> = {
      CASH: 0,
      UPI: 0,
      CARD: 0,
      OTHER: 0,
    };

    const invIds = dayInvoices.map((i) => i.id);
    const [allPays, allItems] =
      invIds.length > 0
        ? await Promise.all([
            db.select().from(payments).where(inArray(payments.invoiceId, invIds)),
            db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, invIds)),
          ])
        : [[], []];

    for (const inv of dayInvoices) {
      grossSales += Number(inv.subtotal);
      totalTax += Number(inv.taxAmount);
      totalCgst += Number(inv.cgstAmount);
      totalSgst += Number(inv.sgstAmount);
      totalDiscount += Number(inv.discountAmount);
      netSales += Number(inv.totalAmount);
    }

    for (const it of allItems) {
      itemsSold += Number(it.quantity || 0);
    }

    for (const p of allPays) {
      paymentBreakdown[p.method] = (paymentBreakdown[p.method] ?? 0) + Number(p.amount);
    }

    return {
      date: targetDateStr,
      billCount: dayInvoices.length,
      itemsSold,
      grossSales: round2(grossSales),
      totalTax: round2(totalTax),
      totalCgst: round2(totalCgst),
      totalSgst: round2(totalSgst),
      totalDiscount: round2(totalDiscount),
      netSales: round2(netSales),
      paymentBreakdown,
    };
  });

  // Date-Wise Sales Register (Daily breakdown for Dashboard & Accounting)
  app.get('/api/v1/reports/date-wise', { preHandler: [requireAuth] }, async (request) => {
    const storeId = request.authUser!.storeId;
    const { from, to } = request.query as { from?: string; to?: string };

    const todayStr = toIstDateStr(new Date());
    const defaultFromStr = toIstDateStr(new Date(Date.now() - 29 * 24 * 60 * 60 * 1000));
    const fromStr = from || defaultFromStr;
    const toStr = to || todayStr;

    const startUtc = istStartUtc(fromStr);
    const endUtc = new Date(istStartUtc(toStr).getTime() + 24 * 60 * 60 * 1000);

    const periodInvoices = await db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.storeId, storeId),
          eq(invoices.status, 'PAID'),
          gte(invoices.createdAt, startUtc),
          lt(invoices.createdAt, endUtc)
        )
      );

    const invIds = periodInvoices.map((i) => i.id);
    const [allPays, allItems] =
      invIds.length > 0
        ? await Promise.all([
            db.select().from(payments).where(inArray(payments.invoiceId, invIds)),
            db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, invIds)),
          ])
        : [[], []];

    const invDateMap = new Map<string, string>();
    const dayMap = new Map<
      string,
      {
        date: string;
        billCount: number;
        itemsSold: number;
        grossSales: number;
        totalDiscount: number;
        totalTax: number;
        totalCgst: number;
        totalSgst: number;
        netSales: number;
        cashTotal: number;
        upiTotal: number;
        cardTotal: number;
        otherTotal: number;
      }
    >();

    const getOrCreateDay = (dateKey: string) => {
      let row = dayMap.get(dateKey);
      if (!row) {
        row = {
          date: dateKey,
          billCount: 0,
          itemsSold: 0,
          grossSales: 0,
          totalDiscount: 0,
          totalTax: 0,
          totalCgst: 0,
          totalSgst: 0,
          netSales: 0,
          cashTotal: 0,
          upiTotal: 0,
          cardTotal: 0,
          otherTotal: 0,
        };
        dayMap.set(dateKey, row);
      }
      return row;
    };

    for (const inv of periodInvoices) {
      const dateKey = toIstDateStr(new Date(inv.createdAt));
      invDateMap.set(inv.id, dateKey);
      const day = getOrCreateDay(dateKey);
      day.billCount += 1;
      day.grossSales += Number(inv.subtotal);
      day.totalDiscount += Number(inv.discountAmount);
      day.totalTax += Number(inv.taxAmount);
      day.totalCgst += Number(inv.cgstAmount);
      day.totalSgst += Number(inv.sgstAmount);
      day.netSales += Number(inv.totalAmount);
    }

    for (const it of allItems) {
      const dateKey = invDateMap.get(it.invoiceId);
      if (!dateKey) continue;
      getOrCreateDay(dateKey).itemsSold += Number(it.quantity || 0);
    }

    for (const p of allPays) {
      const dateKey = invDateMap.get(p.invoiceId);
      if (!dateKey) continue;
      const day = getOrCreateDay(dateKey);
      const amt = Number(p.amount);
      if (p.method === 'CASH') day.cashTotal += amt;
      else if (p.method === 'UPI') day.upiTotal += amt;
      else if (p.method === 'CARD') day.cardTotal += amt;
      else day.otherTotal += amt;
    }

    const days = Array.from(dayMap.values())
      .map((d) => ({
        ...d,
        grossSales: round2(d.grossSales),
        totalDiscount: round2(d.totalDiscount),
        totalTax: round2(d.totalTax),
        totalCgst: round2(d.totalCgst),
        totalSgst: round2(d.totalSgst),
        netSales: round2(d.netSales),
        cashTotal: round2(d.cashTotal),
        upiTotal: round2(d.upiTotal),
        cardTotal: round2(d.cardTotal),
        otherTotal: round2(d.otherTotal),
      }))
      .sort((a, b) => b.date.localeCompare(a.date));

    const summary = days.reduce(
      (acc, d) => {
        acc.totalBills += d.billCount;
        acc.totalItemsSold += d.itemsSold;
        acc.grossSales = round2(acc.grossSales + d.grossSales);
        acc.totalDiscount = round2(acc.totalDiscount + d.totalDiscount);
        acc.totalTax = round2(acc.totalTax + d.totalTax);
        acc.totalCgst = round2(acc.totalCgst + d.totalCgst);
        acc.totalSgst = round2(acc.totalSgst + d.totalSgst);
        acc.netSales = round2(acc.netSales + d.netSales);
        acc.paymentBreakdown.CASH = round2(acc.paymentBreakdown.CASH + d.cashTotal);
        acc.paymentBreakdown.UPI = round2(acc.paymentBreakdown.UPI + d.upiTotal);
        acc.paymentBreakdown.CARD = round2(acc.paymentBreakdown.CARD + d.cardTotal);
        acc.paymentBreakdown.OTHER = round2(acc.paymentBreakdown.OTHER + d.otherTotal);
        return acc;
      },
      {
        totalBills: 0,
        totalItemsSold: 0,
        grossSales: 0,
        totalDiscount: 0,
        totalTax: 0,
        totalCgst: 0,
        totalSgst: 0,
        netSales: 0,
        avgBillValue: 0,
        paymentBreakdown: { CASH: 0, UPI: 0, CARD: 0, OTHER: 0 },
      }
    );
    summary.avgBillValue = summary.totalBills > 0 ? round2(summary.netSales / summary.totalBills) : 0;

    return { from: fromStr, to: toStr, summary, days };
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
