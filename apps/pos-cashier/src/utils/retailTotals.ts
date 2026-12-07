import type { CartItem } from '../types/pos';

export const roundMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100;

export function calculateRetailTotals(items: CartItem[]) {
  let subtotal = 0;
  let taxAmount = 0;

  for (const item of items) {
    const lineSubtotal = roundMoney(item.unitPrice * item.quantity);
    const taxRate = item.product.taxRate?.ratePercent ?? 0;
    subtotal = roundMoney(subtotal + lineSubtotal);
    taxAmount = roundMoney(taxAmount + roundMoney(lineSubtotal * taxRate / 100));
  }

  return { subtotal, taxAmount, totalAmount: roundMoney(subtotal + taxAmount) };
}
