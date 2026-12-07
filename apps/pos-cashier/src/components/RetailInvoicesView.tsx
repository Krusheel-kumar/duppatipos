import { useEffect, useState } from 'react';
import { posApiClient, type RetailInvoiceSummary } from '../api/posApiClient';

import { ReceiptSlipModal } from './ReceiptSlipModal';
import { createRetailReceipt, type RetailInvoiceDetail } from '../utils/retailReceipt';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const time = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export function RetailInvoicesView() {
  const [invoices, setInvoices] = useState<RetailInvoiceSummary[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [receiptError, setReceiptError] = useState('');
  const [receipt, setReceipt] = useState<RetailInvoiceDetail | null>(null);
  const [loadingReceipt, setLoadingReceipt] = useState('');

  async function openReceipt(invoiceNumber: string) {
    setReceiptError('');
    setLoadingReceipt(invoiceNumber);
    try {
      setReceipt(await posApiClient.getRetailInvoice(invoiceNumber));
    } catch (failure) {
      setReceiptError(failure instanceof Error ? failure.message : 'Unable to load the receipt.');
    } finally {
      setLoadingReceipt('');
    }
  }

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setError('');
    void posApiClient.getRetailInvoices(request.signal)
      .then((rows) => {
        if (!request.signal.aborted) setInvoices(rows);
      })
      .catch((failure: unknown) => {
        if (!request.signal.aborted) setError(failure instanceof Error ? failure.message : 'Unable to load invoices.');
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => request.abort();
  }, [refresh]);

  return (
    <section className="register-invoices" aria-labelledby="register-invoices-title">
      <header>
        <div>
          <h1 id="register-invoices-title">Recent invoices</h1>
          <p>Latest 50 sales for this store</p>
        </div>
        <button type="button" className="register-primary" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Refresh</button>
      </header>
      {loading && <p role="status">Loading invoices…</p>}
      {error && <p role="alert">{error}</p>}
      {receiptError && <p role="alert">{receiptError}</p>}
      {!loading && !error && (invoices.length === 0 ? <p>No invoices recorded yet.</p> : (
        <div className="register-invoices-table" role="region" aria-label="Invoice list" tabIndex={0}>
          <table>
            <thead>
              <tr><th scope="col">Invoice</th><th scope="col">Date</th><th scope="col">Customer</th><th scope="col">Status</th><th scope="col">Total</th><th scope="col">Receipt</th></tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <th scope="row">{invoice.invoiceNumber}</th>
                  <td>{time.format(new Date(invoice.createdAt))}</td>
                  <td>{invoice.customerName || 'Walk-in'}</td>
                  <td>{invoice.status}</td>
                  <td>{currency.format(invoice.totalAmount)}</td>
                  <td><button type="button" className="register-clear-bill" disabled={Boolean(loadingReceipt)}
                    aria-label={`Print receipt ${invoice.invoiceNumber}`} onClick={() => void openReceipt(invoice.invoiceNumber)}>
                    {loadingReceipt === invoice.invoiceNumber ? 'Loading…' : 'Print'}
                  </button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {receipt && <ReceiptSlipModal isOpen onClose={() => setReceipt(null)}
        data={createRetailReceipt(receipt)} customerPhone={receipt.invoice.customerPhone || undefined} />}
    </section>
  );
}
