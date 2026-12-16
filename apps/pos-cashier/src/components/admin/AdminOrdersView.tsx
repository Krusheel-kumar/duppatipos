import React, { useState } from 'react';
import type { Order } from '../../types/pos';
import { posApiClient } from '../../api/posApiClient';

interface AdminOrdersViewProps {
  orders: Order[];
  isLoading: boolean;
  onRefresh: () => void;
}

export const AdminOrdersView: React.FC<AdminOrdersViewProps> = ({
  orders,
  isLoading,
  onRefresh,
}) => {
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const handleViewItems = async (order: Order) => {
    setSelectedOrder(order);
    if ((!order.items || order.items.length === 0) && posApiClient.getToken()) {
      setLoadingDetail(true);
      try {
        const detail = await posApiClient.getRetailInvoice(order.orderNumber);
        setSelectedOrder({
          ...order,
          subtotal: detail.invoice.subtotal,
          taxAmount: detail.invoice.taxAmount,
          totalAmount: detail.invoice.totalAmount,
          items: detail.invoice.items.map((it) => ({
            id: it.id,
            productNameSnapshot: it.itemName,
            variantNameSnapshot: it.variantName,
            quantity: it.quantity,
            unitPriceSnapshot: it.unitPrice,
            lineTotalSnapshot: it.lineTotal,
          })),
        });
      } catch {
        // keep summary
      } finally {
        setLoadingDetail(false);
      }
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.25rem', color: '#0f172a' }}>Retail Sales &amp; Invoices</h2>
          <p style={{ margin: '0.25rem 0 0 0', color: '#64748b', fontSize: '0.875rem' }}>
            Completed textile retail bills and item-level snapshots.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onRefresh}>
          Refresh Sales
        </button>
      </div>

      <div className="admin-card">
        {isLoading ? (
          <div className="loading-spinner">Loading sales...</div>
        ) : orders.length === 0 ? (
          <div className="empty-state">No sales recorded yet.</div>
        ) : (
          <div className="admin-table-container">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Sale Type</th>
                  <th>Status</th>
                  <th>Total</th>
                  <th>Created At</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td><strong>{order.orderNumber}</strong></td>
                    <td>{order.orderType === 'COUNTER' || order.orderType === 'TAKEAWAY' ? 'Retail Sale' : order.orderType}</td>
                    <td>
                      <span className={`badge ${order.status === 'COMPLETED' ? 'badge-success' : order.status === 'CANCELLED' ? 'badge-danger' : 'badge-info'}`}>
                        {order.status}
                      </span>
                    </td>
                    <td><strong>₹{order.totalAmount.toFixed(2)}</strong></td>
                    <td>{new Date(order.createdAt).toLocaleString()}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void handleViewItems(order)}
                      >
                        View Items
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ORDER ITEMS MODAL */}
      {selectedOrder && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div style={{ background: 'white', padding: '1.5rem', borderRadius: '8px', width: '550px', maxWidth: '95%', maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0 }}>Invoice {selectedOrder.orderNumber}</h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSelectedOrder(null)}
              >
                Close
              </button>
            </div>

            <div style={{ marginBottom: '1rem', fontSize: '0.875rem', color: '#475569' }}>
              <div><strong>Type:</strong> Retail Sale</div>
              <div><strong>Status:</strong> {selectedOrder.status}</div>
              <div><strong>Subtotal:</strong> ₹{selectedOrder.subtotal.toFixed(2)} • <strong>GST:</strong> ₹{selectedOrder.taxAmount.toFixed(2)} • <strong>Total:</strong> ₹{selectedOrder.totalAmount.toFixed(2)}</div>
              {selectedOrder.customerNotes && (
                <div style={{ marginTop: '0.25rem' }}>
                  <strong>Customer:</strong> {selectedOrder.customerNotes}
                </div>
              )}
            </div>

            <h4 style={{ margin: '1rem 0 0.5rem 0', fontSize: '1rem' }}>Sold Items</h4>
            {loadingDetail ? (
              <div style={{ color: '#64748b' }}>Loading invoice items...</div>
            ) : (!selectedOrder.items || selectedOrder.items.length === 0) ? (
              <div style={{ color: '#94a3b8', fontStyle: 'italic' }}>No item details available.</div>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Unit Price</th>
                    <th>Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedOrder.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.productNameSnapshot}</strong>
                        {item.variantNameSnapshot && (
                          <div style={{ fontSize: '0.75rem', color: '#64748b' }}>Variant: {item.variantNameSnapshot}</div>
                        )}
                        {item.itemNotes && (
                          <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Note: {item.itemNotes}</div>
                        )}
                      </td>
                      <td>{item.quantity}</td>
                      <td>₹{item.unitPriceSnapshot.toFixed(2)}</td>
                      <td>₹{item.lineTotalSnapshot.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div style={{ marginTop: '1.5rem', borderTop: '1px solid #e2e8f0', paddingTop: '1rem', display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
              <div>
                <div>Subtotal: ₹{selectedOrder.subtotal.toFixed(2)}</div>
                <div>Discount: ₹{selectedOrder.discountAmount.toFixed(2)}</div>
                <div>Tax: ₹{selectedOrder.taxAmount.toFixed(2)}</div>
              </div>
              <div style={{ fontSize: '1.2rem', fontWeight: 700, color: '#0f172a' }}>
                Total: ₹{selectedOrder.totalAmount.toFixed(2)}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};


