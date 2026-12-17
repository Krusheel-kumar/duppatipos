import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { Product } from '../types/pos';
import { posApiClient } from '../api/posApiClient';

interface StockListViewProps {
  initialProducts?: Product[];
  onBackToRegister?: () => void;
}

type StockFilter = 'ALL' | 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export const StockListView: React.FC<StockListViewProps> = ({
  initialProducts = [],
  onBackToRegister,
}) => {
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [loading, setLoading] = useState<boolean>(false);
  const [search, setSearch] = useState<string>('');
  const [filter, setFilter] = useState<StockFilter>('IN_STOCK');
  const [selectedBarcodeProduct, setSelectedBarcodeProduct] = useState<Product | null>(null);

  const fetchLiveStock = useCallback(async () => {
    if (!posApiClient.getToken()) {
      setProducts(initialProducts);
      return;
    }
    setLoading(true);
    try {
      const live = await posApiClient.getProducts();
      setProducts(live);
    } catch {
      if (initialProducts.length > 0) setProducts(initialProducts);
    } finally {
      setLoading(false);
    }
  }, [initialProducts]);

  useEffect(() => {
    void fetchLiveStock();
  }, [fetchLiveStock]);

  const rows = useMemo(() => {
    return products
      .filter((p) => p.isActive !== false)
      .map((p) => {
        const available = (p.variants || []).reduce((sum, v) => sum + (v.currentStock ?? 0), 0);
        const allUnits = (p.variants || []).flatMap((v) => v.barcodeUnits || []);
        const sold = allUnits.filter((u) => u.status === 'SOLD').length;
        const totalUnits = allUnits.length > 0 ? allUnits.length : available + sold;
        const barcode = p.barcode || p.sku || p.variants?.[0]?.barcode || '-';
        return {
          product: p,
          available,
          sold,
          totalUnits,
          barcode,
          allUnits,
        };
      });
  }, [products]);

  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => {
        if (r.available > 0) acc.inStockProducts += 1;
        if (r.available >= 1 && r.available <= 3) acc.lowStockCount += 1;
        if (r.available === 0) acc.outOfStockCount += 1;
        acc.availableStock += r.available;
        acc.totalSold += r.sold;
        return acc;
      },
      { inStockProducts: 0, lowStockCount: 0, outOfStockCount: 0, availableStock: 0, totalSold: 0 }
    );
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'IN_STOCK' && r.available <= 0) return false;
      if (filter === 'LOW_STOCK' && (r.available === 0 || r.available > 3)) return false;
      if (filter === 'OUT_OF_STOCK' && r.available !== 0) return false;

      if (!q) return true;
      return (
        r.product.name.toLowerCase().includes(q) ||
        r.barcode.toLowerCase().includes(q) ||
        (r.product.sku || '').toLowerCase().includes(q) ||
        (r.product.category?.name || '').toLowerCase().includes(q) ||
        (r.product.fabric || '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, filter]);

  const handleExportCsv = () => {
    const headers = ['Product Name', 'Category', 'Fabric', 'SKU / Barcode', 'Sale Price', 'MRP', 'Total Units', 'Sold', 'Available Stock'];
    const csvRows = filteredRows.map((r) => [
      `"${r.product.name.replace(/"/g, '""')}"`,
      `"${(r.product.category?.name || '-').replace(/"/g, '""')}"`,
      `"${(r.product.fabric || '-').replace(/"/g, '""')}"`,
      `"${r.barcode}"`,
      r.product.basePrice.toFixed(2),
      (r.product.mrp ?? r.product.basePrice).toFixed(2),
      r.totalUnits,
      r.sold,
      r.available,
    ]);
    const csv = [headers.join(','), ...csvRows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `duppati-stock-list-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ padding: '20px', maxWidth: '1280px', margin: '0 auto', width: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: '#0f172a' }}>
            Full Stock List (Live Inventory)
          </h2>
          <p style={{ margin: '3px 0 0', fontSize: '0.85rem', color: '#64748b' }}>
            Real-time available stock, sold pieces, and unit barcodes — auto-deducted after every sale.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {onBackToRegister && (
            <button
              type="button"
              onClick={onBackToRegister}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontWeight: 700,
                fontSize: '0.84rem',
                cursor: 'pointer',
                color: '#334155',
              }}
            >
              ← Back to Register
            </button>
          )}
          <button
            type="button"
            onClick={() => void fetchLiveStock()}
            disabled={loading}
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              fontWeight: 700,
              fontSize: '0.84rem',
              cursor: 'pointer',
              color: '#0f172a',
            }}
          >
            {loading ? 'Refreshing...' : '↻ Refresh Stock'}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredRows.length === 0}
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              border: 'none',
              background: '#2563eb',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.84rem',
              cursor: 'pointer',
            }}
          >
            ⬇ Export Stock CSV
          </button>
        </div>
      </div>

      {/* 4 Simple KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px', marginBottom: '16px' }}>
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px 16px' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b' }}>IN-STOCK PRODUCTS</div>
          <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>{totals.inStockProducts}</div>
        </div>
        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '14px 16px' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#15803d' }}>AVAILABLE STOCK</div>
          <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#166534', marginTop: '4px' }}>{totals.availableStock} pcs</div>
        </div>
        <div style={{ background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: '10px', padding: '14px 16px' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#4338ca' }}>TOTAL SOLD</div>
          <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#3730a3', marginTop: '4px' }}>{totals.totalSold} pcs</div>
        </div>
        <div style={{ background: totals.outOfStockCount > 0 ? '#fef2f2' : '#ffffff', border: `1px solid ${totals.outOfStockCount > 0 ? '#fecaca' : '#e2e8f0'}`, borderRadius: '10px', padding: '14px 16px' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: totals.outOfStockCount > 0 ? '#b91c1c' : '#64748b' }}>SOLD OUT (0 STOCK)</div>
          <div style={{ fontSize: '1.5rem', fontWeight: 800, color: totals.outOfStockCount > 0 ? '#991b1b' : '#0f172a', marginTop: '4px' }}>{totals.outOfStockCount}</div>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px 14px', marginBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <input
          type="search"
          placeholder="Search product name, SKU, barcode, fabric or category..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            flex: '1 1 280px',
            padding: '8px 12px',
            borderRadius: '8px',
            border: '1px solid #cbd5e1',
            fontSize: '0.88rem',
          }}
        />
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {(
            [
              ['IN_STOCK', `In Stock (${totals.inStockProducts})`],
              ['LOW_STOCK', `Low Stock (${totals.lowStockCount})`],
              ['OUT_OF_STOCK', `Sold Out (${totals.outOfStockCount})`],
              ['ALL', `All (${rows.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                border: filter === key ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                background: filter === key ? '#eff6ff' : '#ffffff',
                color: filter === key ? '#1d4ed8' : '#475569',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Stock List Table */}
      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '10px', overflow: 'hidden' }}>
        {filteredRows.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: '#64748b', fontSize: '0.92rem' }}>
            {loading ? 'Loading live stock from Neon DB...' : 'No matching items in stock.'}
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                  <th style={{ padding: '10px 14px' }}>#</th>
                  <th style={{ padding: '10px 14px' }}>Product &amp; Fabric</th>
                  <th style={{ padding: '10px 14px' }}>Category</th>
                  <th style={{ padding: '10px 14px' }}>SKU / Barcode</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>Price (MRP)</th>
                  <th style={{ padding: '10px 14px', textAlign: 'center' }}>Total</th>
                  <th style={{ padding: '10px 14px', textAlign: 'center' }}>Sold</th>
                  <th style={{ padding: '10px 14px', textAlign: 'center' }}>Available Stock</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>Barcodes</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((r, idx) => (
                  <tr key={r.product.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '10px 14px', color: '#64748b' }}>{idx + 1}</td>
                    <td style={{ padding: '10px 14px' }}>
                      <strong style={{ color: '#0f172a' }}>{r.product.name}</strong>
                      {r.product.fabric && (
                        <div style={{ fontSize: '0.76rem', color: '#047857', fontWeight: 600 }}>{r.product.fabric}</div>
                      )}
                    </td>
                    <td style={{ padding: '10px 14px', color: '#475569' }}>{r.product.category?.name || '-'}</td>
                    <td style={{ padding: '10px 14px' }}>
                      <code style={{ background: '#f1f5f9', padding: '2px 6px', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 700 }}>
                        {r.barcode}
                      </code>
                    </td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                      <div style={{ fontWeight: 800, color: '#0f172a' }}>₹{r.product.basePrice.toFixed(2)}</div>
                      {r.product.mrp && r.product.mrp > r.product.basePrice && (
                        <div style={{ fontSize: '0.73rem', color: '#94a3b8', textDecoration: 'line-through' }}>
                          ₹{r.product.mrp.toFixed(2)}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 600 }}>{r.totalUnits}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                      <span style={{ padding: '2px 8px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 700, background: r.sold > 0 ? '#ede9fe' : '#f1f5f9', color: r.sold > 0 ? '#5b21b6' : '#64748b' }}>
                        {r.sold}
                      </span>
                    </td>
                    <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                      <span
                        style={{
                          padding: '3px 10px',
                          borderRadius: '999px',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          background: r.available === 0 ? '#fee2e2' : r.available <= 3 ? '#fef3c7' : '#dcfce7',
                          color: r.available === 0 ? '#b91c1c' : r.available <= 3 ? '#92400e' : '#166534',
                        }}
                      >
                        {r.available === 0 ? 'Out (0)' : `${r.available} pcs`}
                      </span>
                    </td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                      {r.allUnits.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setSelectedBarcodeProduct(r.product)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            background: '#ffffff',
                            fontSize: '0.76rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            color: '#2563eb',
                          }}
                        >
                          View ({r.allUnits.length})
                        </button>
                      ) : (
                        <span style={{ color: '#94a3b8', fontSize: '0.76rem' }}>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Unit Barcodes Modal */}
      {selectedBarcodeProduct && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '580px', maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0 }}>{selectedBarcodeProduct.name}</h3>
                <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Serialized Piece Barcodes (Available vs Sold)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBarcodeProduct(null)}
                style={{ padding: '5px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: 700 }}
              >
                Close
              </button>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                  <th style={{ padding: '8px' }}>#</th>
                  <th style={{ padding: '8px' }}>Piece Barcode</th>
                  <th style={{ padding: '8px' }}>Status</th>
                  <th style={{ padding: '8px' }}>Sold At</th>
                </tr>
              </thead>
              <tbody>
                {(selectedBarcodeProduct.variants || [])
                  .flatMap((v) => v.barcodeUnits || [])
                  .map((u, idx) => (
                    <tr key={u.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '8px' }}>{idx + 1}</td>
                      <td style={{ padding: '8px' }}><code>{u.barcode}</code></td>
                      <td style={{ padding: '8px' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '999px', fontSize: '0.74rem', fontWeight: 700, background: u.status === 'AVAILABLE' ? '#dcfce7' : '#fee2e2', color: u.status === 'AVAILABLE' ? '#166534' : '#b91c1c' }}>
                          {u.status}
                        </span>
                      </td>
                      <td style={{ padding: '8px', color: '#64748b', fontSize: '0.78rem' }}>
                        {u.soldAt ? new Date(u.soldAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
