import { useRef, useState } from 'react';
import QRCode from 'qrcode';
import { posApiClient, RetailInvoiceSaveError } from '../api/posApiClient';
import type { CartItem } from '../types/pos';
import { createRetailReceipt, type RetailInvoiceDetail } from '../utils/retailReceipt';
import type { DigitalBillData } from './DigitalBillView';
import { calculateRetailTotals, roundMoney } from '../utils/retailTotals';
import { ReceiptSlipModal } from './ReceiptSlipModal';

type PaymentMethod = 'CASH' | 'UPI' | 'CARD';
type Payment = { method: PaymentMethod; amount: number; referenceNo?: string };

interface RetailCheckoutPanelProps {
  cartItems: CartItem[];
  onSignIn: () => void;
  onBusyChange: (busy: boolean) => void;
  onCheckoutSuccess: (invoiceNumber: string) => void;
  onNextSale: () => void;
}

const paymentOptions = [
  { id: 'CASH', label: 'Cash', icon: '💵' },
  { id: 'UPI', label: 'UPI', icon: '📲' },
  { id: 'CARD', label: 'Card', icon: '💳' },
  { id: 'SPLIT', label: 'Split', icon: '⇄' },
] as const;

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function RetailCheckoutPanel({ cartItems, onSignIn, onBusyChange, onCheckoutSuccess, onNextSale }: RetailCheckoutPanelProps) {
  const requestId = useRef<string | null>(null);
  const inFlight = useRef(false);
  const [method, setMethod] = useState<PaymentMethod | 'SPLIT'>('CASH');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(true);
  const [autoWhatsApp, setAutoWhatsApp] = useState(false);
  const [billDiscount, setBillDiscount] = useState('');
  const [billNote, setBillNote] = useState('');
  const [returningInfo, setReturningInfo] = useState<{ name: string; count: number } | null>(null);
  const [cash, setCash] = useState('');
  const [reference, setReference] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retryPending, setRetryPending] = useState(false);
  const fieldsLocked = busy || retryPending;
  const [error, setError] = useState('');
  const [result, setResult] = useState<RetailInvoiceDetail | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [billLink, setBillLink] = useState('');
  const [qr, setQr] = useState('');

  const { subtotal, taxAmount: tax, totalAmount: rawTotal } = calculateRetailTotals(cartItems);
  const discountVal = Math.max(0, Math.min(rawTotal, Number(billDiscount) || 0));
  const total = roundMoney(Math.max(0, rawTotal - discountVal));
  const confirmedTotal = useRef<number | null>(null);
  const cashAmount = Number(cash);
  const upiAmount = roundMoney(total - cashAmount);
  const validCash = Number.isFinite(cashAmount) && cashAmount >= total;
  const validSplit = Number.isFinite(cashAmount) && cashAmount > 0 && upiAmount > 0;
  const needsConfirmation = method !== 'CASH';

  function shareReceipt({ store, invoice }: RetailInvoiceDetail) {
    const bill: DigitalBillData = {
      invoiceNumber: invoice.invoiceNumber,
      createdAt: invoice.createdAt,
      storeName: store.name,
      storeAddress: store.address,
      storeGstin: store.gstin,
      storePhone: store.phone,
      items: invoice.items.map((item) => ({ ...item, name: item.itemName })),
      subtotal: invoice.subtotal,
      taxAmount: invoice.taxAmount,
      discountAmount: invoice.discountAmount,
      totalAmount: invoice.totalAmount,
      paymentMode: method,
    };
    try {
      localStorage.setItem(`krunnex_bill_${invoice.invoiceNumber}`, JSON.stringify(bill));
    } catch {
      // The shared link also carries the receipt data.
    }
    const url = new URL('/bill', window.location.origin);
    url.searchParams.set('id', invoice.invoiceNumber);
    url.searchParams.set('data', btoa(encodeURIComponent(JSON.stringify(bill))));
    setBillLink(url.href);
    void QRCode.toDataURL(url.href, { width: 180, margin: 2 }).then(setQr).catch(() => {});
  }

  async function settle(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current || result) return;
    if (!posApiClient.getToken()) {
      onSignIn();
      return;
    }
    if (!cartItems.length || total <= 0 || cartItems.some((item) => item.selectedAddOns.length || item.product.taxRate?.isInclusive)) {
      setError('Review the items and tax settings before completing this sale.');
      return;
    }
    if ((method === 'CASH' && !validCash) || (method === 'SPLIT' && !validSplit) || (needsConfirmation && (!confirmed || confirmedTotal.current !== total))) {
      setError('Check the amount received and confirm the payment.');
      return;
    }

    const payments: Payment[] = method === 'SPLIT'
      ? [{ method: 'CASH', amount: cashAmount }, { method: 'UPI', amount: upiAmount, referenceNo: reference.trim() || undefined }]
      : [{ method, amount: total, referenceNo: needsConfirmation ? reference.trim() || undefined : undefined }];
    inFlight.current = true;
    setBusy(true);
    onBusyChange(true);
    setError('');
    let saved: RetailInvoiceDetail;
    let uncertain = false;
    try {
      if (!requestId.current) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
        requestId.current = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
      }
      saved = await posApiClient.createInvoice({
        requestId: requestId.current,
        customerName: customerName.trim() || undefined,
        customerPhone: phone || undefined,
        ...(discountVal > 0 ? { discountAmount: discountVal } : {}),
        items: cartItems.map((item) => ({
          productId: item.product.id,
          variantId: item.selectedVariant?.id ?? null,
          ...(item.barcodeUnitId ? { barcodeUnitId: item.barcodeUnitId } : {}),
          quantity: item.quantity,
        })),
        payments,
      });
    } catch (failure) {
      uncertain = failure instanceof RetailInvoiceSaveError && failure.outcomeUncertain;
      setError(uncertain
        ? 'The sale may already be saved. Retry this same sale to recover the invoice.'
        : failure instanceof Error ? failure.message : 'Unable to save the invoice.');
      return;
    } finally {
      inFlight.current = false;
      setBusy(false);
      setRetryPending(uncertain);
      onBusyChange(uncertain);
    }
    setResult(saved);
    onCheckoutSuccess(saved.invoice.invoiceNumber);
    shareReceipt(saved);
    if (autoPrintReceipt) {
      setReceiptOpen(true);
    }
  }

  const whatsapp = phone && billLink && result
    ? `https://wa.me/91${phone}?text=${encodeURIComponent(`${result.store.name} · Invoice ${result.invoice.invoiceNumber} · ${currency.format(result.invoice.totalAmount)}\n${billLink}`)}`
    : '';

  return (
    <section className="register-payment-panel" aria-label={result ? 'Sale complete' : 'Payment'}>
      <header className="register-payment-panel-header">
        <h2 id="register-payment-title" className="krunnex-checkout-title">{result ? 'Sale complete' : 'Checkout'}</h2>
        <span className="krunnex-bill-mode-pill">Bill No: <strong>{result ? result.invoice.invoiceNumber : 'DRAFT'}</strong></span>
      </header>

      {result ? (
        <section className="register-payment-body">
          <strong>{currency.format(result.invoice.totalAmount)}</strong>
          {method === 'CASH' && cashAmount > result.invoice.totalAmount && <p>Change due {currency.format(cashAmount - result.invoice.totalAmount)}</p>}
          {qr && <details><summary>Receipt QR code</summary><img src={qr} width="180" height="180" alt="Scan to view the digital receipt" /></details>}
          <div className="register-scan-actions">
            <button type="button" onClick={() => setReceiptOpen(true)}>Print receipt</button>
            {billLink && <a href={billLink} target="_blank" rel="noreferrer">Open digital receipt</a>}
            {whatsapp && <a href={whatsapp} target="_blank" rel="noreferrer">Share on WhatsApp</a>}
          </div>
          <button type="button" className="register-primary" onClick={onNextSale}>Next sale</button>
          <ReceiptSlipModal
            isOpen={receiptOpen}
            onClose={() => setReceiptOpen(false)}
            data={createRetailReceipt(result)}
            customerPhone={phone}
          />
        </section>
      ) : (
        <form className="register-payment-body krunnex-pay-form" onSubmit={settle}>
          <div className="krunnex-pay-top">
            {/* Left Column: Customer + Discount & Note */}
            <div className="krunnex-dock-col">
              <div className="krunnex-pay-section">
                <div className="krunnex-pay-section-head">
                  <span>👤 Customer</span>
                </div>
                <label className="krunnex-icon-input">
                  <span className="krunnex-input-icon">👤</span>
                  <input
                    aria-label="Name"
                    placeholder="Customer name (optional)"
                    value={customerName}
                    onChange={(event) => setCustomerName(event.target.value)}
                    disabled={fieldsLocked}
                  />
                </label>
                <label className="krunnex-sr-label">
                  Customer mobile (optional)
                  <div className="krunnex-phone-group">
                    <span className="krunnex-phone-prefix">📞 +91</span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      pattern="[0-9]{10}"
                      maxLength={10}
                      placeholder="98765 43210"
                      value={phone}
                      onChange={(event) => {
                        const digits = event.target.value.replace(/\D/g, '');
                        setPhone(digits);
                        setReturningInfo(null);
                        if (digits.length === 10 && posApiClient.getToken()) {
                          posApiClient.lookupCustomer(digits).then((res) => {
                            if (res.found && res.customer) {
                              setReturningInfo({ name: res.customer.name, count: res.recentInvoices?.length ?? 0 });
                              if (!customerName.trim()) setCustomerName(res.customer.name);
                            }
                          }).catch(() => {});
                        }
                      }}
                      disabled={fieldsLocked}
                    />
                  </div>
                </label>
                {returningInfo && (
                  <div className="krunnex-returning-pill">
                    ✓ {returningInfo.name} • {returningInfo.count} past bill{returningInfo.count === 1 ? '' : 's'}
                  </div>
                )}
              </div>

              <div className="krunnex-extra-row">
                <label className="krunnex-icon-input" style={{ flex: '0 0 125px' }}>
                  <span className="krunnex-input-icon">🏷 ₹</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="Discount"
                    value={billDiscount}
                    onChange={(e) => setBillDiscount(e.target.value)}
                    disabled={fieldsLocked}
                  />
                </label>
                <label className="krunnex-icon-input" style={{ flex: 1 }}>
                  <span className="krunnex-input-icon">📝</span>
                  <input
                    type="text"
                    placeholder="Bill note (e.g. Alteration, Gift)"
                    value={billNote}
                    onChange={(e) => setBillNote(e.target.value)}
                    disabled={fieldsLocked}
                  />
                </label>
              </div>
            </div>

            {/* Center Column: Payment Mode + Cash Received / Ref */}
            <div className="krunnex-dock-col">
              <fieldset disabled={fieldsLocked} className="krunnex-pay-fieldset">
                <legend>Payment Mode</legend>
                <div className="register-payment-methods krunnex-payment-cards">
                  {paymentOptions.map((option) => (
                    <label key={option.id} className={`krunnex-pay-card ${method === option.id ? 'selected' : ''}`}>
                      <input type="radio" name="register-payment-method" value={option.id} checked={method === option.id} onChange={() => {
                        setMethod(option.id);
                        setConfirmed(false);
                        setError('');
                      }} />
                      <span className="krunnex-pay-icon">{option.icon}</span>
                      <span className="krunnex-pay-label">{option.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {(method === 'CASH' || method === 'SPLIT') && (
                <div className="krunnex-cash-box">
                  <div className="krunnex-pay-section-head" style={{ textTransform: 'none', letterSpacing: 0 }}>
                    <span>{method === 'CASH' ? 'Cash Received' : 'Cash Portion'}</span>
                  </div>
                  <div className="krunnex-cash-row">
                    <div className="krunnex-currency-input">
                      <span>₹</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        aria-label={method === 'CASH' ? 'Cash received' : 'Cash portion'}
                        placeholder={total > 0 ? total.toFixed(2) : '0.00'}
                        value={cash}
                        disabled={fieldsLocked}
                        onChange={(event) => {
                          setCash(event.target.value);
                          setConfirmed(false);
                        }}
                        required
                      />
                    </div>
                    <div className="krunnex-tender-chips">
                      <button
                        type="button"
                        className={cash === total.toFixed(2) && total > 0 ? 'active' : ''}
                        onClick={() => setCash(total.toFixed(2))}
                        disabled={fieldsLocked || total <= 0}
                      >
                        Exact
                      </button>
                      {[500, 2000, 5000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          className={cash === String(amt) ? 'active' : ''}
                          onClick={() => setCash(String(amt))}
                          disabled={fieldsLocked || total <= 0}
                        >
                          ₹{amt}
                        </button>
                      ))}
                    </div>
                  </div>
                  {method === 'CASH' && validCash && (
                    <div className="krunnex-change-banner">
                      <span>↻ Change to Return</span>
                      <strong>{currency.format(Math.max(0, cashAmount - total))}</strong>
                    </div>
                  )}
                  {method === 'SPLIT' && validSplit && (
                    <div className="krunnex-change-banner">
                      <span>📲 Collect via UPI</span>
                      <strong>{currency.format(upiAmount)}</strong>
                    </div>
                  )}
                </div>
              )}

              {needsConfirmation && (
                <div className="krunnex-ref-box">
                  <label className="krunnex-cash-label">
                    <span>Payment reference (optional)</span>
                    <input
                      className="krunnex-text-input"
                      placeholder={method === 'UPI' ? 'UPI Ref / UTR' : 'Card Auth Code'}
                      value={reference}
                      onChange={(event) => setReference(event.target.value)}
                      disabled={fieldsLocked}
                    />
                  </label>
                  <label className="register-payment-confirm krunnex-confirm-check">
                    <input
                      type="checkbox"
                      checked={confirmed && confirmedTotal.current === total}
                      onChange={(event) => { confirmedTotal.current = total; setConfirmed(event.target.checked); }}
                      disabled={fieldsLocked}
                      required
                    />
                    <span>Payment received on the store’s {method === 'CARD' ? 'card terminal' : 'UPI account'}</span>
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* 4. Price Summary + Purple Total Banner + Options + CTA */}
          <div className="register-payment-footer krunnex-pay-footer">
            <div className="register-inline-totals krunnex-totals-card">
              <div><span>Items Total ({cartItems.reduce((s, i) => s + i.quantity, 0)} Items)</span><span>{currency.format(subtotal)}</span></div>
              {discountVal > 0 && <div><span>Discount</span><span style={{ color: '#15803d' }}>−{currency.format(discountVal)}</span></div>}
              <div><span>CGST</span><span>{currency.format(roundMoney(tax / 2))}</span></div>
              <div><span>SGST</span><span>{currency.format(roundMoney(tax - roundMoney(tax / 2)))}</span></div>
            </div>

            <div className="krunnex-total-banner">
              <span>TOTAL PAYABLE</span>
              <strong>{currency.format(total)}</strong>
            </div>

            <div className="krunnex-post-sale-opts">
              <label>
                <input type="checkbox" checked={autoPrintReceipt} onChange={(e) => setAutoPrintReceipt(e.target.checked)} />
                <span>🖨 Print Receipt (F12)</span>
              </label>
              <label>
                <input type="checkbox" checked={autoWhatsApp} onChange={(e) => setAutoWhatsApp(e.target.checked)} />
                <span>💬 Digital Bill (WhatsApp)</span>
              </label>
            </div>

            {error && <p className="register-payment-error" role="alert">{error}</p>}
            <button type="submit" className="register-primary krunnex-complete-sale-btn" aria-label={busy ? 'Saving invoice' : retryPending ? 'Retry saving sale' : 'Complete sale'} disabled={busy || !cartItems.length}>
              {busy ? 'Saving invoice…' : retryPending ? 'Retry saving sale' : '✓ Complete Sale (F12)'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
