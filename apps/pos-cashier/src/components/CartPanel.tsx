import type { CartItem, CalculationResponse, Order } from '../types/pos';
import { calculateRetailTotals } from '../utils/retailTotals';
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
    <section className="register-item-table" aria-label="Current bill">
      <div className="register-cart-header">
        <span className="register-cart-icon"><IconReceipt size={21} /></span>
        <div>
          <h2>Current bill</h2>
          <p>{count} {count === 1 ? 'item' : 'items'}</p>
        </div>
        {count > 0 && !locked && <button type="button" className="register-clear-bill" onClick={onClearCart}>Clear</button>}
      </div>

      <div className="register-cart-lines">
        {items.length === 0 ? (
          <div className="register-empty-cart">
            <span className="register-state-icon"><IconReceipt size={27} /></span>
            <h3>{runningOrder ? `Order #${runningOrder.orderNumber}` : 'Your cart is empty'}</h3>
            {!runningOrder && <p>Scan a barcode or select a product to start the sale.</p>}
          </div>
        ) : (
          <table>
            <thead><tr><th scope="col">Item</th><th scope="col">Unit price</th><th scope="col">Qty</th><th scope="col">Total</th><th scope="col"><span className="register-sr-only">Actions</span></th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className={lastScan?.productId === item.product.id && lastScan.variantId === item.selectedVariant?.id ? 'register-last-scan' : undefined}>
                  <td><div className="register-line-title"><strong>{item.product.name}</strong>{item.selectedVariant && <span>{item.selectedVariant.name}</span>}</div></td>
                  <td>{currency.format(item.unitPrice)}</td>
                  <td>
                    <div className="register-quantity">
                      {!locked && <button type="button" onClick={() => onUpdateQuantity(item.id, -1)} aria-label={`Decrease quantity of ${item.product.name}`} disabled={item.quantity <= 1}>−</button>}
                      <span>{item.quantity}</span>
                      {!locked && <button type="button" onClick={() => onUpdateQuantity(item.id, 1)} aria-label={`Increase quantity of ${item.product.name}`}>+</button>}
                    </div>
                  </td>
                  <td><strong>{currency.format(item.lineTotal)}</strong></td>
                  <td>{!locked && <button type="button" className="register-remove-item" onClick={() => onRemoveItem(item.id)} aria-label={`Remove ${item.product.name}`}><IconTrash size={16} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {!isRetail && <div className="register-cart-summary">
        {(count > 0 || runningOrder) && <>
        <div><span>Subtotal</span><span>{currency.format(subtotal)}</span></div>
        {calculated != null && (
          <div><span>Tax</span><span>{currency.format(calculated.taxAmount)}</span></div>
        )}
        {discount > 0 && (
          <div><span>Discount</span><span>−{currency.format(discount)}</span></div>
        )}
        </>}
        <div className="register-cart-total">
          <span>{calculated ? 'Total due' : 'Items total'}</span>
          <strong>{currency.format(calculated?.totalAmount ?? subtotal)}</strong>
        </div>
        <button type="button" className="register-primary register-checkout" disabled={!count && !runningOrder} onClick={onOpenCheckout}>Checkout</button>
      </div>}
    </section>
  );
}
