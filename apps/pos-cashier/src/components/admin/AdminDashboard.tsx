import React, { useEffect, useState, useCallback } from 'react';
import type { Order, Bill } from '../../types/pos';
import { posApiClient } from '../../api/posApiClient';

interface AdminDashboardProps {
  orders: Order[];
  bills: Bill[];
  isLoading: boolean;
  onRefresh: () => void;
}

type DateWiseDayRow = {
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
};

type DateWiseReport = {
  from: string;
  to: string;
  summary: {
    totalBills: number;
    totalItemsSold: number;
    grossSales: number;
    totalDiscount: number;
    totalTax: number;
    totalCgst: number;
    totalSgst: number;
    netSales: number;
    avgBillValue: number;
    paymentBreakdown: Record<'CASH' | 'UPI' | 'CARD' | 'OTHER', number>;
  };
  days: DateWiseDayRow[];
};

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  orders,
  bills,
  isLoading,
  onRefresh,
}) => {
  const todayStr = toLocalDateStr(new Date());
  const thirtyDaysAgoStr = toLocalDateStr(new Date(Date.now() - 29 * 24 * 60 * 60 * 1000));

  const [fromDate, setFromDate] = useState<string>(thirtyDaysAgoStr);
  const [toDate, setToDate] = useState<string>(todayStr);
  const [activePreset, setActivePreset] = useState<'TODAY' | 'YESTERDAY' | '7D' | 'MONTH' | '30D' | 'CUSTOM'>('30D');
  const [report, setReport] = useState<DateWiseReport | null>(null);
  const [loadingReport, setLoadingReport] = useState<boolean>(false);

  const fetchDateWise = useCallback(async (from: string, to: string) => {
    if (!posApiClient.getToken()) return;
    setLoadingReport(true);
    try {
      const data = await posApiClient.getDateWiseSalesReport(from, to);
      setReport(data);
    } catch {
      setReport(null);
    } finally {
      setLoadingReport(false);
    }
  }, []);

  useEffect(() => {
    void fetchDateWise(fromDate, toDate);
  }, [fromDate, toDate, fetchDateWise]);

  const applyPreset = (preset: 'TODAY' | 'YESTERDAY' | '7D' | 'MONTH' | '30D') => {
    const now = new Date();
    const today = toLocalDateStr(now);
    setActivePreset(preset);
    if (preset === 'TODAY') {
      setFromDate(today);
      setToDate(today);
    } else if (preset === 'YESTERDAY') {
      const yest = toLocalDateStr(new Date(Date.now() - 24 * 60 * 60 * 1000));
      setFromDate(yest);
      setToDate(yest);
    } else if (preset === '7D') {
      setFromDate(toLocalDateStr(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000)));
      setToDate(today);
    } else if (preset === 'MONTH') {
      setFromDate(toLocalDateStr(new Date(now.getFullYear(), now.getMonth(), 1)));
      setToDate(today);
    } else {
      setFromDate(toLocalDateStr(new Date(Date.now() - 29 * 24 * 60 * 60 * 1000)));
      setToDate(today);
    }
  };

  // Fallback metrics from bills prop when offline
  const fallbackRevenue = bills.reduce((sum, b) => sum + (b.paidAmount || 0), 0);
  const summary = report?.summary ?? {
    totalBills: bills.length,
    totalItemsSold: orders.length,
    grossSales: fallbackRevenue,
    totalDiscount: 0,
    totalTax: 0,
    totalCgst: 0,
    totalSgst: 0,
    netSales: fallbackRevenue,
    avgBillValue: bills.length > 0 ? fallbackRevenue / bills.length : 0,
    paymentBreakdown: { CASH: 0, UPI: 0, CARD: 0, OTHER: 0 },
  };
  const days = report?.days ?? [];

  const handleExportCsv = () => {
    const headers = ['Date', 'Bills', 'Items Sold', 'Gross Sales', 'Discount', 'CGST', 'SGST', 'Total GST', 'Cash', 'UPI', 'Card', 'Net Sales'];
    const rows = days.map((d) => [
      d.date,
      d.billCount,
      d.itemsSold,
      d.grossSales.toFixed(2),
      d.totalDiscount.toFixed(2),
      d.totalCgst.toFixed(2),
      d.totalSgst.toFixed(2),
      d.totalTax.toFixed(2),
      d.cashTotal.toFixed(2),
      d.upiTotal.toFixed(2),
      d.cardTotal.toFixed(2),
      d.netSales.toFixed(2),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `duppati-date-wise-sales-${fromDate}-to-${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (isLoading && !report) {
    return <div className="loading-spinner">Loading dashboard metrics...</div>;
  }

  return (
    <div>
      {/* Header & Date Range Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '1.25rem' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.25rem', color: '#0f172a' }}>Date-Wise Sales &amp; Store Analytics</h2>
          <p style={{ margin: '0.25rem 0 0 0', color: '#64748b', fontSize: '0.86rem' }}>
            Day-by-day retail sales register, GST breakdown &amp; payment collection from Neon DB.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              onRefresh();
              void fetchDateWise(fromDate, toDate);
            }}
          >
            ↻ Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={days.length === 0}
            onClick={handleExportCsv}
          >
            ⬇ Export CSV
          </button>
        </div>
      </div>

      {/* Quick Presets + Custom Date Picker */}
      <div
        className="admin-card"
        style={{
          padding: '12px 16px',
          marginBottom: '1.25rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {(
            [
              ['TODAY', 'Today'],
              ['YESTERDAY', 'Yesterday'],
              ['7D', 'Last 7 Days'],
              ['MONTH', 'This Month'],
              ['30D', 'Last 30 Days'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => applyPreset(key)}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                border: activePreset === key ? '1.5px solid #4f46e5' : '1px solid #cbd5e1',
                background: activePreset === key ? '#eef2ff' : '#ffffff',
                color: activePreset === key ? '#4338ca' : '#334155',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.82rem' }}>
          <label style={{ fontWeight: 600, color: '#475569' }}>From:</label>
          <input
            type="date"
            value={fromDate}
            max={toDate}
            onChange={(e) => {
              setActivePreset('CUSTOM');
              setFromDate(e.target.value);
            }}
            style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
          />
          <label style={{ fontWeight: 600, color: '#475569' }}>To:</label>
          <input
            type="date"
            value={toDate}
            min={fromDate}
            onChange={(e) => {
              setActivePreset('CUSTOM');
              setToDate(e.target.value);
            }}
            style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
          />
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div className="admin-metrics-grid">
        <div className="admin-metric-card">
          <div className="admin-metric-title">Net Sales ({fromDate === toDate ? fromDate : `${days.length} active day(s)`})</div>
          <div className="admin-metric-value">₹{summary.netSales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
          <div className="admin-metric-sub">
            Taxable: ₹{summary.grossSales.toFixed(2)} • Disc: ₹{summary.totalDiscount.toFixed(2)}
          </div>
        </div>

        <div className="admin-metric-card">
          <div className="admin-metric-title">Bills &amp; Items Sold</div>
          <div className="admin-metric-value">{summary.totalBills} Bills</div>
          <div className="admin-metric-sub">{summary.totalItemsSold} garment/item pcs sold</div>
        </div>

        <div className="admin-metric-card">
          <div className="admin-metric-title">Avg Bill Value</div>
          <div className="admin-metric-value">₹{summary.avgBillValue.toFixed(2)}</div>
          <div className="admin-metric-sub">
            GST Collected: ₹{summary.totalTax.toFixed(2)} (C: ₹{summary.totalCgst.toFixed(2)} / S: ₹{summary.totalSgst.toFixed(2)})
          </div>
        </div>

        <div className="admin-metric-card">
          <div className="admin-metric-title">Payment Collection</div>
          <div className="admin-metric-value" style={{ fontSize: '1.1rem', lineHeight: 1.45 }}>
            Cash: ₹{summary.paymentBreakdown.CASH.toFixed(0)} · UPI: ₹{summary.paymentBreakdown.UPI.toFixed(0)}
          </div>
          <div className="admin-metric-sub">
            Card: ₹{summary.paymentBreakdown.CARD.toFixed(2)} · Other: ₹{summary.paymentBreakdown.OTHER.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Date-Wise Daily Sales Register Table */}
      <div className="admin-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#0f172a' }}>
            Date-Wise Daily Sales Register ({fromDate} to {toDate})
          </h3>
          {loadingReport && <span style={{ fontSize: '0.8rem', color: '#64748b' }}>Updating...</span>}
        </div>

        {days.length === 0 ? (
          <div className="empty-state">
            No completed sales recorded between {fromDate} and {toDate}.
          </div>
        ) : (
          <div className="admin-table-container">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Bills</th>
                  <th>Items Sold</th>
                  <th>Taxable Sales</th>
                  <th>Discount</th>
                  <th>GST (CGST+SGST)</th>
                  <th>Cash</th>
                  <th>UPI</th>
                  <th>Card</th>
                  <th style={{ textAlign: 'right' }}>Net Sales</th>
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.date}>
                    <td>
                      <strong>{new Date(`${d.date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</strong>
                    </td>
                    <td>{d.billCount}</td>
                    <td>{d.itemsSold} pcs</td>
                    <td>₹{d.grossSales.toFixed(2)}</td>
                    <td style={{ color: d.totalDiscount > 0 ? '#15803d' : '#64748b' }}>
                      {d.totalDiscount > 0 ? `-₹${d.totalDiscount.toFixed(2)}` : '₹0.00'}
                    </td>
                    <td>₹{d.totalTax.toFixed(2)}</td>
                    <td>₹{d.cashTotal.toFixed(2)}</td>
                    <td>₹{d.upiTotal.toFixed(2)}</td>
                    <td>₹{d.cardTotal.toFixed(2)}</td>
                    <td style={{ textAlign: 'right', fontWeight: 800, color: '#0f172a' }}>
                      ₹{d.netSales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
