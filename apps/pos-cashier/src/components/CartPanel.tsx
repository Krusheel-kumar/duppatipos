import type { CartItem, CalculationResponse, Order } from '../types/pos';
import { calculateRetailTotals, roundMoney } from '../utils/retailTotals';
import { IconReceipt, IconTrash } from './icons';

interface CartPanelProps {
  items: CartItem[];
  runningOrder?: Order | null;
  onUpdateQuantity: (id: string, delta: number) => void;
  onRemoveItem: (id: string) => void;
  onClearCart: () => void;
  isRetail: boolean;
  locked?: boolean;
  lastScan?: { productId: string; variantId?: string } | null;
  backendCalculation: CalculationResponse | null;
  onOpenCheckout: () => void;
}

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function CartPanel({
  items, runningOrder, onUpdateQuantity, onRemoveItem, onClearCart, isRetail, locked, lastScan, backendCalculation, onOpenCheckout,
}: CartPanelProps) {
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const calculated = isRetail ? calculateRetailTotals(items) : backendCalculation;
  const subtotal = calculated?.subtotal ?? items.reduce((sum, item) => sum + item.lineTotal, 0);
  const discount = isRetail ? 0 : backendCalculation?.discountAmount ?? 0;

  return (
    <section className="register-item-table krunnex-billing-table-card" aria-label="Current bill">
      <div className="register-cart-lines">
        {items.length === 0 ? (
          <div className="register-empty-cart">
            <span className="register-state-icon"><IconReceipt size={27} /></span>
            <h3>{runningOrder ? `Order #${runningOrder.orderNumber}` : 'Your cart is empty'}</h3>
            {!runningOrder && <p>Scan a barcode, pick a category pill, or search to add items.</p>}
          </div>
        ) : (
          <table className="krunnex-line-table">
            <thead>
              <tr>
                <th scope="col" style={{ width: '36px' }}>#</th>
                <th scope="col">Item Name</th>
                <th scope="col">Qty</th>
                <th scope="col">Price (₹)</th>
                <th scope="col">Discount</th>
                <th scope="col">CGST (₹)</th>
                <th scope="col">SGST (₹)</th>
                <th scope="col">Total (₹)</th>
                <th scope="col" style={{ width: '40px' }}><span className="register-sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => {
                const mrp = item.mrp || item.selectedVariant?.mrp || item.product.mrp || item.unitPrice;
                const discPct = mrp > item.unitPrice ? Math.round(((mrp - item.unitPrice) / mrp) * 100) : 0;
                const skuText = item.scannedBarcode || item.selectedVariant?.sku || item.product.sku || '';
                const taxPct = item.product.taxRate?.ratePercent ?? 0;
                const lineTax = roundMoney(item.lineTotal * (taxPct / 100));
                const cgst = roundMoney(lineTax / 2);
                const sgst = roundMoney(lineTax - cgst);
                const rowGrandTotal = roundMoney(item.lineTotal + lineTax);
                return (
                  <tr
                    key={item.id}
                    className={lastScan?.productId === item.product.id && lastScan.variantId === item.selectedVariant?.id ? 'register-last-scan' : undefined}
                  >
                    <td className="krunnex-row-num">{idx + 1}</td>
                    <td>
                      <div className="krunnex-item-cell">
                        {item.product.imageUrl ? (
                          <img src={item.product.imageUrl} alt="" className="krunnex-item-thumb" />
                        ) : (
                          <div className="krunnex-item-thumb-placeholder">🧵</div>
                        )}
                        <div className="register-line-title">
                          <strong>{item.product.name}</strong>
                          <span>
                            {skuText ? `SKU: ${skuText}` : ''}
                            {item.selectedVariant ? `${skuText ? '  |  ' : ''}${item.selectedVariant.name}` : ''}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="register-quantity">
                        {!locked && (
                          <button type="button" onClick={() => onUpdateQuantity(item.id, -1)} aria-label={`Decrease quantity of ${item.product.name}`} disabled={item.quantity <= 1}>−</button>
                        )}
                        <span>{item.quantity}</span>
                        {!locked && (
                          <button type="button" onClick={() => onUpdateQuantity(item.id, 1)} aria-label={`Increase quantity of ${item.product.name}`}>+</button>
                        )}
                      </div>
                    </td>
                    <td className="krunnex-price-cell">{item.unitPrice.toFixed(2)}</td>
                    <td>
                      {discPct > 0 ? (
                        <span className="krunnex-discount-pill">{discPct}%</span>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>—</span>
                      )}
                    </td>
                    <td className="krunnex-tax-cell">
                      {cgst.toFixed(2)}{taxPct > 0 ? <small> ({taxPct / 2}%)</small> : null}
                    </td>
                    <td className="krunnex-tax-cell">
                      {sgst.toFixed(2)}{taxPct > 0 ? <small> ({taxPct / 2}%)</small> : null}
                    </td>
                    <td><strong>{rowGrandTotal.toFixed(2)}</strong></td>
                    <td>
                      {!locked && (
                        <button type="button" className="register-remove-item" onClick={() => onRemoveItem(item.id)} aria-label={`Remove ${item.product.name}`}>
                          <IconTrash size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {!isRetail && (
        <div className="register-cart-summary">
          {(count > 0 || runningOrder) && (
            <>
              <div><span>Subtotal</span><span>{currency.format(subtotal)}</span></div>
              {calculated != null && <div><span>Tax</span><span>{currency.format(calculated.taxAmount)}</span></div>}
              {discount > 0 && <div><span>Discount</span><span>−{currency.format(discount)}</span></div>}
            </>
          )}
          <div className="register-cart-total">
            <span>{calculated ? 'Total due' : 'Items total'}</span>
            <strong>{currency.format(calculated?.totalAmount ?? subtotal)}</strong>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {count > 0 && !locked && <button type="button" className="register-clear-bill" onClick={onClearCart}>Clear</button>}
            <button type="button" className="register-primary register-checkout" disabled={!count && !runningOrder} onClick={onOpenCheckout}>Checkout</button>
          </div>
        </div>
      )}
    </section>
  );
}
