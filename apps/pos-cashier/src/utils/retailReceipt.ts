import type { posApiClient } from '../api/posApiClient';
import type { CustomerBillPrintData } from './printReceipt';

export type RetailInvoiceDetail = Awaited<ReturnType<typeof posApiClient.createInvoice>>;

export function createRetailReceipt({ store, invoice }: RetailInvoiceDetail): CustomerBillPrintData {
  return {
    orderNumber: invoice.invoiceNumber,
    invoiceNumber: invoice.invoiceNumber,
    orderType: 'COUNTER',
    createdAt: invoice.createdAt,
    customerName: invoice.customerName,
    customerPhone: invoice.customerPhone,
    items: invoice.items.map((item) => ({
      ...item,
      name: item.itemName,
      hsnCode: item.hsnCode,
      taxRate: item.taxRate,
    })),
    subtotal: invoice.subtotal,
    taxAmount: invoice.taxAmount,
    discountAmount: invoice.discountAmount,
    totalAmount: invoice.totalAmount,
    payments: invoice.payments.map((payment) => ({ ...payment, status: 'SUCCESSFUL', transactionRef: payment.referenceNo })),
    amountPaid: invoice.payments.reduce((sum, payment) => sum + payment.amount, 0),
    balanceDue: 0,
    outletName: store.name,
    outletAddress: store.address,
    outletPhone: store.phone,
    outletGstin: store.gstin,
    receiptTitle: store.receiptTitle,
    receiptFooter: store.receiptFooter,
    receiptLogoUrl: store.receiptLogoUrl,
  };
}
