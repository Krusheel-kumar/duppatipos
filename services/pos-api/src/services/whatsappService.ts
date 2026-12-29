import crypto from 'node:crypto';
import { env } from '../config/env.js';

export function createSignedBillToken(invoiceNumber: string): string {
  const encodedInv = Buffer.from(invoiceNumber, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', env.JWT_SECRET)
    .update(invoiceNumber)
    .digest('base64url')
    .slice(0, 16);
  return `${encodedInv}.${sig}`;
}

export function verifySignedBillToken(tokenOrInvoice: string): string | null {
  const trimmed = String(tokenOrInvoice || '').trim();
  if (!trimmed.includes('.')) return null;
  const [encodedInv, providedSig] = trimmed.split('.');
  if (!encodedInv || !providedSig) return null;
  try {
    const invoiceNumber = Buffer.from(encodedInv, 'base64url').toString('utf8');
    const expectedSig = crypto
      .createHmac('sha256', env.JWT_SECRET)
      .update(invoiceNumber)
      .digest('base64url')
      .slice(0, 16);
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    return invoiceNumber;
  } catch {
    return null;
  }
}

export interface CustomerBillWhatsAppInput {
  customerName?: string | null;
  customerPhone?: string | null;
  storeName: string;
  invoiceNumber: string;
  createdAt: Date | string;
  totalAmount: number;
}

export interface OwnerSaleAlertWhatsAppInput {
  ownerPhone?: string | null;
  invoiceNumber: string;
  createdAt: Date | string;
  customerName?: string | null;
  customerPhone?: string | null;
  totalAmount: number;
  paymentMode?: string | null;
  items: Array<{
    itemName: string;
    quantity: number;
    lineTotal: number;
    barcodeSnapshot?: string | null;
  }>;
}

export interface WhatsAppSendResult {
  sent: boolean;
  skipped?: boolean;
  status?: number;
  reason?: string;
}

export function normalizeIndianPhone(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return null;
}

function cleanParam(value: string, maxLen = 900): string {
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim() || '-';
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 3)}...` : cleaned;
}

function formatIstDateTime(input: Date | string): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return String(input);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

async function sendMsg91TemplateMessage(
  toPhone: string,
  templateName: string,
  components: Record<string, { type: 'text'; value: string }>
): Promise<WhatsAppSendResult> {
  const authKey = env.AUTH_KEY_MSG91 || env.MSG91_AUTH_KEY;
  if (!authKey) {
    return { sent: false, skipped: true, reason: 'AUTH_KEY_MSG91 is not configured' };
  }

  const templatePayload: Record<string, unknown> = {
    name: templateName,
    language: { code: 'en', policy: 'deterministic' },
    to_and_components: [
      {
        to: [toPhone],
        components,
      },
    ],
  };

  if (env.MSG91_WA_NAMESPACE) {
    templatePayload.namespace = env.MSG91_WA_NAMESPACE;
  }

  const requestBody: Record<string, unknown> = {
    content_type: 'template',
    payload: {
      messaging_product: 'whatsapp',
      type: 'template',
      template: templatePayload,
    },
  };

  if (env.MSG91_WHATSAPP_NUMBER) {
    requestBody.integrated_number = env.MSG91_WHATSAPP_NUMBER.replace(/\D/g, '');
  }

  try {
    const res = await fetch('https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/', {
      method: 'POST',
      headers: {
        authkey: authKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(10000),
    });

    const respText = await res.text().catch(() => '');
    if (!res.ok) {
      console.warn(`[MSG91 WhatsApp:${templateName}] Failed:`, res.status, respText);
      return { sent: false, status: res.status, reason: respText || `HTTP ${res.status}` };
    }

    return { sent: true, status: res.status };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Network error';
    console.warn(`[MSG91 WhatsApp:${templateName}] Error:`, reason);
    return { sent: false, reason };
  }
}

export async function sendCustomerDigitalBillWhatsApp(
  input: CustomerBillWhatsAppInput
): Promise<WhatsAppSendResult> {
  const phone = normalizeIndianPhone(input.customerPhone);
  if (!phone) {
    return { sent: false, skipped: true, reason: 'Customer phone number is missing or invalid' };
  }

  const publicBase = env.PUBLIC_POS_URL.replace(/\/+$/, '');
  const signedToken = createSignedBillToken(input.invoiceNumber);
  const billUrl = `${publicBase}/?b=${signedToken}`;

  return sendMsg91TemplateMessage(phone, env.MSG91_WA_CUSTOMER_TEMPLATE || 'customer_bill', {
    body_1: { type: 'text', value: cleanParam(input.customerName || 'Valued Customer') },
    body_2: { type: 'text', value: cleanParam(input.storeName || 'Duppati') },
    body_3: { type: 'text', value: cleanParam(input.invoiceNumber) },
    body_4: { type: 'text', value: cleanParam(formatIstDateTime(input.createdAt)) },
    body_5: { type: 'text', value: Number(input.totalAmount || 0).toFixed(2) },
    body_6: { type: 'text', value: billUrl },
  });
}

export async function sendOwnerSaleAlertWhatsApp(
  input: OwnerSaleAlertWhatsAppInput
): Promise<WhatsAppSendResult> {
  const ownerPhone = normalizeIndianPhone(input.ownerPhone || env.OWNER_ALERT_WHATSAPP);
  if (!ownerPhone) {
    return { sent: false, skipped: true, reason: 'OWNER_ALERT_WHATSAPP is not configured' };
  }

  const invoiceDetails = `${input.invoiceNumber} (${formatIstDateTime(input.createdAt)})`;
  const customerDetails = input.customerPhone
    ? `${input.customerName || 'Customer'} (${input.customerPhone})`
    : input.customerName || 'Walk-in Guest';
  const itemsSummary = input.items
    .map((it) => {
      const code = it.barcodeSnapshot ? ` [${it.barcodeSnapshot}]` : '';
      return `${it.quantity}x ${it.itemName}${code} ₹${Number(it.lineTotal || 0).toFixed(2)}`;
    })
    .join(' | ');
  const paymentSummary = `₹${Number(input.totalAmount || 0).toFixed(2)} Paid via ${input.paymentMode || 'PAID'}`;

  return sendMsg91TemplateMessage(ownerPhone, env.MSG91_WA_OWNER_TEMPLATE || 'owner_alert_whatsup', {
    body_1: { type: 'text', value: cleanParam(invoiceDetails) },
    body_2: { type: 'text', value: cleanParam(customerDetails) },
    body_3: { type: 'text', value: cleanParam(itemsSummary) },
    body_4: { type: 'text', value: cleanParam(paymentSummary) },
  });
}
