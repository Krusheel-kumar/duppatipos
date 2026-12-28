import React, { useEffect, useState, useRef } from 'react';
import QRCode from 'qrcode';
import { generateBarcodeSvg } from '../utils/barcode';
import { IconPrinter, IconWhatsApp, IconCheckCircle } from './icons';
import { posApiClient } from '../api/posApiClient';
import { downloadDigitalBillPdf } from '../utils/generateInvoicePdf';

export interface DigitalBillItem {
  name: string;
  variantName?: string;
  hsnCode?: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface DigitalBillData {
  invoiceNumber: string;
  orderNumber?: string;
  createdAt: string;
  storeName: string;
  storeAddress: string;
  storeGstin: string;
  storePhone: string;
  storeLogoUrl?: string;
  receiptTitle?: string;
  receiptFooter?: string;
  customerName?: string;
  customerPhone?: string;
  items: DigitalBillItem[];
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  paymentMode: string;
  paymentRef?: string;
}

interface DigitalBillViewProps {
  onBackToPos?: () => void;
  initialData?: DigitalBillData | null;
  isPublicView?: boolean;
}

// Fallback high-end demo bill if URL contains no parameters
const DEFAULT_DEMO_BILL: DigitalBillData = {
  invoiceNumber: 'INV-2026-8492',
  orderNumber: 'ORD-8492',
  createdAt: new Date().toISOString(),
  storeName: 'DUPPATI',
  storeAddress: 'Road No. 36, Jubilee Hills, Hyderabad - 500033',
  storeGstin: '36AABCU9603R1ZM',
  storePhone: '+91 98765 43210',
  customerName: 'Rajesh Kumar',
  customerPhone: '9876543210',
  items: [
    {
      name: 'Banarasi Katan Pure Silk Saree',
      variantName: 'Emerald Green • Floral Zari Pallu',
      hsnCode: '5007',
      quantity: 1,
      unitPrice: 3499,
      lineTotal: 3499,
    },
    {
      name: 'Chanderi Handloom Cotton Kurti',
      variantName: 'Indigo Blue • Size M (38)',
      hsnCode: '6204',
      quantity: 1,
      unitPrice: 1299,
      lineTotal: 1299,
    },
  ],
  subtotal: 4798,
  taxAmount: 239.9,
  discountAmount: 1200,
  totalAmount: 5037.9,
  paymentMode: 'UPI',
  paymentRef: 'UPI/HDFC/63910284',
};

export const DigitalBillView: React.FC<DigitalBillViewProps> = ({ onBackToPos, initialData, isPublicView = false }) => {
  const [bill, setBill] = useState<DigitalBillData>(initialData || DEFAULT_DEMO_BILL);
  const [isLoadingBill, setIsLoadingBill] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const billContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialData) {
      setBill(initialData);
      setLoadError(null);
      return;
    }

    // Try reading from URL query string or /b/<token> path
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const encodedData = params.get('data');
      let billId = params.get('id') || params.get('bill') || params.get('b');

      // Extract ID/token from path segments: e.g. /b/<token>, /invoice/INV-..., /bill/INV-...
      if (!billId && window.location.pathname) {
        const segments = window.location.pathname.split('/').filter(Boolean);
        if (segments.length >= 2 && (segments[0] === 'b' || segments[0] === 'invoice' || segments[0] === 'bill')) {
          billId = segments[1];
        }
      }

      if (encodedData) {
        try {
          const jsonStr = decodeURIComponent(atob(encodedData));
          const parsed = JSON.parse(jsonStr);
          setBill(parsed);
          return;
        } catch {
          try {
            const parsed = JSON.parse(decodeURIComponent(encodedData));
            setBill(parsed);
            return;
          } catch {
            console.warn('Failed to parse bill data from URL query');
          }
        }
      }

