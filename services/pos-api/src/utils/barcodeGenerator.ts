import crypto from 'node:crypto';

/**
 * Generates a clean, scanner-friendly Code-128 textile barcode, e.g. DUP-26-A4F9C2
 */
export function generateUniqueBarcode(prefix = 'DUP'): string {
  const yr = String(new Date().getFullYear()).slice(-2);
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${yr}-${rand}`;
}
