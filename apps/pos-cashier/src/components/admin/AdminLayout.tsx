import React, { useState, useEffect, useCallback } from 'react';
import type {
  Outlet,
  ProductCategory,
  Product,
  AddOn,
  Order,
  Bill,
  CategoryRequest,
  ProductRequest,
  AddOnRequest,
} from '../../types/pos';
import { posApiClient } from '../../api/posApiClient';
import { MOCK_CATEGORIES, MOCK_PRODUCTS } from '../../data/mockCatalog';
import { AdminDashboard } from './AdminDashboard';
import { AdminMenuManagement } from './AdminMenuManagement';
import { AdminOrdersView } from './AdminOrdersView';
import { AdminBillingView } from './AdminBillingView';
import { AdminStoreStaffGstrView } from './AdminStoreStaffGstrView';
import { LoginModal } from '../LoginModal';
import './Admin.css';

type AdminTab = 'dashboard' | 'menu' | 'orders' | 'billing' | 'settings';

interface AdminLayoutProps {
  onBackToPos?: () => void;
  initialTab?: AdminTab;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({ onBackToPos, initialTab = 'menu' }) => {
  const [activeTab, setActiveTab] = useState<AdminTab>(initialTab);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [selectedOutletId, setSelectedOutletId] = useState<string>(() => {
    return posApiClient.getConfig().outletId || '';
  });

  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [addOns, setAddOns] = useState<AddOn[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<{ name: string; email: string; role: string } | null>(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem('krunnex_pos_user') : null;
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  // Load store profile (replaces legacy restaurant /outlets call)
  useEffect(() => {
    let isMounted = true;
    const loadStore = async () => {
      if (!posApiClient.getToken()) return;
      try {
        const store = await posApiClient.getStore();
        if (isMounted && store?.id) {
          setOutlets([{ id: store.id, name: store.name }]);
          setSelectedOutletId(store.id);
        }
      } catch {
        // ignore if unauthenticated
      }
    };
    loadStore();
    return () => {
      isMounted = false;
    };
  }, []);

  // Fetch all admin data for current store with offline fallback
  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cats, prods, retailInvoices] = await Promise.all([
        posApiClient.getCategories().catch(() => {
          const stored = localStorage.getItem('krunnex_admin_categories');
          return stored ? JSON.parse(stored) : MOCK_CATEGORIES;
        }),
        posApiClient.getProducts().catch(() => {
          const stored = localStorage.getItem('krunnex_admin_products');
          return stored ? JSON.parse(stored) : MOCK_PRODUCTS;
        }),
        posApiClient.getToken() ? posApiClient.getRetailInvoices().catch(() => []) : Promise.resolve([]),
      ]);
      setCategories(cats);
      setProducts(prods);
      setAddOns([]);

      const mappedOrders: Order[] = retailInvoices.map((inv) => ({
        id: inv.id,
        orderNumber: inv.invoiceNumber,
        orderType: 'TAKEAWAY',
        status: inv.status === 'VOID' ? 'CANCELLED' : 'COMPLETED',
        subtotal: Number(inv.totalAmount || 0),
        discountAmount: 0,
        taxableAmount: Number(inv.totalAmount || 0),
        taxAmount: 0,
        totalAmount: Number(inv.totalAmount || 0),
        customerNotes: inv.customerName ? `Customer: ${inv.customerName}` : undefined,
        createdAt: inv.createdAt,
      }));
      const mappedBills: Bill[] = retailInvoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        status: inv.status === 'VOID' ? 'CANCELLED' : 'PAID',
        subtotal: Number(inv.totalAmount || 0),
        discountAmount: 0,
        taxableAmount: Number(inv.totalAmount || 0),
        taxAmount: 0,
        totalAmount: Number(inv.totalAmount || 0),
        paidAmount: inv.status === 'VOID' ? 0 : Number(inv.totalAmount || 0),
        order: { id: inv.id, orderNumber: inv.invoiceNumber },
        createdAt: inv.createdAt,
      }));
      setOrders(mappedOrders);
      setBills(mappedBills);
    } catch {
      // Graceful offline fallback
      const storedProds = localStorage.getItem('krunnex_admin_products');
      const storedCats = localStorage.getItem('krunnex_admin_categories');
      setProducts(storedProds ? JSON.parse(storedProds) : MOCK_PRODUCTS);
      setCategories(storedCats ? JSON.parse(storedCats) : MOCK_CATEGORIES);
    } finally {
      setLoading(false);
    }
  }, [selectedOutletId]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  // Handlers for menu management
  const handleCreateCategory = async (req: CategoryRequest): Promise<ProductCategory> => {
    if (posApiClient.getToken()) {
      const created = await posApiClient.createCategory(req);
      await loadAdminData();
      return created;
    }

    // Offline demo fallback (only when not signed in to API)
    const created: ProductCategory = {
      id: `cat-local-${Date.now()}`,
      parentId: req.parentId ?? null,
      name: req.name,
      description: req.description,
      isActive: true,
      subcategories: [],
    };
    const updated = req.parentId
      ? categories.map((c) =>
          c.id === req.parentId
            ? { ...c, subcategories: [...(c.subcategories || []), created] }
            : c
        )
      : [...categories, created];
    setCategories(updated);
    localStorage.setItem('krunnex_admin_categories', JSON.stringify(updated));
    return created;
  };

  const handleUpdateCategory = async (id: string, req: Partial<CategoryRequest>) => {
    if (!posApiClient.getToken()) {
      throw new Error('Sign in as Admin (admin@krunnex.com) to edit categories.');
    }
    await posApiClient.updateCategory(id, req);
    await loadAdminData();
  };

  const handleDeactivateCategory = async (id: string) => {
    if (posApiClient.getToken()) {
      await posApiClient.deactivateCategory(id);
      await loadAdminData();
      return;
    }
    const updated = categories
      .filter((c) => c.id !== id)
      .map((c) => ({
        ...c,
        subcategories: (c.subcategories || []).filter((s) => s.id !== id),
      }));
    setCategories(updated);
    localStorage.setItem('krunnex_admin_categories', JSON.stringify(updated));
  };

  const handleCreateProduct = async (req: ProductRequest) => {
    if (posApiClient.getToken()) {
      await posApiClient.createProduct(req);
      await loadAdminData();
      return;
    }

    // Offline demo fallback (only when not signed in to API)
    const cat = categories.find((c) => c.id === req.categoryId);
    const newProd: Product = {
      id: `prod-local-${Date.now()}`,
      name: req.name,
      description: req.description,
      sku: req.sku,
      barcode: req.barcode || req.sku,
      fabric: req.fabric,
      hsnCode: req.hsnCode,
      mrp: req.mrp,
      basePrice: req.basePrice,
      isActive: true,
      category: cat,
      variants: req.variants?.map((v, i) => ({
        id: `var-local-${Date.now()}-${i}`,
        name: v.name,
        sizeLabel: v.sizeLabel,
        sku: v.sku || req.sku,
        barcode: v.barcode || v.sku || req.sku,
        mrp: v.mrp || req.mrp,
        color: v.color,
        threadCount: v.threadCount,
        price: v.price,
        currentStock: v.currentStock ?? 1,
        isActive: true,
      })) || [],
      addOns: [],
    };
    const updated = [newProd, ...products];
    setProducts(updated);
    localStorage.setItem('krunnex_admin_products', JSON.stringify(updated));
  };

  const handleUpdateProduct = async (id: string, req: Partial<ProductRequest>) => {
    if (!posApiClient.getToken()) {
      throw new Error('Sign in as Admin (admin@krunnex.com) to edit products.');
    }
    await posApiClient.updateProduct(id, req);
    await loadAdminData();
  };

  const handleDeactivateProduct = async (id: string) => {
    if (posApiClient.getToken()) {
      await posApiClient.deactivateProduct(id);
      await loadAdminData();
      return;
    }
    const updated = products.filter((p) => p.id !== id);
    setProducts(updated);
    localStorage.setItem('krunnex_admin_products', JSON.stringify(updated));
  };

  const handleCreateAddOn = async (req: AddOnRequest) => {
    try {
      await posApiClient.createAddOn(req);
    } catch {
      const newAddOn: AddOn = {
        id: `addon-local-${Date.now()}`,
        name: req.name,
        price: req.price,
        isActive: true,
      };
      const updated = [...addOns, newAddOn];
      setAddOns(updated);
    }
    await loadAdminData();
  };

  const handleOutletChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newId = e.target.value;
    setSelectedOutletId(newId);
    posApiClient.updateConfig({ outletId: newId });
  };

  return (
    <div className="admin-container">
      {/* SIDEBAR NAVIGATION */}
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <div className="admin-brand-logo">K</div>
          <h2>Krunnex POS</h2>
          <span className="admin-brand-tag">Owner</span>
        </div>

        <nav className="admin-nav">
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => setActiveTab('dashboard')}
          >
            <span>📊</span> Dashboard
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'menu' ? 'active' : ''}`}
            onClick={() => setActiveTab('menu')}
          >
            <span>🏷️</span> Catalog &amp; Inventory
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'orders' ? 'active' : ''}`}
            onClick={() => setActiveTab('orders')}
          >
            <span>🧾</span> Orders
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'billing' ? 'active' : ''}`}
            onClick={() => setActiveTab('billing')}
          >
            <span>💳</span> Billing &amp; Invoices
          </button>
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <span>⚙️</span> Staff, GST &amp; GSTR-1
          </button>
        </nav>

        <div className="admin-sidebar-footer">
          {onBackToPos ? (
            <button
              type="button"
              onClick={onBackToPos}
              className="admin-link-btn"
              style={{
                width: '100%',
                background: '#047857',
                color: '#ffffff',
                border: 'none',
                padding: '9px 12px',
                borderRadius: '8px',
                fontWeight: 700,
                fontSize: '0.82rem',
                cursor: 'pointer',
                textAlign: 'center',
                display: 'block',
              }}
            >
              ← Back to Cashier POS
            </button>
          ) : (
            <a href="/" className="admin-link-btn">
              ← Cashier POS
            </a>
          )}
        </div>
      </aside>

      {/* MAIN VIEW */}
      <main className="admin-main">
        <header className="admin-header">
          <div className="admin-title-area">
            <h1>
              {activeTab === 'dashboard' && 'Store Dashboard'}
              {activeTab === 'menu' && 'Catalog & Inventory Management'}
              {activeTab === 'orders' && 'Order Management'}
              {activeTab === 'billing' && 'Billing & Payment Records'}
              {activeTab === 'settings' && 'Staff, Store GST & GSTR-1 Export'}
            </h1>
          </div>

          <div className="admin-outlet-selector">
            <span style={{ fontSize: '0.85rem', color: '#64748b' }}>Outlet:</span>
            {outlets.length > 0 ? (
              <select
                className="admin-outlet-select"
                value={selectedOutletId}
                onChange={handleOutletChange}
              >
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            ) : (
              <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Default Outlet</span>
            )}
          </div>
        </header>

        <div className="admin-content">
          {(!currentUser || currentUser.role !== 'admin') && (
            <div
              style={{
                background: '#fffbeb',
                border: '1px solid #fcd34d',
                borderRadius: '10px',
                padding: '12px 16px',
                marginBottom: '16px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <div style={{ fontSize: '0.85rem', color: '#92400e', fontWeight: 600 }}>
                {currentUser
                  ? `Signed in as ${currentUser.email} (${currentUser.role}). Admin login is required to add, edit, or delete categories & products.`
                  : 'You are not signed in as Store Admin. Sign in to save categories & products to Neon DB.'}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setIsAdminLoginOpen(true)}
                style={{ background: '#047857', border: 'none', whiteSpace: 'nowrap' }}
              >
                🛡️ Sign In as Admin
              </button>
            </div>
          )}
          {error && <div className="error-banner">{error}</div>}

          {activeTab === 'dashboard' && (
            <AdminDashboard
              orders={orders}
              bills={bills}
              isLoading={loading}
              onRefresh={loadAdminData}
            />
          )}

          {activeTab === 'menu' && (
            <AdminMenuManagement
              categories={categories}
              products={products}
              addOns={addOns}
              isLoading={loading}
              onRefresh={loadAdminData}
              onCreateCategory={handleCreateCategory}
              onUpdateCategory={handleUpdateCategory}
              onDeactivateCategory={handleDeactivateCategory}
              onCreateProduct={handleCreateProduct}
              onUpdateProduct={handleUpdateProduct}
              onDeactivateProduct={handleDeactivateProduct}
              onCreateAddOn={handleCreateAddOn}
              onBackToPos={onBackToPos}
            />
          )}

          {activeTab === 'orders' && (
            <AdminOrdersView
              orders={orders}
              isLoading={loading}
              onRefresh={loadAdminData}
            />
          )}

          {activeTab === 'billing' && (
            <AdminBillingView
              bills={bills}
              isLoading={loading}
              onRefresh={loadAdminData}
            />
          )}

          {activeTab === 'settings' && <AdminStoreStaffGstrView />}
        </div>
      </main>

      <LoginModal
        isOpen={isAdminLoginOpen}
        onClose={() => setIsAdminLoginOpen(false)}
        defaultRole="admin"
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          loadAdminData();
        }}
      />
    </div>
  );
};