      if (billId) {
        const stored = localStorage.getItem(`krunnex_bill_${billId}`);
        if (stored) {
          try {
            setBill(JSON.parse(stored));
            return;
          } catch (e) {
            console.error('Failed to parse stored bill', e);
          }
        }

        let cancelled = false;
        setIsLoadingBill(true);
        setLoadError(null);

        const baseUrl = posApiClient.getConfig().baseUrl.replace(/\/+$/, '');
        fetch(`${baseUrl}/api/v1/public/bills/${encodeURIComponent(billId)}`)
          .then(async (res) => {
            if (!res.ok) {
              const errBody = await res.json().catch(() => ({}));
              throw new Error(errBody.error || `Unable to load bill (${res.status})`);
            }
            return res.json();
          })
          .then((payload) => {
            if (cancelled || !payload?.invoice) return;
            const inv = payload.invoice;
            const st = payload.store || {};
            setBill({
              invoiceNumber: inv.invoiceNumber,
              orderNumber: inv.invoiceNumber,
              createdAt: inv.createdAt,
              storeName: st.name || 'DUPPATI',
              storeAddress: st.address || '',
              storeGstin: st.gstin || '',
              storePhone: st.phone || '',
              storeLogoUrl: st.receiptLogoUrl || '',
              receiptTitle: st.receiptTitle || 'TAX INVOICE',
              receiptFooter: st.receiptFooter || '',
              customerName: inv.customerName || 'Walk-in Guest',
              customerPhone: inv.customerPhone || '',
              items: Array.isArray(inv.items)
                ? inv.items.map((it: Record<string, unknown>) => ({
                    name: String(it.itemName || it.name || 'Item'),
                    variantName: String(it.variantName || ''),
                    hsnCode: String(it.hsnCode || ''),
                    quantity: Number(it.quantity || 1),
                    unitPrice: Number(it.unitPrice || 0),
                    lineTotal: Number(it.lineTotal || 0),
                  }))
                : [],
              subtotal: Number(inv.subtotal || 0),
              taxAmount: Number(inv.taxAmount || 0),
              discountAmount: Number(inv.discountAmount || 0),
              totalAmount: Number(inv.totalAmount || 0),
              paymentMode: Array.isArray(inv.payments) && inv.payments[0]?.method ? String(inv.payments[0].method) : 'PAID',
            });
          })
          .catch((err) => {
            if (!cancelled) {
              setLoadError(err instanceof Error ? err.message : 'Unable to load this digital bill.');
            }
          })
          .finally(() => {
            if (!cancelled) setIsLoadingBill(false);
          });

        return () => {
          cancelled = true;
        };
      }
    }
  }, [initialData]);

  // Generate QR code for the current URL so anyone looking at this screen can share or verify
  useEffect(() => {
    if (typeof window !== 'undefined') {
      QRCode.toDataURL(window.location.href, { width: 140, margin: 1 })
        .then(setQrDataUrl)
        .catch((err) => console.error('QR code generation error', err));
    }
  }, [bill]);

  const dateFormatted = new Date(bill.createdAt).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeFormatted = new Date(bill.createdAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const barcodeSvg = generateBarcodeSvg(bill.invoiceNumber, 1.3, 34);

  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);

  const handlePrintPdf = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    try {
      setIsDownloadingPdf(true);
      await downloadDigitalBillPdf(bill, dateFormatted, timeFormatted, qrDataUrl);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleShareWhatsApp = () => {
    const cleanPhone = bill.customerPhone ? bill.customerPhone.replace(/\D/g, '') : '';
    const targetPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

    const itemsSummary = bill.items
      .map((it) => `• ${it.quantity}x ${it.name} (${it.variantName || 'Std'}) - ₹${it.lineTotal.toFixed(2)}`)
      .join('\n');

    const msg = `✨ *${bill.storeName}* ✨
${bill.storeAddress}
GSTIN: ${bill.storeGstin}
────────────────────────────
🧾 *Tax Invoice:* #${bill.invoiceNumber}
👤 *Customer:* ${bill.customerName || 'Valued Guest'}
📅 *Date:* ${dateFormatted}, ${timeFormatted}
────────────────────────────
🛍️ *ITEMS:*
${itemsSummary}
────────────────────────────
💰 *Subtotal:* ₹${bill.subtotal.toFixed(2)}
🏷️ *GST (5%):* ₹${bill.taxAmount.toFixed(2)}
${bill.discountAmount > 0 ? `🎉 *Discount/Savings:* -₹${bill.discountAmount.toFixed(2)}\n` : ''}⭐ *TOTAL PAID:* ₹${bill.totalAmount.toFixed(2)} (${bill.paymentMode})
────────────────────────────
👉 *Tap to view your Digital Tax Invoice:*
${window.location.href}

🙏 *Thank you for shopping with us! Visit again.*`;

    const encoded = encodeURIComponent(msg);
    const waUrl = targetPhone ? `https://wa.me/${targetPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
    window.open(waUrl, '_blank');
  };

  const handleCopyLink = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  return (
    <div
      className="digital-bill-scroll-root"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        overflowY: 'auto',
        overflowX: 'hidden',
        WebkitOverflowScrolling: 'touch',
        touchAction: 'pan-y',
        zIndex: 50,
        background: '#f4f4f5',
        color: '#0f172a',
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        padding: '16px 12px calc(96px + env(safe-area-inset-bottom, 0px)) 12px',
      }}
    >
      {/* Top Utility Bar */}
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          margin: '0 auto 14px auto',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
        className="no-print"
      >
        {!isPublicView ? (
          <button
            type="button"
            onClick={onBackToPos || (() => { window.location.href = '/'; })}
            style={{
              background: '#ffffff',
              color: '#334155',
              border: '1px solid #e2e8f0',
              padding: '7px 14px',
              borderRadius: '8px',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <span>←</span>
            <span>Back to POS</span>
          </button>
        ) : (
          <div style={{ color: '#475569', fontSize: '0.82rem', fontWeight: 600 }}>
            Digital Tax Invoice
          </div>
        )}

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isDownloadingPdf}
            style={{
              background: '#0f172a',
              color: '#ffffff',
              border: 'none',
              padding: '7px 12px',
              borderRadius: '8px',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: isDownloadingPdf ? 'wait' : 'pointer',
              transition: 'all 0.2s ease',
            }}
          >
            {isDownloadingPdf ? 'Saving...' : '⬇ Download PDF'}
          </button>
          <button
            type="button"
            onClick={handleCopyLink}
            style={{
              background: copiedLink ? '#ecfdf5' : '#ffffff',
              color: copiedLink ? '#047857' : '#334155',
              border: `1px solid ${copiedLink ? '#a7f3d0' : '#e2e8f0'}`,
              padding: '7px 12px',
              borderRadius: '8px',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
          >
            {copiedLink ? '✓ Link Copied' : 'Copy Link'}
          </button>
        </div>
      </div>

      {/* Main Luxury Digital Receipt Card */}
      {isLoadingBill ? (
        <div
          style={{
            width: '100%',
            maxWidth: '480px',
            background: '#ffffff',
            borderRadius: '16px',
            padding: '32px',
            textAlign: 'center',
            color: '#475569',
            fontWeight: 600,
          }}
        >
          Loading your Digital Tax Invoice...
        </div>
      ) : loadError ? (
        <div
          style={{
            width: '100%',
            maxWidth: '480px',
            background: '#ffffff',
            borderRadius: '16px',
            padding: '32px',
            textAlign: 'center',
            color: '#b91c1c',
            fontWeight: 600,
          }}
        >
          {loadError}
        </div>
      ) : (
      <div
        ref={billContainerRef}
        id="digital-receipt-card"
        style={{
          width: '100%',
          maxWidth: '520px',
          margin: '0 auto',
          background: '#ffffff',
          borderRadius: '16px',
          boxShadow: '0 10px 30px rgba(15, 23, 42, 0.08)',
          overflow: 'hidden',
          border: '1px solid #e4e4e7',
        }}
      >
        {/* Subtle Top Accent Bar */}
        <div style={{ height: '4px', background: '#0f172a' }} />

        {/* Store Brand Header */}
        <div
          style={{
            padding: '28px 24px 20px 24px',
            textAlign: 'center',
            borderBottom: '1px solid #f1f5f9',
            background: '#ffffff',
          }}
        >
          <img
            src={bill.storeLogoUrl || './krunnex-pos-logo.png'}
            alt={bill.storeName}
            style={{
              height: '54px',
              maxWidth: '180px',
              objectFit: 'contain',
              margin: '0 auto 12px auto',
              display: 'block',
            }}
          />
          <h1
            style={{
              margin: '0 0 6px 0',
              fontSize: '1.25rem',
              fontWeight: 700,
              letterSpacing: '0.06em',
              color: '#0f172a',
              textTransform: 'uppercase',
              lineHeight: 1.25,
            }}
          >
            {bill.storeName || 'DUPPATI'}
          </h1>
          <p
            style={{
              margin: '0 auto 6px auto',
              maxWidth: '380px',
              fontSize: '0.78rem',
              fontWeight: 400,
              color: '#64748b',
              lineHeight: 1.45,
            }}
          >
            {bill.storeAddress}
          </p>
          <div
            style={{
              fontSize: '0.74rem',
              fontWeight: 500,
              color: '#475569',
              display: 'flex',
              justifyContent: 'center',
              gap: '12px',
              flexWrap: 'wrap',
              marginTop: '4px',
            }}
          >
            {bill.storeGstin && <span>GSTIN: {bill.storeGstin}</span>}
            {bill.storePhone && <span>• Tel: {bill.storePhone}</span>}
          </div>
          <div
            style={{
              marginTop: '14px',
              paddingTop: '10px',
              borderTop: '1px solid #f1f5f9',
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.2em',
              color: '#64748b',
              textTransform: 'uppercase',
            }}
          >
            {bill.receiptTitle || 'Tax Invoice'}
          </div>
        </div>

        {/* Invoice & Customer Meta Grid */}
        <div
          style={{
            margin: '16px 20px 4px 20px',
            padding: '14px 16px',
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '10px 16px',
            fontSize: '0.8rem',
          }}
        >
          <div>
            <div style={{ fontSize: '0.68rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Invoice No
            </div>
            <div style={{ fontWeight: 700, color: '#0f172a', fontFamily: 'monospace', fontSize: '0.88rem', marginTop: '2px' }}>
              #{bill.invoiceNumber}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Status
            </div>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                background: '#ecfdf5',
                color: '#047857',
                border: '1px solid #a7f3d0',
                padding: '2px 9px',
                borderRadius: '999px',
                fontSize: '0.7rem',
                fontWeight: 700,
                marginTop: '2px',
              }}
            >
              <IconCheckCircle size={12} />
              <span>PAID • {bill.paymentMode}</span>
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.68rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Date &amp; Time
            </div>
            <div style={{ fontWeight: 600, color: '#1e293b', marginTop: '2px' }}>
              {dateFormatted}, {timeFormatted}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.68rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Billed To
            </div>
            <div style={{ fontWeight: 600, color: '#1e293b', marginTop: '2px' }}>
              {bill.customerName || 'Walk-in Guest'}
            </div>
          </div>
        </div>

        {/* Itemized Table */}
        <div style={{ padding: '16px 20px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem', fontVariantNumeric: 'tabular-nums' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #cbd5e1', textAlign: 'left', color: '#64748b', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                <th style={{ padding: '8px 0', fontWeight: 700, width: '50%' }}>Item</th>
                <th style={{ padding: '8px 4px', fontWeight: 700, textAlign: 'center', width: '12%' }}>Qty</th>
                <th style={{ padding: '8px 4px', fontWeight: 700, textAlign: 'right', width: '18%' }}>Rate</th>
                <th style={{ padding: '8px 0', fontWeight: 700, textAlign: 'right', width: '20%' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {bill.items.map((item, idx) => (
                <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '11px 0', verticalAlign: 'top' }}>
                    <div style={{ fontWeight: 600, color: '#0f172a', fontSize: '0.88rem', lineHeight: 1.35 }}>{item.name}</div>
                    {item.variantName && (
                      <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '2px' }}>
                        {item.variantName}
                      </div>
                    )}
                    {item.hsnCode && (
                      <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginTop: '1px' }}>
                        HSN: {item.hsnCode}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '11px 4px', textAlign: 'center', verticalAlign: 'top', fontWeight: 600, color: '#334155' }}>
                    {item.quantity}
                  </td>
                  <td style={{ padding: '11px 4px', textAlign: 'right', verticalAlign: 'top', fontWeight: 500, color: '#475569' }}>
                    ₹{item.unitPrice.toFixed(2)}
                  </td>
                  <td style={{ padding: '11px 0', textAlign: 'right', verticalAlign: 'top', fontWeight: 700, color: '#0f172a' }}>
                    ₹{item.lineTotal.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Pricing Totals Box */}
          <div
            style={{
              borderTop: '1px solid #e2e8f0',
              marginTop: '8px',
              paddingTop: '12px',
              fontSize: '0.84rem',
              color: '#475569',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
              <span>Subtotal (Taxable)</span>
              <span style={{ fontWeight: 600, color: '#0f172a' }}>₹{bill.subtotal.toFixed(2)}</span>
            </div>

            {bill.discountAmount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', color: '#059669', fontWeight: 600 }}>
                <span>Savings / Discount</span>
                <span>-₹{bill.discountAmount.toFixed(2)}</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
              <span>CGST + SGST</span>
              <span style={{ fontWeight: 600, color: '#0f172a' }}>₹{bill.taxAmount.toFixed(2)}</span>
            </div>

            {/* Net Total Box */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: '#0f172a',
                borderRadius: '10px',
                padding: '13px 16px',
                margin: '12px 0 4px 0',
                color: '#ffffff',
              }}
            >
              <div>
                <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#94a3b8', fontWeight: 600 }}>
                  Total Paid
                </div>
                <div style={{ fontSize: '0.78rem', color: '#cbd5e1', marginTop: '1px' }}>
                  Paid via {bill.paymentMode} {bill.paymentRef ? `(${bill.paymentRef})` : ''}
                </div>
              </div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ffffff' }}>
                ₹{bill.totalAmount.toFixed(2)}
              </div>
            </div>
          </div>

          {/* Barcode & Verification Section */}
          <div
            style={{
              marginTop: '16px',
              paddingTop: '12px',
              borderTop: '1px dashed #cbd5e1',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: '16px',
                margin: '6px 0',
              }}
            >
              <div style={{ maxWidth: '180px', overflow: 'hidden' }}>
                <div dangerouslySetInnerHTML={{ __html: barcodeSvg }} />
                <div style={{ fontSize: '0.68rem', fontFamily: 'monospace', color: '#64748b' }}>
                  {bill.invoiceNumber}
                </div>
              </div>

              {qrDataUrl && (
                <div style={{ textAlign: 'center' }}>
                  <img src={qrDataUrl} alt="Verify QR" style={{ width: '56px', height: '56px', display: 'block', margin: '0 auto' }} />
                  <div style={{ fontSize: '0.62rem', color: '#94a3b8', marginTop: '2px' }}>Verify Bill</div>
                </div>
              )}
            </div>

            <p style={{ margin: '8px 0 2px 0', fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>
              🌿 7 Days Return / Size Exchange with this digital e-bill.
            </p>
            <p style={{ margin: '0', fontSize: '0.68rem', color: '#94a3b8' }}>
              Thank you for shopping with us! This is an electronically generated tax invoice.
            </p>
          </div>
        </div>

        {/* Download & Actions Footer */}
        <div
          style={{
            background: '#f8fafc',
            borderTop: '1px solid #e2e8f0',
            padding: '14px 16px',
            display: 'flex',
            gap: '8px',
            flexWrap: 'wrap',
          }}
          className="no-print"
        >
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isDownloadingPdf}
            style={{
              flex: '1 1 140px',
              background: '#0f172a',
              color: '#ffffff',
              border: 'none',
              padding: '11px 12px',
              borderRadius: '10px',
              fontSize: '0.84rem',
              fontWeight: 700,
              cursor: isDownloadingPdf ? 'wait' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <span>⬇</span>
            <span>{isDownloadingPdf ? 'Saving PDF...' : 'Download PDF'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            title="Print Invoice"
            style={{
              background: '#ffffff',
              color: '#0f172a',
              border: '1px solid #cbd5e1',
              padding: '11px 12px',
              borderRadius: '10px',
              fontSize: '0.84rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
            }}
          >
            <IconPrinter size={15} />
            <span>Print</span>
          </button>

          <button
            type="button"
            onClick={handleShareWhatsApp}
            style={{
              flex: '1 1 140px',
              background: '#16a34a',
              color: '#ffffff',
              border: 'none',
              padding: '11px 12px',
              borderRadius: '10px',
              fontSize: '0.84rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <IconWhatsApp size={16} />
            <span>Send to WhatsApp</span>
          </button>
        </div>
      </div>
      )}

      {/* Print Stylesheet */}
      <style>{`
        @media print {
          body {
            background: #ffffff !important;
            padding: 0 !important;
            overflow: visible !important;
          }
          .digital-bill-scroll-root {
            position: static !important;
            overflow: visible !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          .no-print {
            display: none !important;
          }
          #digital-receipt-card {
            box-shadow: none !important;
            border: none !important;
            max-width: 100% !important;
            width: 100% !important;
          }
        }
      `}</style>
    </div>
  );
};
