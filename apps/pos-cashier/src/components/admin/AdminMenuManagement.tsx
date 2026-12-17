import React, { useState } from 'react';
import type { ProductCategory, Product, AddOn, CategoryRequest, ProductRequest, AddOnRequest } from '../../types/pos';
import { BarcodeLabelModal } from '../BarcodeLabelModal';
import { StockListView } from '../StockListView';
import { posApiClient } from '../../api/posApiClient';

interface AdminMenuManagementProps {
  categories: ProductCategory[];
  products: Product[];
  addOns: AddOn[];
  isLoading: boolean;
  onRefresh: () => void;
  onCreateCategory: (req: CategoryRequest) => Promise<ProductCategory | void>;
  onUpdateCategory?: (id: string, req: Partial<CategoryRequest>) => Promise<void>;
  onDeactivateCategory: (id: string) => Promise<void>;
  onCreateProduct: (req: ProductRequest) => Promise<void>;
  onUpdateProduct?: (id: string, req: Partial<ProductRequest>) => Promise<void>;
  onDeactivateProduct: (id: string) => Promise<void>;
  onCreateAddOn: (req: AddOnRequest) => Promise<void>;
  onBackToPos?: () => void;
}

export const AdminMenuManagement: React.FC<AdminMenuManagementProps> = ({
  categories,
  products,
  addOns,
  isLoading,
  onRefresh,
  onCreateCategory,
  onUpdateCategory,
  onDeactivateCategory,
  onCreateProduct,
  onUpdateProduct,
  onDeactivateProduct,
  onCreateAddOn,
  onBackToPos,
}) => {
  const [activeTab, setActiveTab] = useState<'products' | 'stock' | 'categories' | 'addons'>('products');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [lastCreatedProduct, setLastCreatedProduct] = useState<Product | null>(null);

  // Barcode Label Modal State
  const [selectedProductForBarcode, setSelectedProductForBarcode] = useState<Product | null>(null);
  const [isBatchBarcodeModalOpen, setIsBatchBarcodeModalOpen] = useState(false);
  const [barcodeLedgerProduct, setBarcodeLedgerProduct] = useState<Product | null>(null);

  // New Category State
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [categoryDesc, setCategoryDesc] = useState('');

  // New Product State (Textile Specialized)
  const [showProductModal, setShowProductModal] = useState(false);
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodFabric, setProdFabric] = useState('100% Egyptian Cotton (400TC)');
  const [prodHsn, setProdHsn] = useState('6302');
  const [prodBarcode, setProdBarcode] = useState('');
  const [prodMrp, setProdMrp] = useState('3499');
  const [prodPrice, setProdPrice] = useState('2699');
  const [prodTaxRate, setProdTaxRate] = useState('5');
  const [prodStock, setProdStock] = useState('5');
  const [prodCategoryId, setProdCategoryId] = useState('');
  const [prodSubcategoryId, setProdSubcategoryId] = useState('');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Inline Category / Sub-Category Creation inside Add Product Modal
  const [showInlineNewCat, setShowInlineNewCat] = useState(false);
  const [inlineCatName, setInlineCatName] = useState('');
  const [showInlineNewSub, setShowInlineNewSub] = useState(false);
  const [inlineSubName, setInlineSubName] = useState('');

  // Variant States
  const [prodVariantName, setProdVariantName] = useState('King Size (108"x108")');
  const [prodVariantColor, setProdVariantColor] = useState('Sage Olive');
  const [prodVariantPrice, setProdVariantPrice] = useState('2699');

  // Bulk Series Add States (e.g. DQ1..DQ18)
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkPrefix, setBulkPrefix] = useState('DQ');
  const [bulkStart, setBulkStart] = useState('1');
  const [bulkEnd, setBulkEnd] = useState('18');
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);

  // New Add-On State
  const [showAddOnModal, setShowAddOnModal] = useState(false);
  const [addOnName, setAddOnName] = useState('');
  const [addOnPrice, setAddOnPrice] = useState('0');

  // Auto-generate barcode helper
  const handleAutoGenerateBarcode = () => {
    const prefix = prodCategoryId.includes('kurti') ? 'KRN-KT' : prodCategoryId.includes('bedcover') ? 'KRN-BC' : 'KRN-BS';
    const randNum = Math.floor(100 + Math.random() * 900);
    setProdBarcode(`${prefix}-${randNum}`);
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await onCreateCategory({
        name: categoryName,
        description: categoryDesc,
        displayOrder: categories.length + 1,
        isActive: true,
      });
      setCategoryName('');
      setCategoryDesc('');
      setShowCategoryModal(false);
      setSuccessMsg('Category created successfully');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create category');
    }
  };

  const openAddProductModal = () => {
    setEditingProduct(null);
    setProdName('');
    setProdDesc('');
    setProdFabric('100% Egyptian Cotton (400TC)');
    setProdHsn('6302');
    setProdBarcode('');
    setProdMrp('3499');
    setProdPrice('2699');
    setProdTaxRate('5');
    setProdStock('5');
    setProdCategoryId(categories[0]?.id || '');
    setProdSubcategoryId('');
    setShowInlineNewCat(false);
    setShowInlineNewSub(false);
    setShowProductModal(true);
  };

  const openEditProductModal = (p: Product) => {
    setEditingProduct(p);
    setProdName(p.name);
    setProdDesc(p.description || '');
    setProdFabric(p.fabric || '');
    setProdHsn(p.hsnCode || '6302');
    setProdBarcode(p.barcode || p.sku || '');
    setProdMrp(String(p.mrp ?? p.basePrice));
    setProdPrice(String(p.basePrice));
    setProdTaxRate(String(p.taxRate?.ratePercent ?? 5));
    setProdStock(String(p.variants?.[0]?.currentStock ?? 1));
    setProdCategoryId(p.category?.id || categories[0]?.id || '');
    setProdSubcategoryId(p.subcategory?.id || '');
    setShowInlineNewCat(false);
    setShowInlineNewSub(false);
    setShowProductModal(true);
  };

  const handleInlineCreateCategory = async (isSub: boolean) => {
    const name = (isSub ? inlineSubName : inlineCatName).trim();
    if (!name) return;
    setErrorMsg(null);
    try {
      const parentId = isSub ? (prodCategoryId || categories[0]?.id || null) : null;
      const created = await onCreateCategory({ name, parentId, isActive: true });
      if (created && created.id) {
        if (isSub) {
          setProdSubcategoryId(created.id);
          setInlineSubName('');
          setShowInlineNewSub(false);
        } else {
          setProdCategoryId(created.id);
          setProdSubcategoryId('');
          setInlineCatName('');
          setShowInlineNewCat(false);
        }
      }
      setSuccessMsg(`Created ${isSub ? 'sub-category' : 'category'} "${name}"`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create category');
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const activeCatId = prodCategoryId || categories[0]?.id;
    if (!activeCatId) {
      setErrorMsg('Please select or create a category first');
      return;
    }
    try {
      if (editingProduct && onUpdateProduct) {
        await onUpdateProduct(editingProduct.id, {
          categoryId: activeCatId,
          subcategoryId: prodSubcategoryId || null,
          name: prodName,
          description: prodDesc,
          fabric: prodFabric,
          hsnCode: prodHsn,
          mrp: parseFloat(prodMrp) || 0,
          basePrice: parseFloat(prodPrice) || 0,
          taxRate: parseFloat(prodTaxRate) || 5,
        });
        setShowProductModal(false);
        setEditingProduct(null);
        setSuccessMsg(`✓ Updated "${prodName}" successfully!`);
        return;
      }

      const openingStock = Math.max(1, parseInt(prodStock, 10) || 1);

      if (bulkMode) {
        const startNum = Math.max(1, parseInt(bulkStart, 10) || 1);
        const endNum = Math.max(startNum, Math.min(startNum + 99, parseInt(bulkEnd, 10) || startNum));
        const total = endNum - startNum + 1;
        const prefixClean = bulkPrefix.trim() || 'ITEM';
        let createdCount = 0;

        const usedCodes = new Set(
          products.flatMap((p) => [
            p.barcode,
            p.sku,
            ...(p.variants || []).flatMap((v) => [v.barcode, v.sku, ...(v.barcodeUnits || []).map((u) => u.barcode)]),
          ]).filter((c): c is string => Boolean(c)).map((c) => c.toUpperCase())
        );
        const nextKrnCode = () => {
          for (let i = 0; i < 1500; i++) {
            const code = `KRN-BS-${Math.floor(100 + Math.random() * 900)}`;
            if (!usedCodes.has(code)) {
              usedCodes.add(code);
              return code;
            }
          }
          return `KRN-BS-${Date.now().toString().slice(-4)}`;
        };

        for (let n = startNum; n <= endNum; n++) {
          const code = `${prefixClean}${n}`;
          const itemName = `${prodName.trim()} ${code}`;
          const itemBarcode = nextKrnCode();
          setBulkProgress(`Creating ${createdCount + 1} / ${total}: ${itemName}...`);
          await onCreateProduct({
            categoryId: activeCatId,
            subcategoryId: prodSubcategoryId || null,
            name: itemName,
            description: prodDesc,
            sku: itemBarcode,
            barcode: itemBarcode,
            fabric: prodFabric,
            hsnCode: prodHsn,
            mrp: parseFloat(prodMrp) || 0,
            basePrice: parseFloat(prodPrice) || 0,
            taxRate: parseFloat(prodTaxRate) || 5,
            variants: prodVariantName
              ? [
                  {
                    name: `${prodVariantName} - ${code}`,
                    sizeLabel: prodVariantName,
                    sku: itemBarcode,
                    barcode: itemBarcode,
                    color: code,
                    mrp: parseFloat(prodMrp) || 0,
                    price: parseFloat(prodVariantPrice) || parseFloat(prodPrice) || 0,
                    currentStock: openingStock,
                    isActive: true,
                    displayOrder: 1,
                  },
                ]
              : undefined,
            isActive: true,
          });
          createdCount += 1;
        }
        setBulkProgress(null);
        setBulkMode(false);
        setProdName('');
        setProdDesc('');
        setProdBarcode('');
        setShowProductModal(false);
        setSuccessMsg(`✓ Bulk created ${createdCount} products (${prodName.trim()} ${prefixClean}${startNum} – ${prefixClean}${endNum}) with unique barcodes!`);
        return;
      }

      const generatedBarcode = prodBarcode.trim() || `DUP-PROD-${Math.floor(100 + Math.random() * 900)}`;

      const variants = prodVariantName ? [
        {
          name: `${prodVariantName} - ${prodVariantColor}`,
          sizeLabel: prodVariantName,
          sku: generatedBarcode,
          barcode: generatedBarcode,
          color: prodVariantColor,
          mrp: parseFloat(prodMrp) || 0,
          price: parseFloat(prodVariantPrice) || parseFloat(prodPrice) || 0,
          currentStock: openingStock,
          isActive: true,
          displayOrder: 1,
        }
      ] : undefined;

      await onCreateProduct({
        categoryId: activeCatId,
        subcategoryId: prodSubcategoryId || null,
        name: prodName,
        description: prodDesc,
        sku: generatedBarcode,
        barcode: generatedBarcode,
        fabric: prodFabric,
        hsnCode: prodHsn,
        mrp: parseFloat(prodMrp) || 0,
        basePrice: parseFloat(prodPrice) || 0,
        taxRate: parseFloat(prodTaxRate) || 5,
        variants,
        isActive: true,
      });

      const createdProd: Product = {
        id: `prod-${Date.now()}`,
        name: prodName,
        description: prodDesc,
        sku: generatedBarcode,
        barcode: generatedBarcode,
        fabric: prodFabric,
        hsnCode: prodHsn,
        mrp: parseFloat(prodMrp) || 0,
        basePrice: parseFloat(prodPrice) || 0,
        category: categories.find((c) => c.id === (prodCategoryId || categories[0]?.id)),
        variants: variants || [],
        addOns: [],
        isActive: true,
      };

      setLastCreatedProduct(createdProd);
      setProdName('');
      setProdDesc('');
      setProdBarcode('');
      setProdPrice('2699');
      setProdMrp('3499');
      setShowProductModal(false);
      setSuccessMsg(`✓ Product "${createdProd.name}" created with barcode ${generatedBarcode}!`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create product');
    }
  };

  const handleCreateAddOn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await onCreateAddOn({
        name: addOnName,
        price: parseFloat(addOnPrice) || 0,
        isActive: true,
      });
      setAddOnName('');
      setAddOnPrice('0');
      setShowAddOnModal(false);
      setSuccessMsg('Add-on created successfully');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create add-on');
    }
  };

  return (
    <div>
      <div className="tabs-header">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'products' ? 'active' : ''}`}
          onClick={() => setActiveTab('products')}
        >
          👗 Boutique Products ({products.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'stock' ? 'active' : ''}`}
          onClick={() => setActiveTab('stock')}
        >
          📦 Full Stock List
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'categories' ? 'active' : ''}`}
          onClick={() => setActiveTab('categories')}
        >
          🏷️ Categories ({categories.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'addons' ? 'active' : ''}`}
          onClick={() => setActiveTab('addons')}
        >
          ✨ Services / Packaging ({addOns.length})
        </button>
      </div>

      {errorMsg && <div className="error-banner">{errorMsg}</div>}
      {successMsg && !lastCreatedProduct && <div className="success-banner">{successMsg}</div>}

      {/* Celebratory Interactive Action Banner for Newly Created Product */}
      {lastCreatedProduct && (
        <div
          style={{
            background: '#ecfdf5',
            border: '1.5px solid #059669',
            borderRadius: '12px',
            padding: '16px 20px',
            marginBottom: '16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            boxShadow: '0 4px 12px rgba(5, 150, 105, 0.15)',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1.15rem' }}>🎉</span>
              <span style={{ fontWeight: 900, color: '#064e3b', fontSize: '1.02rem' }}>
                Product "{lastCreatedProduct.name}" Created with Barcode!
              </span>
            </div>
            <div
              style={{
                fontSize: '0.82rem',
                color: '#047857',
                marginTop: '4px',
                display: 'flex',
                gap: '14px',
                flexWrap: 'wrap',
              }}
            >
              <span>
                Category: <strong>{lastCreatedProduct.category?.name || 'Textiles'}</strong>
              </span>
              <span>
                Variant: <strong>{lastCreatedProduct.variants[0]?.name || 'Standard'}</strong>
              </span>
              <span>
                Barcode:{' '}
                <strong
                  style={{
                    fontFamily: 'monospace',
                    background: '#d1fae5',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    color: '#065f46',
                  }}
                >
                  {lastCreatedProduct.barcode}
                </strong>
              </span>
              <span>
                Price: <strong>₹{lastCreatedProduct.basePrice}</strong> (MRP: ₹{lastCreatedProduct.mrp})
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => setSelectedProductForBarcode(lastCreatedProduct)}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                background: '#047857',
                color: '#ffffff',
                border: 'none',
                fontWeight: 800,
                fontSize: '0.82rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: '0 2px 6px rgba(4, 120, 87, 0.3)',
              }}
            >
              <span>🖨️</span>
              <span>Print Barcode Tag</span>
            </button>

            <button
              type="button"
              onClick={() => setIsBatchBarcodeModalOpen(true)}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                background: '#ffffff',
                color: '#047857',
                border: '1.5px solid #059669',
                fontWeight: 800,
                fontSize: '0.82rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>📑</span>
              <span>Print A4 Sticker Sheet</span>
            </button>

            {onBackToPos && (
              <button
                type="button"
                onClick={onBackToPos}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  background: '#0f172a',
                  color: '#ffffff',
                  border: 'none',
                  fontWeight: 800,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>🛍️</span>
                <span>Sell in POS Cashier →</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setLastCreatedProduct(null)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#94a3b8',
                cursor: 'pointer',
                fontSize: '1rem',
                padding: '0 6px',
              }}
              title="Dismiss"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* FULL STOCK LIST TAB */}
      {activeTab === 'stock' && (
        <StockListView initialProducts={products} />
      )}

      {/* PRODUCTS TAB */}
      {activeTab === 'products' && (
        <div className="admin-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <div>
              <h3 style={{ margin: 0 }}>Textile Catalog &amp; Barcode Management</h3>
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
                Manage premium bedsheets, bed covers, kids kurtis &amp; print tags
              </p>
            </div>
            <div className="admin-header-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh}>
                Refresh
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setIsBatchBarcodeModalOpen(true)}
                title="Print ready-to-stick A4 barcode sticker sheet for all inventory items"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}
              >
                <span>🖨️</span>
                <span>Print Barcode Sheet ({products.length})</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  openAddProductModal();
                  handleAutoGenerateBarcode();
                }}
              >
                + Add Product
              </button>
            </div>
          </div>

          {isLoading ? (
            <div className="loading-spinner">Loading products...</div>
          ) : products.length === 0 ? (
            <div className="empty-state">No products found. Click "+ Add Product" to add one.</div>
          ) : (
            <div className="admin-table-container">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Product &amp; Fabric</th>
                    <th>Category</th>
                    <th>Barcode / SKU</th>
                    <th>MRP / Sale Price</th>
                    <th>HSN</th>
                    <th>Stock &amp; Sold</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => {
                    const barcode = p.barcode || p.sku || p.variants?.[0]?.barcode || 'KRN-001';
                    const mrp = p.mrp || (p.basePrice ? p.basePrice * 1.3 : 1999);
                    const totalInStock = (p.variants || []).reduce((sum, v) => sum + (v.currentStock ?? 0), 0);
                    const allUnits = (p.variants || []).flatMap((v) => v.barcodeUnits || []);
                    const soldCount = allUnits.filter((u) => u.status === 'SOLD').length;
                    return (
                      <tr key={p.id}>
                        <td>
                          <strong>{p.name}</strong>
                          {p.fabric && (
                            <div style={{ fontSize: '0.75rem', color: '#047857', fontWeight: 600 }}>
                              {p.fabric}
                            </div>
                          )}
                        </td>
                        <td>{p.category?.name || '-'}</td>
                        <td>
                          <span
                            style={{
                              fontFamily: 'monospace',
                              fontWeight: 700,
                              background: '#f1f5f9',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontSize: '0.8rem',
                            }}
                          >
                            {barcode}
                          </span>
                        </td>
                        <td>
                          <div style={{ fontWeight: 800, color: '#0f172a' }}>₹{p.basePrice.toFixed(2)}</div>
                          <div style={{ fontSize: '0.75rem', textDecoration: 'line-through', color: '#94a3b8' }}>
                            MRP: ₹{mrp.toFixed(2)}
                          </div>
                        </td>
                        <td>{p.hsnCode || '6302'}</td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              <span
                                style={{
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  background: totalInStock === 0 ? '#fee2e2' : totalInStock <= 3 ? '#fef3c7' : '#dcfce7',
                                  color: totalInStock === 0 ? '#b91c1c' : totalInStock <= 3 ? '#92400e' : '#166534',
                                }}
                              >
                                {totalInStock === 0 ? 'Out of Stock (0)' : totalInStock <= 3 ? `Low Stock: ${totalInStock}` : `In Stock: ${totalInStock}`}
                              </span>
                              <span
                                style={{
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  background: soldCount > 0 ? '#ede9fe' : '#f1f5f9',
                                  color: soldCount > 0 ? '#5b21b6' : '#64748b',
                                }}
                              >
                                Sold: {soldCount}
                              </span>
                            </div>
                            {allUnits.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setBarcodeLedgerProduct(p)}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  padding: 0,
                                  fontSize: '0.74rem',
                                  fontWeight: 600,
                                  color: '#4f46e5',
                                  cursor: 'pointer',
                                  textDecoration: 'underline',
                                }}
                              >
                                View {allUnits.length} unit barcode(s)
                              </button>
                            )}
                          </div>
                        </td>
                        <td>
                          <span className={`badge ${p.isActive ? 'badge-success' : 'badge-neutral'}`}>
                            {p.isActive ? 'Active' : 'Archived'}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              title="Print Barcode Tag"
                              onClick={() => setSelectedProductForBarcode(p)}
                              style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
                            >
                              <span>🏷️</span>
                              <span>Print</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              title="Edit Barcode"
                              onClick={async () => {
                                const firstVariant = p.variants?.[0] as (typeof p.variants[0] & { barcodeUnits?: Array<{ id: string; barcode: string; status: string }> }) | undefined;
                                const activeUnit = firstVariant?.barcodeUnits?.find((u) => u.status === 'AVAILABLE');
                                const currentCode = activeUnit?.barcode || firstVariant?.barcode || p.barcode || '';
                                const nextCode = window.prompt(`Edit barcode for "${p.name}":`, currentCode);
                                if (!nextCode || nextCode.trim() === currentCode) return;
                                if (activeUnit && posApiClient.getToken()) {
                                  try {
                                    await posApiClient.editBarcode(activeUnit.id, nextCode.trim());
                                    setSuccessMsg(`Updated barcode to ${nextCode.trim()}`);
                                    onRefresh();
                                  } catch (err) {
                                    setErrorMsg(err instanceof Error ? err.message : 'Failed to update barcode');
                                  }
                                } else {
                                  setErrorMsg('Connect to API (Sign In) with an active barcode unit to edit barcodes.');
                                }
                              }}
                              style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
                            >
                              <span>✏️</span>
                              <span>Edit Barcode</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              title="Add Stock & Auto-Generate Barcodes"
                              onClick={async () => {
                                const firstVariant = p.variants?.[0];
                                if (!firstVariant?.id || !posApiClient.getToken()) {
                                  setErrorMsg('Sign in to API to restock variants.');
                                  return;
                                }
                                const qtyStr = window.prompt(`Add stock units for "${p.name}" (current: ${firstVariant.currentStock ?? 0}):`, '5');
                                const qty = qtyStr ? parseInt(qtyStr, 10) : 0;
                                if (!qty || qty <= 0) return;
                                try {
                                  const res = await posApiClient.adjustVariantStock(firstVariant.id, qty);
                                  setSuccessMsg(`Added +${qty} stock & generated ${res.newBarcodes?.length ?? qty} active barcodes.`);
                                  onRefresh();
                                } catch (err) {
                                  setErrorMsg(err instanceof Error ? err.message : 'Failed to restock');
                                }
                              }}
                            >
                              + Restock
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              title="Edit Product Details & Price"
                              onClick={() => openEditProductModal(p)}
                            >
                              ✏️ Edit
                            </button>
                            {p.isActive && (
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={async () => {
                                  if (!window.confirm(`Delete/archive "${p.name}"? Existing invoices will remain intact.`)) return;
                                  setErrorMsg(null);
                                  try {
                                    await onDeactivateProduct(p.id);
                                    setSuccessMsg(`Deleted "${p.name}"`);
                                  } catch (err) {
                                    setErrorMsg(err instanceof Error ? err.message : 'Failed to delete product');
                                  }
                                }}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CATEGORIES TAB */}
      {activeTab === 'categories' && (
        <div className="admin-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h3 style={{ margin: 0 }}>Product Categories</h3>
            <div className="admin-header-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh}>
                Refresh
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowCategoryModal(true)}
              >
                + Add Category
              </button>
            </div>
          </div>

          {isLoading ? (
            <div className="loading-spinner">Loading categories...</div>
          ) : categories.length === 0 ? (
            <div className="empty-state">No categories configured.</div>
          ) : (
            <div className="admin-table-container">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Category Name</th>
                    <th>Description</th>
                    <th>Display Order</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((c) => (
                    <React.Fragment key={c.id}>
                      <tr>
                        <td><strong>{c.name}</strong></td>
                        <td>{c.description || '-'}</td>
                        <td>{c.displayOrder ?? 0}</td>
                        <td>
                          <span className={`badge ${c.isActive !== false ? 'badge-success' : 'badge-neutral'}`}>
                            {c.isActive !== false ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={async () => {
                                const subName = window.prompt(`Add sub-category under "${c.name}":`);
                                if (!subName || !subName.trim()) return;
                                await onCreateCategory({ parentId: c.id, name: subName.trim(), isActive: true });
                                setSuccessMsg(`Added sub-category "${subName.trim()}"`);
                              }}
                            >
                              + Sub-Cat
                            </button>
                            {onUpdateCategory && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={async () => {
                                  const nextName = window.prompt('Edit category name:', c.name);
                                  if (!nextName || nextName.trim() === c.name) return;
                                  await onUpdateCategory(c.id, { name: nextName.trim() });
                                  setSuccessMsg(`Renamed category to "${nextName.trim()}"`);
                                }}
                              >
                                ✏️ Edit
                              </button>
                            )}
                            {c.isActive !== false && (
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={async () => {
                                  if (!window.confirm(`Delete category "${c.name}" and its sub-categories?`)) return;
                                  setErrorMsg(null);
                                  try {
                                    await onDeactivateCategory(c.id);
                                    setSuccessMsg(`Deleted category "${c.name}"`);
                                  } catch (err) {
                                    setErrorMsg(err instanceof Error ? err.message : 'Failed to delete category');
                                  }
                                }}
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {(c.subcategories || []).map((sub) => (
                        <tr key={sub.id} style={{ background: '#f8fafc' }}>
                          <td style={{ paddingLeft: '28px', color: '#475569' }}>↳ {sub.name}</td>
                          <td>{sub.description || 'Sub-category'}</td>
                          <td>{sub.displayOrder ?? 0}</td>
                          <td>
                            <span className="badge badge-success">Active</span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: '6px' }}>
                              {onUpdateCategory && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={async () => {
                                    const nextName = window.prompt('Edit sub-category name:', sub.name);
                                    if (!nextName || nextName.trim() === sub.name) return;
                                    await onUpdateCategory(sub.id, { name: nextName.trim() });
                                    setSuccessMsg(`Renamed sub-category to "${nextName.trim()}"`);
                                  }}
                                >
                                  ✏️ Edit
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={async () => {
                                  if (!window.confirm(`Delete sub-category "${sub.name}"?`)) return;
                                  setErrorMsg(null);
                                  try {
                                    await onDeactivateCategory(sub.id);
                                    setSuccessMsg(`Deleted sub-category "${sub.name}"`);
                                  } catch (err) {
                                    setErrorMsg(err instanceof Error ? err.message : 'Failed to delete sub-category');
                                  }
                                }}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ADDONS / SERVICES TAB */}
      {activeTab === 'addons' && (
        <div className="admin-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <h3 style={{ margin: 0 }}>Add-on Services &amp; Packaging</h3>
            <div className="admin-header-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh}>
                Refresh
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowAddOnModal(true)}
              >
                + Add Service / Box
              </button>
            </div>
          </div>

          {isLoading ? (
            <div className="loading-spinner">Loading services...</div>
          ) : addOns.length === 0 ? (
            <div className="empty-state">No add-on services configured.</div>
          ) : (
            <div className="admin-table-container">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Service / Packaging Name</th>
                    <th>Price (₹)</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {addOns.map((a) => (
                    <tr key={a.id}>
                      <td><strong>{a.name}</strong></td>
                      <td>₹{a.price.toFixed(2)}</td>
                      <td>
                        <span className={`badge ${a.isActive ? 'badge-success' : 'badge-neutral'}`}>
                          {a.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CREATE CATEGORY MODAL */}
      {showCategoryModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 }}>
          <div style={{ background: 'white', padding: '1.5rem', borderRadius: '12px', width: '400px', maxWidth: '90%' }}>
            <h3 style={{ marginTop: 0 }}>Create Category</h3>
            <form onSubmit={handleCreateCategory}>
              <div className="form-group">
                <label className="form-label">Category Name</label>
                <input
                  type="text"
                  className="form-input"
                  required
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  placeholder="e.g. Silk Sarees &amp; Dupattas"
                />
              </div>
              <div className="form-group">
                <label className="form-label">Description (Optional)</label>
                <input
                  type="text"
                  className="form-input"
                  value={categoryDesc}
                  onChange={(e) => setCategoryDesc(e.target.value)}
                  placeholder="e.g. Handwoven festive wear"
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowCategoryModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Create Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE PRODUCT MODAL (TEXTILE & BARCODE SPECIALIZED) */}
      {showProductModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 }}>
          <div style={{ background: 'white', padding: '1.5rem', borderRadius: '16px', width: '680px', maxWidth: '95vw', maxHeight: '90vh', overflowY: 'auto', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '10px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, color: '#0f172a' }}>
                {editingProduct ? `Edit Product: ${editingProduct.name}` : 'Add Textile / Apparel Product'}
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {!editingProduct && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 700, color: '#047857', background: '#ecfdf5', padding: '4px 10px', borderRadius: '999px', border: '1px solid #a7f3d0', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={bulkMode}
                      onChange={(e) => setBulkMode(e.target.checked)}
                    />
                    ⚡ Bulk Add Series
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => { setShowProductModal(false); setEditingProduct(null); setBulkMode(false); setBulkProgress(null); }}
                  style={{ background: 'none', border: 'none', fontSize: '1.2rem', cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>
            </div>
            {errorMsg && (
              <div style={{ background: '#fef2f2', color: '#b91c1c', padding: '8px 12px', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 600, marginBottom: '12px' }}>
                {errorMsg}
              </div>
            )}
            <form onSubmit={handleCreateProduct}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <label className="form-label" style={{ margin: 0 }}>Category</label>
                    <button
                      type="button"
                      onClick={() => setShowInlineNewCat((v) => !v)}
                      style={{ background: 'none', border: 'none', color: '#047857', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {showInlineNewCat ? 'Cancel' : '+ New Category'}
                    </button>
                  </div>
                  {showInlineNewCat ? (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="New category name..."
                        value={inlineCatName}
                        onChange={(e) => setInlineCatName(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleInlineCreateCategory(false)}
                      >
                        Add
                      </button>
                    </div>
                  ) : (
                    <select
                      className="form-select"
                      value={prodCategoryId}
                      onChange={(e) => {
                        setProdCategoryId(e.target.value);
                        setProdSubcategoryId('');
                      }}
                      required
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <label className="form-label" style={{ margin: 0 }}>Sub-Category (Optional)</label>
                    <button
                      type="button"
                      onClick={() => setShowInlineNewSub((v) => !v)}
                      style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      {showInlineNewSub ? 'Cancel' : '+ New Sub'}
                    </button>
                  </div>
                  {showInlineNewSub ? (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="New sub-category..."
                        value={inlineSubName}
                        onChange={(e) => setInlineSubName(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleInlineCreateCategory(true)}
                      >
                        Add
                      </button>
                    </div>
                  ) : (
                    <select
                      className="form-select"
                      value={prodSubcategoryId}
                      onChange={(e) => setProdSubcategoryId(e.target.value)}
                    >
                      <option value="">— None —</option>
                      {(categories.find((c) => c.id === prodCategoryId)?.subcategories || []).map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">{bulkMode ? 'Base Product Name (Prefix + # added automatically)' : 'Product Name'}</label>
                <input
                  type="text"
                  className="form-input"
                  required
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder={bulkMode ? 'e.g. Double Quilts' : 'e.g. Pure Linen Sateen Bedsheet (King)'}
                />
              </div>

              {bulkMode && !editingProduct && (
                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '10px 12px', marginBottom: '12px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>Code Prefix</label>
                      <input type="text" className="form-input" value={bulkPrefix} onChange={(e) => setBulkPrefix(e.target.value)} placeholder="DQ" />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>From #</label>
                      <input type="number" min="1" className="form-input" value={bulkStart} onChange={(e) => setBulkStart(e.target.value)} />
                    </div>
                    <div>
                      <label className="form-label" style={{ fontSize: '0.75rem' }}>To #</label>
                      <input type="number" min="1" className="form-input" value={bulkEnd} onChange={(e) => setBulkEnd(e.target.value)} />
                    </div>
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#166534', fontWeight: 600, marginTop: '6px' }}>
                    Preview: {prodName || 'Product'} {bulkPrefix || 'ITEM'}{bulkStart || 1} → {prodName || 'Product'} {bulkPrefix || 'ITEM'}{bulkEnd || 1} (auto-generates unique barcodes for each)
                  </div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: '0.75rem' }}>
                <div className="form-group">
                  <label className="form-label">Fabric / Material</label>
                  <input
                    type="text"
                    className="form-input"
                    value={prodFabric}
                    onChange={(e) => setProdFabric(e.target.value)}
                    placeholder="e.g. 100% Cotton (400TC)"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">HSN Code</label>
                  <select
                    className="form-select"
                    value={prodHsn}
                    onChange={(e) => setProdHsn(e.target.value)}
                  >
                    <option value="6302">6302 (Bed linen &amp; covers)</option>
                    <option value="6104">6104 (Kids &amp; women kurtis)</option>
                    <option value="6304">6304 (Cushions &amp; throws)</option>
                    <option value="5208">5208 (Cotton woven fabric)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.75rem' }}>
                <div className="form-group">
                  <label className="form-label">MRP (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-input"
                    required
                    value={prodMrp}
                    onChange={(e) => setProdMrp(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Selling Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-input"
                    required
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">GST % &amp; Opening Stock</label>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <select className="form-select" value={prodTaxRate} onChange={(e) => setProdTaxRate(e.target.value)}>
                      <option value="5">5%</option>
                      <option value="12">12%</option>
                      <option value="18">18%</option>
                      <option value="0">0%</option>
                    </select>
                    {!editingProduct && (
                      <input
                        type="number"
                        min="1"
                        className="form-input"
                        value={prodStock}
                        onChange={(e) => setProdStock(e.target.value)}
                        title="Opening Stock (auto-generates this many active barcodes)"
                        placeholder="Qty"
                      />
                    )}
                  </div>
                </div>
              </div>

              {!bulkMode && (
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="form-label">Barcode / SKU</label>
                    <button
                      type="button"
                      onClick={handleAutoGenerateBarcode}
                      style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      ⚡ Auto-Generate
                    </button>
                  </div>
                  <input
                    type="text"
                    className="form-input"
                    required
                    value={prodBarcode}
                    onChange={(e) => setProdBarcode(e.target.value)}
                    placeholder="e.g. KRN-BS-KNG-042"
                  />
                </div>
              )}

              <hr style={{ border: 'none', borderTop: '1px solid #e2e8f0', margin: '1rem 0' }} />
              <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#334155', marginBottom: '0.5rem' }}>
                Initial Variant Specification (Size &amp; Color):
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.75rem' }}>
                <div className="form-group">
                  <label className="form-label">Size Label</label>
                  <input
                    type="text"
                    className="form-input"
                    value={prodVariantName}
                    onChange={(e) => setProdVariantName(e.target.value)}
                    placeholder="e.g. King (108x108) or 4-5Y"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Color / Design</label>
                  <input
                    type="text"
                    className="form-input"
                    value={prodVariantColor}
                    onChange={(e) => setProdVariantColor(e.target.value)}
                    placeholder="e.g. Sage Olive or Mustard"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Variant Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-input"
                    value={prodVariantPrice}
                    onChange={(e) => setProdVariantPrice(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.5rem', alignItems: 'center' }}>
                {bulkProgress && (
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#047857', marginRight: 'auto' }}>{bulkProgress}</span>
                )}
                <button type="button" className="btn btn-secondary" disabled={Boolean(bulkProgress)} onClick={() => setShowProductModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={Boolean(bulkProgress)} style={{ background: '#047857', border: 'none' }}>
                  {bulkProgress ? 'Creating...' : bulkMode ? 'Bulk Create & Generate Barcodes' : 'Save & Generate Barcode'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE ADDON / SERVICE MODAL */}
      {showAddOnModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 }}>
          <div style={{ background: 'white', padding: '1.5rem', borderRadius: '12px', width: '400px', maxWidth: '90%' }}>
            <h3 style={{ marginTop: 0 }}>Add Service / Packaging</h3>
            <form onSubmit={handleCreateAddOn}>
              <div className="form-group">
                <label className="form-label">Service Name</label>
                <input
                  type="text"
                  className="form-input"
                  required
                  value={addOnName}
                  onChange={(e) => setAddOnName(e.target.value)}
                  placeholder="e.g. Festive Boutique Gift Box"
                />
              </div>
              <div className="form-group">
                <label className="form-label">Price (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="form-input"
                  required
                  value={addOnPrice}
                  onChange={(e) => setAddOnPrice(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddOnModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Create Service
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* UNIT BARCODES & SOLD LEDGER MODAL */}
      {barcodeLedgerProduct && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '620px', maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0 }}>Unit Barcodes &amp; Sold Status</h3>
                <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: '#64748b' }}>
                  {barcodeLedgerProduct.name} • Individual serialized sticker barcodes
                </p>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setBarcodeLedgerProduct(null)}>
                Close
              </button>
            </div>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Piece Barcode</th>
                  <th>Status</th>
                  <th>Sold At</th>
                </tr>
              </thead>
              <tbody>
                {(barcodeLedgerProduct.variants || [])
                  .flatMap((v) => v.barcodeUnits || [])
                  .map((u, idx) => (
                    <tr key={u.id}>
                      <td>{idx + 1}</td>
                      <td>
                        <code style={{ fontWeight: 700, fontSize: '0.85rem' }}>{u.barcode}</code>
                      </td>
                      <td>
                        <span
                          style={{
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: u.status === 'AVAILABLE' ? '#dcfce7' : u.status === 'SOLD' ? '#fee2e2' : '#f1f5f9',
                            color: u.status === 'AVAILABLE' ? '#166534' : u.status === 'SOLD' ? '#b91c1c' : '#475569',
                          }}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.8rem', color: '#64748b' }}>
                        {u.soldAt ? new Date(u.soldAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* BARCODE LABEL MODAL */}
      {(selectedProductForBarcode || isBatchBarcodeModalOpen) && (
        <BarcodeLabelModal
          isOpen={Boolean(selectedProductForBarcode || isBatchBarcodeModalOpen)}
          onClose={() => {
            setSelectedProductForBarcode(null);
            setIsBatchBarcodeModalOpen(false);
          }}
          products={products}
          selectedProduct={selectedProductForBarcode}
          initialMode={selectedProductForBarcode ? 'SINGLE' : 'BATCH'}
        />
      )}
    </div>
  );
};
