import React, { useEffect, useState } from 'react';
import { posApiClient } from '../../api/posApiClient';

interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'cashier';
  isActive: boolean;
}

interface StoreSettings {
  name: string;
  address: string;
  gstin: string;
  phone: string;
  invoicePrefix: string;
  receiptFooter: string;
  lowStockThreshold: number;
}

interface GstrRow {
  hsnCode: string;
  taxRate: number;
  quantity: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  total: number;
}

export const AdminStoreStaffGstrView: React.FC = () => {
  const [subTab, setSubTab] = useState<'gstr1' | 'staff' | 'store'>('gstr1');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Staff state
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'cashier' | 'admin'>('cashier');

  // Store state
  const [store, setStore] = useState<StoreSettings>({
    name: 'DUPPATI (Krunnex Textiles)',
    address: '',
    gstin: '',
    phone: '',
    invoicePrefix: 'INV',
    receiptFooter: '',
    lowStockThreshold: 3,
  });

  // GSTR-1 state
  const [gstrFrom, setGstrFrom] = useState('');
  const [gstrTo, setGstrTo] = useState('');
  const [gstrRows, setGstrRows] = useState<GstrRow[]>([]);

  useEffect(() => {
    if (!posApiClient.getToken()) return;
    if (subTab === 'staff') {
      posApiClient.getUsers().then(setStaff).catch((e) => setErrorMsg(e.message));
    } else if (subTab === 'store') {
      posApiClient.getStore().then(setStore).catch((e) => setErrorMsg(e.message));
    } else if (subTab === 'gstr1') {
      posApiClient
        .getGstr1Report(gstrFrom || undefined, gstrTo || undefined)
        .then((res) => setGstrRows(res.hsnSummary || []))
        .catch((e) => setErrorMsg(e.message));
    }
  }, [subTab, gstrFrom, gstrTo]);

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const created = await posApiClient.createUser({
        name: newName,
        email: newEmail,
        password: newPassword,
        role: newRole,
      });
      setStaff((prev) => [...prev, created]);
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setStatusMsg(`Added staff user ${created.email}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create staff');
    }
  };

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await posApiClient.updateStore(store);
      setStore(updated);
      setStatusMsg('Store & GST settings saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update store');
    }
  };

  const handleDownloadCsv = async () => {
    setErrorMsg(null);
    try {
      const csv = await posApiClient.downloadGstr1Csv(gstrFrom || undefined, gstrTo || undefined);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'duppati-gstr1-hsn-summary.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export CSV');
    }
  };

  return (
    <div className="admin-card">
      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
        <button type="button" className={`btn ${subTab === 'gstr1' ? 'btn-primary' : 'btn-secondary'} btn-sm`} onClick={() => setSubTab('gstr1')}>
          GSTR-1 &amp; HSN Export
        </button>
        <button type="button" className={`btn ${subTab === 'staff' ? 'btn-primary' : 'btn-secondary'} btn-sm`} onClick={() => setSubTab('staff')}>
          Staff &amp; Roles
        </button>
        <button type="button" className={`btn ${subTab === 'store' ? 'btn-primary' : 'btn-secondary'} btn-sm`} onClick={() => setSubTab('store')}>
          Store &amp; GST Settings
        </button>
      </div>

      {statusMsg && <div className="admin-alert-success" style={{ marginBottom: '12px' }}>{statusMsg}</div>}
      {errorMsg && <div className="admin-alert-error" style={{ marginBottom: '12px' }}>{errorMsg}</div>}

      {subTab === 'gstr1' && (
        <div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap' }}>
            <input type="date" value={gstrFrom} onChange={(e) => setGstrFrom(e.target.value)} className="admin-input" style={{ width: 'auto' }} />
            <span>to</span>
            <input type="date" value={gstrTo} onChange={(e) => setGstrTo(e.target.value)} className="admin-input" style={{ width: 'auto' }} />
            <button type="button" className="btn btn-primary btn-sm" onClick={handleDownloadCsv}>
              Download GSTR-1 CSV
            </button>
          </div>
          <table className="admin-table">
            <thead>
              <tr>
                <th>HSN Code</th>
                <th>GST %</th>
                <th>Qty</th>
                <th>Taxable Value</th>
                <th>CGST</th>
                <th>SGST</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {gstrRows.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', color: '#64748b' }}>No paid invoices in selected range.</td></tr>
              ) : (
                gstrRows.map((r, idx) => (
                  <tr key={idx}>
                    <td>{r.hsnCode}</td>
                    <td>{r.taxRate}%</td>
                    <td>{r.quantity}</td>
                    <td>₹{r.taxableValue.toFixed(2)}</td>
                    <td>₹{r.cgst.toFixed(2)}</td>
                    <td>₹{r.sgst.toFixed(2)}</td>
                    <td><strong>₹{r.total.toFixed(2)}</strong></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'staff' && (
        <div>
          <form onSubmit={handleAddStaff} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
            <input placeholder="Full Name" value={newName} onChange={(e) => setNewName(e.target.value)} required className="admin-input" style={{ flex: 1, minWidth: '140px' }} />
            <input type="email" placeholder="Email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required className="admin-input" style={{ flex: 1, minWidth: '160px' }} />
            <input type="password" placeholder="Password (min 6)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required className="admin-input" style={{ flex: 1, minWidth: '130px' }} />
            <select value={newRole} onChange={(e) => setNewRole(e.target.value as 'cashier' | 'admin')} className="admin-input" style={{ width: '110px' }}>
              <option value="cashier">Cashier</option>
              <option value="admin">Admin</option>
            </select>
            <button type="submit" className="btn btn-primary btn-sm">+ Add Staff</button>
          </form>
          <table className="admin-table">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody>
              {staff.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td><span className="badge badge-neutral">{u.role}</span></td>
                  <td><span className={`badge ${u.isActive ? 'badge-success' : 'badge-neutral'}`}>{u.isActive ? 'Active' : 'Disabled'}</span></td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        const updated = await posApiClient.updateUser(u.id, { isActive: !u.isActive });
                        setStaff((prev) => prev.map((x) => (x.id === u.id ? { ...x, isActive: updated.isActive } : x)));
                      }}
                    >
                      {u.isActive ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'store' && (
        <form onSubmit={handleSaveStore} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div>
            <label className="admin-label">Store Name</label>
            <input className="admin-input" value={store.name} onChange={(e) => setStore({ ...store, name: e.target.value })} required />
          </div>
          <div>
            <label className="admin-label">GSTIN</label>
            <input className="admin-input" value={store.gstin} onChange={(e) => setStore({ ...store, gstin: e.target.value })} />
          </div>
          <div>
            <label className="admin-label">Phone</label>
            <input className="admin-input" value={store.phone} onChange={(e) => setStore({ ...store, phone: e.target.value })} />
          </div>
          <div>
            <label className="admin-label">Invoice Prefix &amp; Low Stock Alert</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input className="admin-input" value={store.invoicePrefix} onChange={(e) => setStore({ ...store, invoicePrefix: e.target.value })} style={{ width: '100px' }} />
              <input type="number" className="admin-input" value={store.lowStockThreshold} onChange={(e) => setStore({ ...store, lowStockThreshold: Number(e.target.value) })} />
            </div>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label className="admin-label">Address</label>
            <input className="admin-input" value={store.address} onChange={(e) => setStore({ ...store, address: e.target.value })} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label className="admin-label">Receipt Footer</label>
            <input className="admin-input" value={store.receiptFooter} onChange={(e) => setStore({ ...store, receiptFooter: e.target.value })} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <button type="submit" className="btn btn-primary">Save Store Settings</button>
          </div>
        </form>
      )}
    </div>
  );
};
