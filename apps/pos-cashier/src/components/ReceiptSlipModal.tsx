import React, { useState } from 'react';
import type { CustomerBillPrintData } from '../utils/printReceipt';
import { printCustomerBill } from '../utils/printReceipt';
import {
  printCustomerBillESCPOS,
  getThermalPrinterConfig,
  getReceiptTemplateSettings,
  isWebUSBSupported,
  isWebSerialSupported,
  pairWebUsbPrinter,
  pairWebSerialPrinter,
} from '../services/thermalPrinterService';
import { IconPrinter, IconWhatsApp, IconCheckCircle } from './icons';
import { posApiClient } from '../api/posApiClient';

interface ReceiptSlipModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: CustomerBillPrintData | null;
  customerPhone?: string;
}

export const ReceiptSlipModal: React.FC<ReceiptSlipModalProps> = ({
  isOpen,
  onClose,
  data,
  customerPhone = '',
}) => {
  const [usbStatus, setUsbStatus] = useState<string | null>(null);
  const [isPrintingUsb, setIsPrintingUsb] = useState<boolean>(false);

  if (!isOpen || !data) return null;

  const isPaid = data.balanceDue <= 0.01;
  const dateFormatted = data.createdAt
    ? new Date(data.createdAt).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : new Date().toLocaleDateString('en-IN');
  const timeFormatted = data.createdAt
    ? new Date(data.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // 1-Click WhatsApp Send (uses MSG91 API when customer phone is entered, falls back to wa.me)
  const handleWhatsAppShare = async () => {
    const phone = customerPhone.replace(/\D/g, '');
    const cleanPhone = phone.length === 10 ? `91${phone}` : phone;

    if (cleanPhone && data.invoiceNumber) {
      try {
        setUsbStatus('Sending WhatsApp Digital Bill...');
        await posApiClient.sendWhatsAppBill(data.invoiceNumber, cleanPhone, data.customerName);
        setUsbStatus(`✓ WhatsApp Digital Bill sent to +${cleanPhone}`);
        return;
      } catch {
        // Fall back to wa.me share below if MSG91/network fails
      }
    }

    const itemsSummary = data.items
      .map(
        (it) =>
          `• ${it.quantity}x ${it.name} (${it.variantName || 'Standard'}) - ₹${it.lineTotal.toLocaleString('en-IN')}`
      )
      .join('\n');

    const baseOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://krunnex-pos.vercel.app';
    const invNum = data.invoiceNumber || data.orderNumber;
    let liveBillUrl = `${baseOrigin}/bill?id=${invNum}`;
    try {
      const enc = btoa(encodeURIComponent(JSON.stringify(data)));
      liveBillUrl = `${baseOrigin}/bill?id=${invNum}&data=${enc}`;
    } catch {}

    const msg = `✨ *DUPPATI - DIGITAL BILL*
Invoice: #${invNum}
Date: ${dateFormatted} ${timeFormatted}
Store: ${data.outletName || 'DUPPATI'}
────────────────────────────
${itemsSummary}
────────────────────────────
Subtotal: ₹${data.subtotal.toLocaleString('en-IN')}
GST (5% Textile): ₹${data.taxAmount.toLocaleString('en-IN')}
${data.discountAmount > 0 ? `Savings / Discount: -₹${data.discountAmount.toLocaleString('en-IN')}\n` : ''}*Total Paid: ₹${data.totalAmount.toLocaleString('en-IN')}*
Payment Mode: ${data.payments[0]?.method || 'UPI'}
────────────────────────────
👉 *Tap to view your Digital Tax Invoice:*
${liveBillUrl}

🔄 *Exchange Policy:* 7 days exchange with this digital bill.
Thank you for shopping with us! 🌿`;

    const encoded = encodeURIComponent(msg);
    const waUrl = cleanPhone ? `https://wa.me/${cleanPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
    window.open(waUrl, '_blank');
  };

  // Smart Thermal Print: respects saved Printer Settings (System 80mm USB / WebSerial / WebUSB)
  const printerConfig = getThermalPrinterConfig();
  const handleDirectUsbPrint = async () => {
    setIsPrintingUsb(true);
    setUsbStatus(null);
    try {
      if (printerConfig.connection === 'BROWSER_POPUP') {
        printCustomerBill(data);
        setUsbStatus(`✓ Sent to ${printerConfig.paperWidth} System Thermal Printer!`);
        return;
      }

      const printed = await printCustomerBillESCPOS(data);
      if (printed) {
        setUsbStatus('✓ Receipt printed directly to thermal printer!');
      } else if (printerConfig.connection === 'WEB_SERIAL') {
        if (isWebSerialSupported()) {
          const devName = await pairWebSerialPrinter();
          const retryPrinted = await printCustomerBillESCPOS(data);
          setUsbStatus(retryPrinted ? `✓ Connected to ${devName} and printed!` : `Connected to ${devName}.`);
        } else {
          setUsbStatus('WebSerial not supported on this browser. Use Chrome/Edge or System Print.');
        }
      } else if (isWebUSBSupported()) {
        const devName = await pairWebUsbPrinter();
        const retryPrinted = await printCustomerBillESCPOS(data);
        setUsbStatus(retryPrinted ? `✓ Connected to ${devName} and printed!` : `Connected to ${devName}.`);
      } else {
        setUsbStatus('WebUSB not supported on this browser. Use Chrome/Edge or System Print.');
      }
    } catch (err: any) {
      setUsbStatus(`Printer: ${err?.message || 'Device error'}`);
    } finally {
      setIsPrintingUsb(false);
    }
  };

  // Explicit System Print (Only if user clicks it intentionally)
  const handleSystemPrint = () => {
    printCustomerBill(data);
  };

  return (
    <div
      className="modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        zIndex: 1200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Digital Receipt Slip"
    >
      <div
        style={{
          width: '100%',
          maxWidth: '430px',
          maxHeight: '94vh',
          display: 'flex',
          flexDirection: 'column',
          background: '#ffffff',
          borderRadius: '16px',
          overflow: 'hidden',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
          border: '1px solid #e2e8f0',
        }}
      >
        {/* Modal Top Bar */}
        <div
          style={{
            padding: '12px 18px',
            background: '#0f172a',
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ color: '#10b981' }}><IconCheckCircle size={18} /></span>
            <div>
              <div style={{ fontSize: '0.92rem', fontWeight: 800 }}>Digital Receipt Slip</div>
              <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>Zero-Popup Clean Billing</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              fontSize: '1.2rem',
              cursor: 'pointer',
              lineHeight: 1,
            }}
            title="Close slip"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Realistic 80mm Thermal Receipt View */}
        {(() => {
          const tpl = getReceiptTemplateSettings();
          const storeName = data.outletName || tpl.storeName || 'DUPPATI';
          const storeAddress = data.outletAddress !== undefined ? data.outletAddress : tpl.address;
          const storePhone = data.outletPhone !== undefined ? data.outletPhone : tpl.phone;
          const storeGstin = data.outletGstin !== undefined ? data.outletGstin : tpl.gstin;
          const billTitle = data.receiptTitle || tpl.receiptTitle || (isPaid ? 'TAX INVOICE' : 'BILL ESTIMATE');
          const footerText = data.receiptFooter || tpl.receiptFooter;
          const logoUrl = data.receiptLogoUrl || tpl.receiptLogoUrl;
          const totalQty = data.items.reduce((s, it) => s + it.quantity, 0);
          const fontFamily =
            tpl.fontStyle === 'THERMAL_MONO'
              ? '"Cascadia Mono", Consolas, "Courier New", monospace'
              : '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

          return (
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: '16px 20px',
                background: '#e2e8f0',
              }}
            >
              <div
                style={{
                  background: '#ffffff',
                  padding: '18px 14px',
                  borderRadius: '4px',
                  boxShadow: '0 4px 14px rgba(15, 23, 42, 0.14)',
                  fontFamily,
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  color: '#000000',
                  lineHeight: 1.4,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {/* Store Header + Monochrome Logo */}
                <div style={{ textAlign: 'center', marginBottom: '10px' }}>
                  {tpl.showLogo && logoUrl && (
                    <div style={{ marginBottom: '6px' }}>
                      <img
                        src={logoUrl}
                        alt={storeName}
                        style={{ maxWidth: `${tpl.logoWidthPx || 140}px`, maxHeight: '72px', objectFit: 'contain' }}
                      />
                    </div>
                  )}
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                    {storeName}
                  </div>
                  {storeAddress && <div style={{ fontSize: '0.72rem' }}>{storeAddress}</div>}
                  {storePhone && <div style={{ fontSize: '0.72rem' }}>Ph: {storePhone}</div>}
                  {storeGstin && <div style={{ fontSize: '0.72rem', fontWeight: 700 }}>GSTIN: {storeGstin}</div>}
                  <div
                    style={{
                      margin: '8px 0',
                      padding: '4px 0',
                      borderTop: '1px dashed #000000',
                      borderBottom: '1px dashed #000000',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      letterSpacing: '0.06em',
                    }}
                  >
                    {billTitle}
                  </div>
                </div>

                {/* Meta Table */}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '2px' }}>
                  <span><strong>Bill No:</strong> #{data.invoiceNumber || data.orderNumber}</span>
                  <span>{dateFormatted}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '6px' }}>
                  <span><strong>Items:</strong> {data.items.length} ({totalQty} Qty)</span>
                  <span>{timeFormatted}</span>
                </div>
                {data.customerName && data.customerName !== 'Walk-in Guest' && (
                  <div style={{ fontSize: '0.74rem', marginBottom: '6px' }}>
                    <strong>Customer:</strong> {data.customerName}{data.customerPhone ? ` (${data.customerPhone})` : ''}
                  </div>
                )}

                {/* Items Header */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 34px 56px 64px',
                    padding: '4px 0',
                    borderTop: '1px dashed #000000',
                    borderBottom: '1px dashed #000000',
                    fontWeight: 700,
                    fontSize: '0.72rem',
                  }}
                >
                  <span>ITEM / HSN</span>
                  <span style={{ textAlign: 'center' }}>QTY</span>
                  <span style={{ textAlign: 'right' }}>RATE</span>
                  <span style={{ textAlign: 'right' }}>AMT</span>
                </div>

                {/* Items List */}
                <div style={{ margin: '6px 0', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  {data.items.map((it, idx) => {
                    const rate = it.unitPrice ?? (it.quantity > 0 ? it.lineTotal / it.quantity : it.lineTotal);
                    const subParts: string[] = [];
                    if (it.variantName && it.variantName !== 'Standard') subParts.push(it.variantName);
                    if (tpl.showHsn && it.hsnCode) subParts.push(`HSN:${it.hsnCode}`);
                    if (it.taxRate !== undefined) subParts.push(`GST:${it.taxRate}%`);
                    return (
                      <div key={idx} style={{ borderBottom: '1px dotted #cbd5e1', paddingBottom: '4px' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.77rem' }}>{it.name}</div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 34px 56px 64px', fontSize: '0.72rem', alignItems: 'center' }}>
                          <span style={{ color: '#475569' }}>{subParts.join(' · ') || '—'}</span>
                          <span style={{ textAlign: 'center' }}>{it.quantity}</span>
                          <span style={{ textAlign: 'right' }}>{rate.toFixed(2)}</span>
                          <span style={{ textAlign: 'right', fontWeight: 700 }}>{it.lineTotal.toFixed(2)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Totals Section */}
                <div style={{ borderTop: '1px dashed #000000', paddingTop: '6px', marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '0.76rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Taxable Subtotal:</span>
                    <span>₹{data.subtotal.toFixed(2)}</span>
                  </div>
                  {data.discountAmount > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>Discount:</span>
                      <span>-₹{data.discountAmount.toFixed(2)}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>CGST:</span>
                    <span>₹{(data.taxAmount / 2).toFixed(2)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>SGST:</span>
                    <span>₹{(data.taxAmount - data.taxAmount / 2).toFixed(2)}</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '0.96rem',
                      fontWeight: 700,
                      borderTop: '1px dashed #000000',
                      borderBottom: '1px dashed #000000',
                      padding: '5px 0',
                      margin: '4px 0',
                    }}
                  >
                    <span>NET PAYABLE</span>
                    <span>₹{data.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem' }}>
                    <span>Paid ({data.payments[0]?.method || 'UPI'}):</span>
                    <strong>₹{(data.amountPaid || data.totalAmount).toFixed(2)}</strong>
                  </div>
                </div>

                {/* Footer Message */}
                <div style={{ borderTop: '1px dashed #000000', textAlign: 'center', fontSize: '0.7rem', marginTop: '8px', paddingTop: '6px', lineHeight: 1.4, whiteSpace: 'pre-line' }}>
                  {footerText}
                </div>
                {tpl.showInvoiceBarcode && (
                  <div style={{ textAlign: 'center', marginTop: '6px', fontSize: '0.68rem', letterSpacing: '2px', color: '#334155' }}>
                    ||| |||| || ||| {data.invoiceNumber || data.orderNumber}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* USB Status Feedback */}
        {usbStatus && (
          <div
            style={{
              padding: '6px 16px',
              background: usbStatus.startsWith('✓') ? '#ecfdf5' : '#fef2f2',
              borderTop: '1px solid #cbd5e1',
              color: usbStatus.startsWith('✓') ? '#047857' : '#b91c1c',
              fontSize: '0.75rem',
              fontWeight: 700,
              textAlign: 'center',
            }}
          >
            {usbStatus}
          </div>
        )}

        {/* Actions Footer */}
        <div
          style={{
            padding: '12px 18px',
            background: '#ffffff',
            borderTop: '1px solid #e2e8f0',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <button
              type="button"
              onClick={handleWhatsAppShare}
              style={{
                padding: '9px 12px',
                borderRadius: '8px',
                background: '#25D366',
                color: '#ffffff',
                border: 'none',
                fontWeight: 800,
                fontSize: '0.82rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <IconWhatsApp size={16} />
              <span>WhatsApp E-Bill</span>
            </button>

            <button
              type="button"
              onClick={handleDirectUsbPrint}
              disabled={isPrintingUsb}
              style={{
                padding: '9px 12px',
                borderRadius: '8px',
                background: '#047857',
                color: '#ffffff',
                border: 'none',
                fontWeight: 800,
                fontSize: '0.82rem',
                cursor: isPrintingUsb ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
              title="Prints receipt using your selected Thermal Printer mode"
            >
              <IconPrinter size={16} />
              <span>
                {isPrintingUsb
                  ? 'Printing...'
                  : printerConfig.connection === 'BROWSER_POPUP'
                  ? `Print ${printerConfig.paperWidth} Receipt`
                  : printerConfig.connection === 'WEB_SERIAL'
                  ? 'Direct Serial Thermal'
                  : 'Direct USB Thermal'}
              </span>
            </button>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button
              type="button"
              onClick={handleSystemPrint}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#64748b',
                fontSize: '0.75rem',
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              Open Windows System Print Dialog (if needed)
            </button>

            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '6px 16px',
                borderRadius: '6px',
                background: '#0f172a',
                color: '#ffffff',
                border: 'none',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Done / Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
