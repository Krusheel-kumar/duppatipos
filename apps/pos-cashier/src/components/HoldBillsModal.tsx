import React from 'react';
import type { CartItem } from '../types/pos';

export interface HeldBillEntry {
  id: string;
  label: string;
  customerName?: string;
  customerPhone?: string;
  itemsJson: CartItem[];
  createdAt: string;
}

interface HoldBillsModalProps {
  isOpen: boolean;
  onClose: () => void;
  heldBills: HeldBillEntry[];
  onResumeBill: (bill: HeldBillEntry) => void;
  onDeleteBill: (id: string) => void;
}

export const HoldBillsModal: React.FC<HoldBillsModalProps> = ({
  isOpen,
  onClose,
  heldBills,
  onResumeBill,
  onDeleteBill,
}) => {
  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        justifyContent: 'flex-end',
        zIndex: 1000,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          height: '100%',
          background: '#ffffff',
          boxShadow: '-10px 0 30px rgba(0, 0, 0, 0.18)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            padding: '18px 20px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>
              Held / Parked Bills ({heldBills.length})
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#64748b' }}>
              Resume a parked customer cart or discard it
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', fontSize: '1.25rem', cursor: 'pointer', color: '#64748b' }}
          >
            ✕
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {heldBills.length === 0 ? (
            <div style={{ textAlign: 'center', color: '#94a3b8', padding: '40px 10px', fontSize: '0.9rem' }}>
              No held bills right now. Use <strong>Hold Bill</strong> on the cart to park a customer&apos;s items.
            </div>
          ) : (
            heldBills.map((hb) => {
              const items = Array.isArray(hb.itemsJson) ? hb.itemsJson : [];
              const estTotal = items.reduce((s, it) => s + (it.lineTotal || 0), 0);
              return (
                <div
                  key={hb.id}
                  style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '14px',
                    background: '#f8fafc',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '6px' }}>
                    <div>
                      <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.95rem' }}>{hb.label}</div>
                      {(hb.customerName || hb.customerPhone) && (
                        <div style={{ fontSize: '0.78rem', color: '#475569' }}>
                          {hb.customerName} {hb.customerPhone ? `• ${hb.customerPhone}` : ''}
                        </div>
                      )}
                    </div>
                    <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.95rem' }}>
                      ₹{estTotal.toFixed(2)}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '10px' }}>
                    {items.length} line item(s) • Parked {new Date(hb.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => onResumeBill(hb)}
                      style={{
                        flex: 1,
                        background: '#0f172a',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '8px 10px',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                      }}
                    >
                      Resume to Cart
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteBill(hb.id)}
                      style={{
                        background: '#fee2e2',
                        color: '#b91c1c',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '8px 12px',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                      }}
                    >
                      Discard
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
