import { useState, useMemo, useEffect, useCallback } from 'react';
import type { Product, ProductVariant, CartItem, OrderType, CalculationResponse, CreateOrderRequest, Order, Bill, PaymentMethod } from './types/pos';
import { ProductModal } from './components/ProductModal';
import { CartPanel } from './components/CartPanel';
import { OrderReviewModal } from './components/OrderReviewModal';
import { TableSelectorModal } from './components/TableSelectorModal';
import { TableCheckoutModal } from './components/TableCheckoutModal';
import { PrinterSettingsModal } from './components/PrinterSettingsModal';
import { RunningOrdersView } from './components/RunningOrdersView';
import { KitchenDisplay } from './components/KitchenDisplay';
import { AdminLayout } from './components/admin/AdminLayout';
import { CameraBarcodeScannerModal } from './components/CameraBarcodeScannerModal';
import { BarcodeLabelModal } from './components/BarcodeLabelModal';
import { StockListView } from './components/StockListView';
import { RetailInvoicesView } from './components/RetailInvoicesView';
import { RetailCheckoutPanel } from './components/RetailCheckoutPanel';
import { DigitalBillView } from './components/DigitalBillView';
import { DailyClosingReportModal } from './components/DailyClosingReportModal';
import { ReturnsExchangesModal } from './components/ReturnsExchangesModal';
import { MobileScannerApp } from './components/MobileScannerApp';
import { MobileScannerPairModal } from './components/MobileScannerPairModal';
import { LoginModal } from './components/LoginModal';
import { HoldBillsModal, type HeldBillEntry } from './components/HoldBillsModal';
import { subscribeToScannedBarcodes } from './utils/scannerSyncBus';
import { posApiClient, BarcodeScanError } from './api/posApiClient';
import { AuthLoginScreen } from './components/AuthLoginScreen';
import { getStoredTables, saveTables, type RestaurantTable } from './utils/tableStorage';
import {
  IconOrders,
  IconReports,
  IconSettings,
  IconLogout,
  IconPlus,
  IconCamera,
  IconBarcode,
  IconTag,
  IconSync,
  IconPrinter,
  IconShoppingBag,
  IconPhone,
} from './components/icons';
import { printKOT } from './utils/printReceipt';
import './App.css';

export function App() {
  const [currentPath, setCurrentPath] = useState<string>(
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  const [products, setProducts] = useState<Product[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('cat-all');
  const categories = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const p of products) {
      if (p.category?.id && p.category.name) {
        map.set(p.category.id, { id: p.category.id, name: p.category.name });
      }
    }
    return Array.from(map.values());
  }, [products]);
  const [itemSearchOpen, setItemSearchOpen] = useState(false);
  const [lastScan, setLastScan] = useState<{ productId: string; variantId?: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeModalProduct, setActiveModalProduct] = useState<Product | null>(null);

  // Retail Billing Mode: 'scan' (Clean Barcode Scanning Hub) vs 'catalog' (Product Grid)
  const [manualBarcodeCode, setManualBarcodeCode] = useState<string>('');

  // Left Sidebar active nav item
  const [activeNav, setActiveNav] = useState<string>('new-order');

  // Retail Specific Modals State
  const [isCameraModalOpen, setIsCameraModalOpen] = useState<boolean>(false);
  const [isBarcodeStudioOpen, setIsBarcodeStudioOpen] = useState<boolean>(false);
  const [isDailyReportOpen, setIsDailyReportOpen] = useState<boolean>(false);
  const [isReturnsModalOpen, setIsReturnsModalOpen] = useState<boolean>(false);
  const [isHoldModalOpen, setIsHoldModalOpen] = useState<boolean>(false);
  const [heldBills, setHeldBills] = useState<HeldBillEntry[]>([]);
  const [retailBusy, setRetailBusy] = useState(false);
  const [retailInvoice, setRetailInvoice] = useState('');
  const [retailSaleSequence, setRetailSaleSequence] = useState(0);
  const retailLocked = retailBusy || Boolean(retailInvoice);
  const [isMobilePairModalOpen, setIsMobilePairModalOpen] = useState<boolean>(false);
  const [lastMobileScannedItem, setLastMobileScannedItem] = useState<{ name: string; barcode: string; time: number } | null>(null);

  // Table Management State
  const [tables, setTables] = useState<RestaurantTable[]>(() => getStoredTables());
  const [selectedTableNumber, setSelectedTableNumber] = useState<string>('');
  const [runningOrder, setRunningOrder] = useState<Order | null>(null);
  const [isTableModalOpen, setIsTableModalOpen] = useState<boolean>(false);

  // Table Checkout & Settlement State
  const [isCheckoutOpen, setIsCheckoutOpen] = useState<boolean>(false);
  const [checkoutTable, setCheckoutTable] = useState<RestaurantTable | null>(null);
  const [checkoutOrder, setCheckoutOrder] = useState<Order | null>(null);

  // Loading & Error States
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [catalogError, setCatalogError] = useState('');
  const [apiError, setApiError] = useState<string | null>(null);

  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [orderType, setOrderType] = useState<OrderType>('COUNTER');
  const [customerNotes, setCustomerNotes] = useState<string>('');
  const [isReviewOpen, setIsReviewOpen] = useState<boolean>(false);
  const [isPrinterModalOpen, setIsPrinterModalOpen] = useState<boolean>(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<{ name: string; email: string; role: string } | null>(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem('krunnex_pos_user') : null;
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [connectivity, setConnectivity] = useState<'ONLINE' | 'RECONNECTING' | 'OFFLINE'>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE' : 'ONLINE'
  );
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);
  const [desktopUpdate, setDesktopUpdate] = useState<{ status: string; percent?: number; version?: string }>({
    status: 'idle',
  });
  const [desktopSync, setDesktopSync] = useState<{ state: string; pendingCount: number }>({
    state: 'IDLE',
    pendingCount: 0,
  });
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [orderSuccessMessage, setOrderSuccessMessage] = useState<string | null>(null);

  // Orders & Bills State (for Live Running Orders & Payment Status across Dine-in, Takeaway, Counter)
  const [allOrders, setAllOrders] = useState<Order[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [isLoadingOrders, setIsLoadingOrders] = useState<boolean>(false);

  // Backend calculation state (null indicates fallback local estimate)
  const [backendCalculation, setBackendCalculation] = useState<CalculationResponse | null>(null);

  // Collapsible sidebar state (Hamburger menu)
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);

  // Running orders count across all active orders (Dine-in, Takeaway, Counter)
  const runningOrdersCount = useMemo(() => {
    return allOrders.filter(
      (o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED'
    ).length;
  }, [allOrders]);

  // Load Real Catalog Data from Backend or Local Admin Storage (Syncs with Admin Portal)
  const loadCatalog = useCallback(async () => {
    setIsLoading(true);
    setCatalogError('');
    try {
      setProducts(await posApiClient.getProducts());
      if (typeof navigator === 'undefined' || navigator.onLine) {
        setConnectivity('ONLINE');
      }
    } catch {
      setCatalogError('Catalog is unavailable. Check your connection or sign in to reload it.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Load Real Tables with Live Status & Running Order Details
  const loadTables = useCallback(async () => {
    try {
      const liveTables = await posApiClient.getTables();
      if (liveTables && liveTables.length > 0) {
        // Any settled / PAID_CLEARING tables are immediately marked AVAILABLE
        const normalized = liveTables.map((t) => {
          if (t.status === 'PAID_CLEARING' || (t.amountDue === 0 && t.amountPaid && t.amountPaid > 0)) {
            if (!t.id.startsWith('tbl-')) {
              posApiClient.updateTableStatus(t.id, { status: 'AVAILABLE' }).catch(() => {});
            }
            return {
              ...t,
              status: 'AVAILABLE' as const,
              currentOrderId: undefined,
              orderNumber: undefined,
              currentTotal: 0,
              amountPaid: 0,
              amountDue: 0,
            };
          }
          return t;
        });
        setTables(normalized);
        saveTables(normalized);
      }
    } catch {
      setTables(getStoredTables());
    }
  }, []);

  // Load All Orders and Bills from backend across all order types
  const loadAllOrders = useCallback(async () => {
    setIsLoadingOrders(true);
    try {
      const [ordersList, billsList] = await Promise.all([
        posApiClient.getOrders(),
        posApiClient.getBills().catch(() => []),
      ]);
      if (ordersList) {
        setAllOrders(ordersList);
      }
      if (billsList) {
        setBills(billsList);
      }
    } catch {
      // Fallback silently if offline
    } finally {
      setIsLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
    loadTables();
    loadAllOrders();
    const interval = setInterval(() => {
      loadTables();
      loadAllOrders();
    }, 15000); // 15s live refresh
    return () => clearInterval(interval);
  }, [loadCatalog, loadTables, loadAllOrders]);

  // Real-time online/offline connectivity monitor + 30s health heartbeat + session expiry listener
  useEffect(() => {
    let active = true;
    let lastState: 'ONLINE' | 'RECONNECTING' | 'OFFLINE' =
      typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE' : 'ONLINE';

    const verifyHealth = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (active) {
          lastState = 'OFFLINE';
          setConnectivity('OFFLINE');
        }
        return;
      }
      const ok = await posApiClient.checkHealth();
      if (!active) return;
      if (ok) {
        const wasDisconnected = lastState !== 'ONLINE';
        lastState = 'ONLINE';
        setConnectivity('ONLINE');
        if (wasDisconnected) {
          void loadCatalog();
          void loadAllOrders();
        }
      } else {
        lastState = 'OFFLINE';
        setConnectivity('OFFLINE');
      }
    };

    const handleOnline = () => {
      if (!active) return;
      lastState = 'RECONNECTING';
      setConnectivity('RECONNECTING');
      void verifyHealth();
    };

    const handleOffline = () => {
      if (!active) return;
      lastState = 'OFFLINE';
      setConnectivity('OFFLINE');
    };

    const handleSessionExpired = () => {
      if (!active) return;
      setAuthUser(null);
      setSessionMessage('Session expired — please sign in again');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', verifyHealth);
    window.addEventListener('pos:session-expired', handleSessionExpired);

    void verifyHealth();
    posApiClient.syncDesktopBridge();
    const healthTimer = setInterval(verifyHealth, 30000);

    const desktopBridge = (window as unknown as {
      desktopPos?: {
        onUpdateStatus?: (cb: (s: { status: string; percent?: number; version?: string }) => void) => () => void;
        onSyncStatus?: (cb: (s: { state: string; pendingCount: number }) => void) => () => void;
      };
    }).desktopPos;

    const unsubUpdate = desktopBridge?.onUpdateStatus?.((s) => setDesktopUpdate(s));
    const unsubSync = desktopBridge?.onSyncStatus?.((s) => {
      setDesktopSync({ state: s.state, pendingCount: s.pendingCount });
      if (s.state === 'IDLE') {
        void loadCatalog();
      }
    });

    return () => {
      active = false;
      clearInterval(healthTimer);
      unsubUpdate?.();
      unsubSync?.();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', verifyHealth);
      window.removeEventListener('pos:session-expired', handleSessionExpired);
    };
  }, [loadCatalog, loadAllOrders]);

  // Recalculate totals with backend pricing when cart items change
  useEffect(() => {
    if (cartItems.length === 0) {
      setBackendCalculation(null);
      return;
    }

    const calcItems = cartItems.map((item) => ({
      productId: item.product.id,
      variantId: item.selectedVariant?.id,
      addOnIds: item.selectedAddOns.map((a) => a.id),
      quantity: item.quantity,
    }));

    let current = true;
    setBackendCalculation(null);
    posApiClient.calculatePricing(calcItems)
      .then((calc) => {
        if (current && calc) {
          setBackendCalculation(calc);
        }
      })
      .catch(() => {
        // The cart can still show its line subtotal.
      });
    return () => { current = false; };
  }, [cartItems]);

  // Filter products by category and search query
  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];
    return products.filter((product) => product.isActive && [
      product.name, product.sku, product.barcode, product.description,
      ...product.variants.flatMap((variant) => [variant.name, variant.sku, variant.barcode]),
    ].some((value) => value?.toLowerCase().includes(query))).slice(0, 20);
  }, [products, searchQuery]);

  // Cart Management
  const handleAddToCart = (item: Omit<CartItem, 'id' | 'lineTotal'>) => {
    const newItem: CartItem = {
      ...item,
      id: `cart-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      lineTotal: item.unitPrice * item.quantity,
    };
    setCartItems((prev) => [...prev, newItem]);
    setItemSearchOpen(false);
    setSearchQuery('');
  };

  const handleUpdateQuantity = (cartItemId: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((item) => {
          if (item.id === cartItemId) {
            const newQty = item.quantity + delta;
            return newQty > 0
              ? {
                  ...item,
                  quantity: newQty,
                  lineTotal: item.unitPrice * newQty,
                }
              : null;
          }
          return item;
        })
        .filter((item): item is CartItem => item !== null)
    );
  };

  const handleRemoveItem = (cartItemId: string) => {
    setCartItems((prev) => prev.filter((item) => item.id !== cartItemId));
  };

  const handleClearCart = () => {
    setCartItems([]);
    setCustomerNotes('');
    setBackendCalculation(null);
  };

  // Retail Barcode Resolution Engine (Works for Camera Scanner & USB Barcode Guns)
  const handleBarcodeDetected = useCallback(async (code: string) => {
    if (retailLocked || isCheckoutOpen) return;
    const clean = code.trim().toLowerCase();

    // Strict piece-level barcode verification when connected to Node.js backend
    if (posApiClient.getToken()) {
      try {
        const scanRes = await posApiClient.scanBarcode(code);
        const existingProd = products.find((p) => p.id === scanRes.product.id);
        const matchedProd: Product = existingProd || {
          id: scanRes.product.id,
          name: scanRes.product.name,
          brand: scanRes.product.brand,
          fabric: scanRes.product.fabric,
          hsnCode: scanRes.product.hsnCode,
          taxRate: {
            id: `gst-${scanRes.product.taxRate}`,
            name: `GST ${scanRes.product.taxRate}%`,
            ratePercent: scanRes.product.taxRate,
            isInclusive: false,
          },
          mrp: scanRes.product.mrp,
          basePrice: scanRes.product.basePrice,
          isActive: true,
          addOns: [],
          variants: [
            {
              id: scanRes.variant.id,
              name: scanRes.variant.name,
              sizeLabel: scanRes.variant.sizeLabel,
              price: scanRes.variant.price,
              mrp: scanRes.variant.mrp,
              currentStock: scanRes.variant.currentStock,
              isActive: true,
            },
          ],
        };
        const matchedVar = matchedProd.variants.find((v) => v.id === scanRes.variant.id) ?? matchedProd.variants[0];
        setApiError(null);
        setLastScan({ productId: matchedProd.id, variantId: matchedVar?.id });
        setCartItems((prev) => {
          if (prev.some((it) => it.barcodeUnitId === scanRes.barcodeUnitId)) {
            setApiError(`Barcode "${scanRes.barcode}" is already in the current cart.`);
            return prev;
          }
          const unitPrice = scanRes.variant.price ?? matchedProd.basePrice;
          const mrp = scanRes.variant.mrp ?? matchedProd.mrp;
          return [
            ...prev,
            {
              id: `cart-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
              product: matchedProd,
              selectedVariant: matchedVar,
              selectedAddOns: [],
              quantity: 1,
              itemNotes: `Tag: ${scanRes.barcode}`,
              unitPrice,
              mrp,
              lineTotal: unitPrice,
              barcodeUnitId: scanRes.barcodeUnitId,
              scannedBarcode: scanRes.barcode,
            },
          ];
        });
        return;
      } catch (err) {
        if (err instanceof BarcodeScanError && err.status === 409) {
          setApiError(err.message);
          return;
        }
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.toLowerCase().includes('already used') ||
          msg.toLowerCase().includes('sold') ||
          msg.toLowerCase().includes('unavailable')
        ) {
          setApiError(msg);
          return;
        }
        // Otherwise fall back to local catalog search (e.g. searching by SKU or product name)
      }
    }

    let foundProduct: Product | null = null;
    let foundVariant: ProductVariant | undefined = undefined;

    for (const product of products) {
      const variant = product.variants.find((entry) => entry.barcode?.toLowerCase() === clean || entry.sku?.toLowerCase() === clean);
      if (variant) {
        foundProduct = product;
        foundVariant = variant;
        break;
      }
    }

    if (!foundProduct) {
      foundProduct = products.find((product) => product.barcode?.toLowerCase() === clean || product.sku?.toLowerCase() === clean) ?? null;
      const variants = foundProduct?.variants.filter((variant) => variant.isActive) ?? [];
      if (foundProduct?.isActive && variants.length > 1) {
        setActiveModalProduct(foundProduct);
        return;
      }
      foundVariant = variants[0] ?? foundProduct?.variants[0];
    }

    if (foundProduct?.isActive && foundVariant?.isActive !== false) {
      setApiError(null);
      setLastScan({ productId: foundProduct.id, variantId: foundVariant?.id });
      const unitPrice = foundVariant ? foundVariant.price : foundProduct.basePrice;
      const mrp = foundVariant?.mrp ?? foundProduct.mrp;

      // Check if already in cart -> increment quantity
      setCartItems((prev) => {
        const existingIndex = prev.findIndex(
          (item) =>
            item.product.id === foundProduct!.id &&
            item.selectedVariant?.id === foundVariant?.id
        );

        if (existingIndex >= 0) {
          const updated = [...prev];
          const existing = updated[existingIndex];
          const newQty = existing.quantity + 1;
          updated[existingIndex] = {
            ...existing,
            quantity: newQty,
            lineTotal: existing.unitPrice * newQty,
          };
          return updated;
        }

        const newItem: CartItem = {
          id: `cart-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          product: foundProduct!,
          selectedVariant: foundVariant,
          selectedAddOns: [],
          quantity: 1,
          itemNotes: '',
          unitPrice,
          mrp,
          lineTotal: unitPrice,
        };
        return [...prev, newItem];
      });

      setOrderSuccessMessage(`Added ${foundProduct.name}${foundVariant ? ` · ${foundVariant.name}` : ''}`);
      setTimeout(() => setOrderSuccessMessage(null), 3000);
    } else {
      setOrderSuccessMessage(null);
      setApiError(`Barcode "${code}" is unavailable or was not found.`);
    }
  }, [products, retailLocked, isCheckoutOpen]);

  // Global Hardware Barcode Gun Keydown Listener (HID Keyboard Emulation)
  useEffect(() => {
    let barcodeBuffer = '';
    let lastKeyTime = 0;
    let prefixedScan = false;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (activeModalProduct || isLoginModalOpen || activeNav !== 'new-order') return;
      const now = Date.now();
      if (now - lastKeyTime > (prefixedScan ? 500 : 160)) {
        barcodeBuffer = '';
        prefixedScan = false;
      }
      lastKeyTime = now;

      // A keyboard-wedge scanner configured with an F9 prefix can scan from
      // customer and payment fields without typing barcode digits into them.
      if (event.key === 'F9') {
        prefixedScan = true;
        barcodeBuffer = '';
        event.preventDefault();
        return;
      }
      const target = event.target as HTMLElement;
      const isEditing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable;
      if ((!prefixedScan && isEditing) || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
        barcodeBuffer = '';
        prefixedScan = false;
        return;
      }

      if (event.key === 'Enter') {
        const code = barcodeBuffer.trim();
        if (prefixedScan || code.length >= 3) event.preventDefault();
        if (code.length >= 3) handleBarcodeDetected(code);
        barcodeBuffer = '';
        prefixedScan = false;
      } else if (event.key.length === 1) {
        barcodeBuffer += event.key;
        if (prefixedScan) event.preventDefault();
      } else if (event.key !== 'Shift') {
        barcodeBuffer = '';
        prefixedScan = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [handleBarcodeDetected, activeModalProduct, isLoginModalOpen, activeNav]);

  // Wireless Mobile Scanner Event Listener (Instant Phone-to-Counter Billing Sync)
  useEffect(() => {
    const unsubscribe = subscribeToScannedBarcodes((payload) => {
      handleBarcodeDetected(payload.barcode);
      setLastMobileScannedItem({
        name: payload.productName || payload.barcode,
        barcode: payload.barcode,
        time: Date.now(),
      });

    });
    return () => {
      unsubscribe();
    };
  }, [handleBarcodeDetected]);

  // Table Handlers
  const handleAddTable = async (tableNumber: string, capacity = 4) => {
    const outletId = posApiClient.getConfig().outletId || '00000000-0000-0000-0000-000000000000';
    try {
      await posApiClient.createTable({
        outletId,
        tableNumber,
        capacity,
        status: 'AVAILABLE',
      });
      await loadTables();
    } catch {
      const newTbl: RestaurantTable = {
        id: `tbl-${Date.now()}`,
        tableNumber,
        capacity,
        status: 'AVAILABLE',
      };
      const updated = [...tables, newTbl];
      setTables(updated);
      saveTables(updated);
    }
    setSelectedTableNumber(tableNumber);
  };

  const handleDeleteTable = async (tableId: string) => {
    const tableToDelete = tables.find((t) => t.id === tableId);
    try {
      if (!tableId.startsWith('tbl-')) {
        await posApiClient.deleteTable(tableId);
      }
      await loadTables();
    } catch {
      const updated = tables.filter((t) => t.id !== tableId);
      setTables(updated);
      saveTables(updated);
    }
    if (tableToDelete && selectedTableNumber === tableToDelete.tableNumber) {
      setSelectedTableNumber('');
    }
  };

  const handleCloseTable = async (table: RestaurantTable, reason?: string) => {
    try {
      // 1. Resolve real backend table ID if fallback ID was used
      const backendTable = tables.find(
        (t) => (t.id === table.id || t.tableNumber.toLowerCase() === table.tableNumber.toLowerCase()) && !t.id.startsWith('tbl-')
      );
      const targetId = !table.id.startsWith('tbl-') ? table.id : backendTable?.id;
      if (targetId) {
        await posApiClient.updateTableStatus(targetId, {
          status: 'AVAILABLE',
          reason: reason || 'Table cleared and cleaned after payment',
        });
      }

      // 2. Immediately mark table AVAILABLE in local state and persisted storage
      const updated = tables.map((t) =>
        t.id === table.id || t.tableNumber.toLowerCase() === table.tableNumber.toLowerCase()
          ? {
              ...t,
              status: 'AVAILABLE' as const,
              currentOrderId: undefined,
              orderNumber: undefined,
              currentTotal: 0,
              amountPaid: 0,
              amountDue: 0,
            }
          : t
      );
      setTables(updated);
      saveTables(updated);

      // 3. Disassociate and complete the order for this table locally so it does not linger as active
      setAllOrders((prev) =>
        prev.map((o) =>
          (o.tableId === targetId || o.tableId === table.id || o.tableNumber === table.tableNumber || o.customerNotes?.includes(`Table: ${table.tableNumber}`))
            ? { ...o, status: 'COMPLETED' }
            : o
        )
      );

      // 4. Clear current active dine-in table if it matches the closed table
      if (selectedTableNumber.toLowerCase() === table.tableNumber.toLowerCase()) {
        setSelectedTableNumber('');
        setRunningOrder(null);
      }

      // 5. Refresh live state from backend
      await Promise.all([loadTables(), loadAllOrders()]);
      setOrderSuccessMessage(`Table ${table.tableNumber} is now Available.`);
      setTimeout(() => setOrderSuccessMessage(null), 4000);
    } catch (err: unknown) {
      throw new Error(err instanceof Error ? err.message : 'Failed to close table');
    }
  };

  const handleCancelBill = async (billId: string, reason: string) => {
    try {
      await posApiClient.cancelBill(billId, reason);
      if (checkoutOrder) {
        try {
          await posApiClient.updateOrderStatus(checkoutOrder.id, 'CANCELLED', reason);
        } catch {
          // ignore non-blocking
        }
      }
      if (checkoutTable) {
        await handleCloseTable(checkoutTable, `Bill Cancelled: ${reason}`);
      } else {
        await Promise.all([loadTables(), loadAllOrders()]);
      }
      setOrderSuccessMessage(`Bill cancelled successfully. Table is now Available.`);
      setTimeout(() => setOrderSuccessMessage(null), 4000);
    } catch (err: unknown) {
      throw new Error(err instanceof Error ? err.message : 'Failed to cancel bill');
    }
  };

  const handleOpenCheckout = async (targetTable?: RestaurantTable | null, targetOrder?: Order | null) => {
    // If Dine-in: if there are unsent items in cart, send them as KOT first so kitchen & bill have all items
    if (orderType === 'DINE_IN' && cartItems.length > 0) {
      await handleConfirmOrder();
    }

    let orderToCheckout = targetOrder || null;
    const activeTbl =
      targetTable ||
      (orderToCheckout?.table ? orderToCheckout.table : null) ||
      tables.find((t) => t.tableNumber.toLowerCase() === selectedTableNumber.toLowerCase()) ||
      null;
    setCheckoutTable(activeTbl);

    if (!orderToCheckout) {
      if (activeTbl && activeTbl.currentOrderId) {
        try {
          orderToCheckout = await posApiClient.getOrderById(activeTbl.currentOrderId);
        } catch {
          orderToCheckout = runningOrder;
        }
      } else {
        orderToCheckout = runningOrder;
      }
    }
    setCheckoutOrder(orderToCheckout);
    setIsCheckoutOpen(true);
  };

  const handlePaymentSettled = async () => {
    await Promise.all([loadTables(), loadAllOrders()]);
    if (checkoutOrder) {
      try {
        const refreshedOrder = await posApiClient.getOrderById(checkoutOrder.id);
        setCheckoutOrder(refreshedOrder);
        if (runningOrder && runningOrder.id === refreshedOrder.id) {
          setRunningOrder(refreshedOrder);
        }
      } catch {
        // ignore
      }
    }
  };


  const handleSelectRunningTable = async (table: RestaurantTable) => {
    setSelectedTableNumber(table.tableNumber);
    setOrderType('DINE_IN');
    setCartItems([]);
    if (table.currentOrderId) {
      try {
        const order = await posApiClient.getOrderById(table.currentOrderId);
        setRunningOrder(order);
        setOrderSuccessMessage(`Loaded Table ${table.tableNumber} (Order #${order.orderNumber}).`);
        setTimeout(() => setOrderSuccessMessage(null), 3000);
      } catch {
        setRunningOrder(null);
      }
    } else if (table.status && table.status !== 'AVAILABLE') {
      // Find active order from allOrders matching this occupied table
      const activeForTable = allOrders.find(
        (o) =>
          o.orderType === 'DINE_IN' &&
          o.status !== 'COMPLETED' &&
          o.status !== 'CANCELLED' &&
          (o.tableId === table.id ||
            o.tableNumber === table.tableNumber ||
            o.customerNotes?.includes(`Table: ${table.tableNumber}`))
      );
      if (activeForTable) {
        setRunningOrder(activeForTable);
        setOrderSuccessMessage(`Loaded Table ${table.tableNumber} (Order #${activeForTable.orderNumber}).`);
        setTimeout(() => setOrderSuccessMessage(null), 3000);
      } else {
        setRunningOrder(null);
      }
    } else {
      setRunningOrder(null);
    }
  };

  // Reset the register for the next sale
  const handleNewOrder = () => {
    if (isSubmitting || retailBusy || isCheckoutOpen) return;
    if (!retailInvoice && cartItems.length > 0 && !window.confirm('Discard the current bill and start a new one?')) return;
    setActiveNav('new-order');
    setIsSidebarOpen(false);
    setOrderType('COUNTER');
    setManualBarcodeCode('');
    setSelectedTableNumber('');
    setRunningOrder(null);
    handleClearCart();
    setSearchQuery('');
    setItemSearchOpen(false);
    setLastScan(null);
    setRetailInvoice('');
    setRetailSaleSequence((sequence) => sequence + 1);
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#register-barcode')?.focus());
    setOrderSuccessMessage(null);
    setApiError(null);
  };

  // Global POS Terminal Keyboard Shortcuts (F2: New Bill, F4: Focus Scan)
  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isSidebarOpen) {
        setIsSidebarOpen(false);
        document.querySelector<HTMLButtonElement>('.header-hamburger-btn')?.focus();
        return;
      }
      if (e.defaultPrevented || isLoginModalOpen || retailBusy || isCheckoutOpen || activeModalProduct) return;
      if (e.key === 'F2') {
        e.preventDefault();
        handleNewOrder();
      } else if (e.key === 'F4') {
        e.preventDefault();
        const input = document.querySelector('.hero-scanner-input') as HTMLInputElement | null;
        if (input) {
          input.focus();
          input.select();
        }
      }
    };
    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
  });

  // Handler: Send KOT to Kitchen without collecting payment (Requirement 2)
  // Keeps all items under the same running table visit & bill, allows staff to add more items later!
  const handleConfirmOrder = async () => {
    if (cartItems.length === 0) return;
    setIsSubmitting(true);
    setApiError(null);

    const outletId = posApiClient.getConfig().outletId || '00000000-0000-0000-0000-000000000000';
    const idempotencyKey = `POS-KOT-${Date.now()}-${Math.random().toString(36).substring(2, 9).toUpperCase()}`;

    // Flow A: Add items to an existing running table order
    if (runningOrder) {
      try {
        const updated = await posApiClient.addOrderItems(runningOrder.id, {
          idempotencyKey,
          items: cartItems.map((item) => ({
            productId: item.product.id,
            variantId: item.selectedVariant?.id,
            addOnIds: item.selectedAddOns.map((a) => a.id),
            quantity: item.quantity,
            itemNotes: item.itemNotes.trim() !== '' ? item.itemNotes : undefined,
          })),
        });

        // Dedicated KOT Print (strictly kitchen items, NO prices)
        printKOT({
          orderNumber: updated.orderNumber,
          orderType: 'DINE_IN',
          tableNumber: selectedTableNumber,
          items: cartItems.map((it) => ({
            name: it.product.name,
            variantName: it.selectedVariant?.name,
            addOns: it.selectedAddOns.map((a) => a.name),
            quantity: it.quantity,
            notes: it.itemNotes.trim() !== '' ? it.itemNotes : undefined,
          })),
          customerNotes,
        });

        setOrderSuccessMessage(`KOT sent to kitchen for Table ${selectedTableNumber}! (Order #${updated.orderNumber})`);
        setIsReviewOpen(false);
        setRunningOrder(updated);
        setCartItems([]);
        setCustomerNotes('');
        setBackendCalculation(null);

        if (selectedTableNumber) {
          const updatedTbls = tables.map((t) =>
            t.tableNumber.toLowerCase() === selectedTableNumber.toLowerCase()
              ? {
                  ...t,
                  status: 'RUNNING' as const,
                  currentOrderId: updated.id,
                  orderNumber: updated.orderNumber,
                  currentTotal: updated.totalAmount,
                  amountDue: updated.totalAmount,
                }
              : t
          );
          setTables(updatedTbls);
          saveTables(updatedTbls);
        }

        await Promise.all([loadTables(), loadAllOrders()]);
        setTimeout(() => setOrderSuccessMessage(null), 5000);
      } catch (err: unknown) {
        setApiError(err instanceof Error ? err.message : 'Failed to send KOT to kitchen');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Flow B: Start new order for Dine-in Table (or fallback)
    let finalNotes: string | undefined = customerNotes.trim() !== '' ? customerNotes.trim() : undefined;
    if (orderType === 'DINE_IN' && selectedTableNumber) {
      const tableTag = `[Table: ${selectedTableNumber}]`;
      if (!finalNotes) {
        finalNotes = tableTag;
      } else if (!finalNotes.includes(tableTag)) {
        finalNotes = `${tableTag} ${finalNotes}`;
      }
    }

    const matchedTable = tables.find((t) => t.tableNumber.toLowerCase() === selectedTableNumber.toLowerCase());
    const validTableId = matchedTable && !matchedTable.id.startsWith('tbl-') ? matchedTable.id : undefined;

    const orderPayload: CreateOrderRequest = {
      outletId,
      orderType,
      idempotencyKey,
      tableId: orderType === 'DINE_IN' ? validTableId : undefined,
      tableNumber: orderType === 'DINE_IN' && selectedTableNumber ? selectedTableNumber : undefined,
      customerNotes: finalNotes,
      items: cartItems.map((item) => ({
        productId: item.product.id,
        variantId: item.selectedVariant?.id,
        addOnIds: item.selectedAddOns.map((a) => a.id),
        quantity: item.quantity,
        itemNotes: item.itemNotes.trim() !== '' ? item.itemNotes : undefined,
      })),
    };

    try {
      const createdOrder = await posApiClient.createOrder(orderPayload);

      // Dedicated KOT Print
      printKOT({
        orderNumber: createdOrder.orderNumber,
        orderType,
        tableNumber: selectedTableNumber,
        items: cartItems.map((it) => ({
          name: it.product.name,
          variantName: it.selectedVariant?.name,
          addOns: it.selectedAddOns.map((a) => a.name),
          quantity: it.quantity,
          notes: it.itemNotes.trim() !== '' ? it.itemNotes : undefined,
        })),
        customerNotes,
      });

      setOrderSuccessMessage(
        `Order #${createdOrder.orderNumber} placed! Total: ₹${createdOrder.totalAmount.toFixed(2)} (KOT sent to kitchen for Table ${selectedTableNumber})`
      );
      setIsReviewOpen(false);
      setCartItems([]);
      setCustomerNotes('');
      setBackendCalculation(null);

      if (orderType === 'DINE_IN' && selectedTableNumber) {
        setRunningOrder(createdOrder);
        const updatedTables = tables.map((t) =>
          t.tableNumber.toLowerCase() === selectedTableNumber.toLowerCase()
            ? {
                ...t,
                status: 'RUNNING' as const,
                currentOrderId: createdOrder.id,
                orderNumber: createdOrder.orderNumber,
                currentTotal: createdOrder.totalAmount,
                amountDue: createdOrder.totalAmount,
                amountPaid: 0,
              }
            : t
        );
        setTables(updatedTables);
        saveTables(updatedTables);
      } else {
        setRunningOrder(null);
      }

      await Promise.all([loadTables(), loadAllOrders()]);
      setTimeout(() => setOrderSuccessMessage(null), 5000);
    } catch {
      // Offline fallback: Generate local order & proceed with KOT print
      const localOrderNum = `ORD-${Date.now().toString().slice(-4)}`;
      const subtotal = cartItems.reduce((acc, it) => acc + it.lineTotal, 0);
      const taxAmount = subtotal * 0.05;
      const totalAmount = subtotal + taxAmount;

      const localOrder: Order = {
        id: `local-ord-${Date.now()}`,
        orderNumber: localOrderNum,
        orderType,
        status: 'CONFIRMED',
        subtotal,
        taxableAmount: subtotal,
        taxAmount,
        discountAmount: 0,
        totalAmount,
        createdAt: new Date().toISOString(),
        items: cartItems.map((it, idx) => ({
          id: `item-${Date.now()}-${idx}`,
          productId: it.product.id,
          productNameSnapshot: it.product.name,
          variantNameSnapshot: it.selectedVariant?.name,
          unitPriceSnapshot: it.unitPrice,
          quantity: it.quantity,
          lineTotalSnapshot: it.lineTotal,
          itemNotes: it.itemNotes,
        })),
      };

      // Always print physical KOT
      printKOT({
        orderNumber: localOrderNum,
        orderType,
        tableNumber: selectedTableNumber,
        items: cartItems.map((it) => ({
          name: it.product.name,
          variantName: it.selectedVariant?.name,
          addOns: it.selectedAddOns.map((a) => a.name),
          quantity: it.quantity,
          notes: it.itemNotes.trim() !== '' ? it.itemNotes : undefined,
        })),
        customerNotes,
      });

      setOrderSuccessMessage(`KOT #${localOrderNum} generated & printed for Table ${selectedTableNumber}!`);
      setIsReviewOpen(false);
      setCartItems([]);
      setCustomerNotes('');
      setBackendCalculation(null);

      if (orderType === 'DINE_IN' && selectedTableNumber) {
        setRunningOrder(localOrder);
        const updatedTables = tables.map((t) =>
          t.tableNumber.toLowerCase() === selectedTableNumber.toLowerCase()
            ? {
                ...t,
                status: 'RUNNING' as const,
                currentOrderId: localOrder.id,
                orderNumber: localOrder.orderNumber,
                currentTotal: localOrder.totalAmount,
                amountDue: localOrder.totalAmount,
                amountPaid: 0,
              }
            : t
        );
        setTables(updatedTables);
        saveTables(updatedTables);
      }
      setTimeout(() => setOrderSuccessMessage(null), 5000);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handler: Takeaway / Counter payment-first success
  const handleTakeawayPaymentSuccess = async (createdOrder: Order, paymentMethod: PaymentMethod, amount: number) => {
    setOrderSuccessMessage(`Payment of ₹${amount.toFixed(2)} received via ${paymentMethod}! Order #${createdOrder.orderNumber} sent to kitchen.`);
    setCartItems([]);
    setCustomerNotes('');
    setBackendCalculation(null);
    setIsCheckoutOpen(false);
    setCheckoutOrder(null);
    setCheckoutTable(null);
    await Promise.all([loadTables(), loadAllOrders()]);
    setTimeout(() => setOrderSuccessMessage(null), 5000);
  };

  // Toggle Fullscreen helper
  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  if (currentPath === '/admin') {
    return <AdminLayout />;
  }

  if (currentPath === '/kitchen') {
    return (
      <KitchenDisplay
        onBackToPos={() => {
          window.history.pushState({}, '', '/');
          setCurrentPath('/');
        }}
      />
    );
  }

  if (currentPath.startsWith('/bill') || currentPath.startsWith('/invoice')) {
    return (
      <DigitalBillView
        onBackToPos={() => {
          window.history.pushState({}, '', '/');
          setCurrentPath('/');
        }}
      />
    );
  }

  // Dedicated Mobile Handheld Barcode Scanner App View
  const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const isMobileScannerMode =
    (searchParams && searchParams.get('mode') === 'mobile-scanner') ||
    currentPath === '/scanner' ||
    currentPath === '/mobile-scanner';

  if (isMobileScannerMode) {
    return (
      <MobileScannerApp
        products={products}
        onExit={() => {
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('mode');
            window.location.href = url.pathname;
          }
        }}
      />
    );
  }

  if (!authUser) {
    return (
      <AuthLoginScreen
        connectivity={connectivity}
        sessionMessage={sessionMessage}
        onLoginSuccess={(user) => {
          setAuthUser(user);
          setSessionMessage(null);
          void loadCatalog();
          void loadAllOrders();
        }}
      />
    );
  }

  return (
    <div className="pos-app-layout">
      {/* Off-canvas Backdrop for Collapsible Sidebar on smaller screens */}
      {isSidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setIsSidebarOpen(false)}
          aria-label="Close navigation menu backdrop"
        />
      )}

      <header className="pos-ref-top-header">
        {/* Left: Brand Logo & Hamburger */}
        <div className="pos-header-left">
          <button
            type="button"
            className={`header-hamburger-btn ${isSidebarOpen ? 'active' : ''}`}
            onClick={() => setIsSidebarOpen((prev) => !prev)}
            title={isSidebarOpen ? 'Close Navigation Menu' : 'Open Navigation Menu'}
            aria-label="Toggle navigation menu"
            aria-expanded={isSidebarOpen}
            aria-controls="register-navigation"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="3" y1="12" x2="21" y2="12"></line>
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="3" y1="18" x2="21" y2="18"></line>
            </svg>
          </button>

          <img
            src="./krunnex-pos-logo.png"
            alt="Krunnex POS"
            className="header-brand-logo"
          />
          <nav className="register-header-nav" aria-label="Register views">
            <button type="button" aria-current={activeNav === 'new-order' ? 'page' : undefined} onClick={() => {
              if (activeNav === 'admin') void loadCatalog();
              setActiveNav('new-order');
            }}>Register</button>
            <button type="button" aria-current={activeNav === 'running-orders' ? 'page' : undefined} onClick={() => {
              setActiveNav('running-orders');
              void loadAllOrders();
            }}>Invoices</button>
            <button type="button" aria-current={activeNav === 'stock' ? 'page' : undefined} onClick={() => {
              void loadCatalog();
              setActiveNav('stock');
            }}>Stock List</button>
          </nav>
        </div>

        <div className="pos-header-right-actions">
          <span
            className={`header-online-pill ${
              connectivity === 'OFFLINE'
                ? 'is-offline'
                : connectivity === 'RECONNECTING'
                  ? 'is-reconnecting'
                  : 'is-online'
            }`}
            title={
              connectivity === 'ONLINE'
                ? 'Connected to live server & database'
                : connectivity === 'RECONNECTING'
                  ? 'Internet restored — verifying server connection'
                  : 'No internet or server unreachable'
            }
          >
            <span className="header-online-dot" aria-hidden="true" />
            <span>
              {connectivity === 'ONLINE'
                ? 'Online'
                : connectivity === 'RECONNECTING'
                  ? 'Reconnecting...'
                  : 'Offline'}
            </span>
          </span>
          {typeof window !== 'undefined' &&
            Boolean((window as unknown as { desktopPos?: { isDesktop?: boolean } }).desktopPos?.isDesktop) && (
              <button
                type="button"
                className="header-online-pill"
                style={{
                  cursor: 'pointer',
                  background:
                    desktopUpdate.status === 'ready'
                      ? '#dcfce7'
                      : desktopUpdate.status === 'downloading' || desktopSync.state === 'SYNCING'
                        ? '#fef3c7'
                        : '#eff6ff',
                  color:
                    desktopUpdate.status === 'ready'
                      ? '#166534'
                      : desktopUpdate.status === 'downloading' || desktopSync.state === 'SYNCING'
                        ? '#92400e'
                        : '#1d4ed8',
                  borderColor:
                    desktopUpdate.status === 'ready'
                      ? '#86efac'
                      : desktopUpdate.status === 'downloading' || desktopSync.state === 'SYNCING'
                        ? '#fde68a'
                        : '#bfdbfe',
                }}
                title="Sync live backend catalog & check for Desktop app updates"
                onClick={() => {
                  const bridge = (window as unknown as {
                    desktopPos?: {
                      installUpdate?: () => void;
                      checkForUpdates?: () => Promise<unknown>;
                      triggerSync?: () => Promise<unknown>;
                    };
                  }).desktopPos;
                  if (desktopUpdate.status === 'ready') {
                    bridge?.installUpdate?.();
                  } else {
                    void bridge?.triggerSync?.();
                    void bridge?.checkForUpdates?.();
                    void loadCatalog();
                    void loadAllOrders();
                  }
                }}
              >
                <span>
                  {desktopUpdate.status === 'ready'
                    ? `↻ Restart to Update${desktopUpdate.version ? ` (v${desktopUpdate.version})` : ''}`
                    : desktopUpdate.status === 'downloading'
                      ? `↓ Updating ${desktopUpdate.percent ?? 0}%`
                      : desktopUpdate.status === 'checking'
                        ? '↻ Checking Updates...'
                        : desktopSync.state === 'SYNCING'
                          ? `↻ Syncing${desktopSync.pendingCount > 0 ? ` (${desktopSync.pendingCount})` : '...'}`
                          : desktopSync.pendingCount > 0
                            ? `↻ Sync (${desktopSync.pendingCount})`
                            : desktopUpdate.status === 'up-to-date'
                              ? '✓ Up to date'
                              : '↻ Sync & Update'}
                </span>
              </button>
            )}
          <button type="button" className="header-ref-new-order-btn" onClick={handleNewOrder} disabled={retailBusy} aria-keyshortcuts="F2" title="New Sale (F2)">
            <IconPlus size={15} />
            <span>New sale</span>
          </button>
          {authUser ? (
            <button
              type="button"
              className="header-user-chip"
              onClick={() => setActiveNav(authUser.role === 'admin' ? 'admin' : 'new-order')}
              title={authUser.role === 'admin' ? 'Open Store Admin' : authUser.name}
            >
              <span className="header-user-avatar">
                {authUser.name
                  .split(' ')
                  .map((w) => w[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </span>
              <span className="header-user-meta">
                <strong className="cashier-session">{authUser.name}</strong>
                <small>{authUser.role === 'admin' ? 'Admin' : 'Cashier'}</small>
              </span>
            </button>
          ) : (
            <button type="button" className="header-user-chip register-sign-in" onClick={() => setIsLoginModalOpen(true)}>
              <span className="header-user-avatar">SA</span>
              <span className="header-user-meta">
                <strong>Sign in</strong>
                <small>Cashier</small>
              </span>
            </button>
          )}
        </div>
      </header>

      {connectivity === 'OFFLINE' && (
        <div
          role="status"
          style={{
            background: '#fef2f2',
            color: '#991b1b',
            borderBottom: '1px solid #fecaca',
            padding: '6px 16px',
            fontSize: '0.82rem',
            fontWeight: 600,
            textAlign: 'center',
          }}
        >
          Internet or server connection lost — showing cached view. Live catalog &amp; billing will resume automatically when back online.
        </div>
      )}

      {/* MAIN CONTAINER: LEFT SIDEBAR + CENTER (CATALOG/TABLES) + RIGHT CART */}
      <div className="pos-ref-main-container">
        {/* 1. LEFT NAVIGATION SIDEBAR (Boutique Retail Navigation + Collections) */}
        <aside
          className={`pos-sidebar ${isSidebarOpen ? 'open' : ''}`}
          aria-label="Register navigation"
          id="register-navigation"
        >
          {/* Close Button for mobile / drawer */}
          <div className="sidebar-mobile-header">
            <button
              type="button"
              className="sidebar-close-btn"
              onClick={() => setIsSidebarOpen(false)}
              title="Close Menu"
              aria-label="Close navigation menu"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>

          {/* Quick Counter Modes */}
          <div className="sidebar-system-nav" style={{ paddingTop: '8px' }}>
            <button
              type="button"
              className={`sidebar-nav-btn ${activeNav === 'new-order' ? 'active' : ''}`}
              aria-current={activeNav === 'new-order' ? 'page' : undefined}
              onClick={() => {
                if (activeNav === 'admin') void loadCatalog();
                setActiveNav('new-order');
                setIsSidebarOpen(false);
              }}
            >
              <span className="sidebar-nav-icon"><IconShoppingBag size={17} /></span>
              <span className="sidebar-nav-label">Register</span>
            </button>

            <button
              type="button"
              className={`sidebar-nav-btn ${activeNav === 'running-orders' ? 'active' : ''}`}
              onClick={() => {
                setActiveNav('running-orders');
                loadAllOrders();
                setIsSidebarOpen(false);
              }}
              aria-current={activeNav === 'running-orders' ? 'page' : undefined}
              title="View Today's Invoices"
            >
              <span className="sidebar-nav-icon"><IconOrders size={17} /></span>
              <span className="sidebar-nav-label">Invoices</span>
              {runningOrdersCount > 0 && (
                <span className="sidebar-count-badge">{runningOrdersCount}</span>
              )}
            </button>

            <button
              type="button"
              className="sidebar-nav-btn"
              onClick={() => {
                setIsDailyReportOpen(true);
                setIsSidebarOpen(false);
              }}
              title="Day-End Z-Report & GST Summary"
            >
              <span className="sidebar-nav-icon"><IconReports size={17} /></span>
              <span className="sidebar-nav-label">Daily Sales (Z)</span>
            </button>

            <button
              type="button"
              className="sidebar-nav-btn"
              onClick={async () => {
                if (cartItems.length > 0 && posApiClient.getToken()) {
                  const label = window.prompt('Park current cart as (Customer / Note):', 'Walk-in Customer');
                  if (label !== null) {
                    try {
                      await posApiClient.holdBill({ label: label.trim() || 'Held Bill', items: cartItems });
                      handleClearCart();
                      setOrderSuccessMessage(`Bill parked as "${label.trim() || 'Held Bill'}"`);
                      setTimeout(() => setOrderSuccessMessage(null), 3000);
                    } catch (err) {
                      setApiError(err instanceof Error ? err.message : 'Failed to hold bill');
                    }
                  }
                }
                if (posApiClient.getToken()) {
                  posApiClient.getHeldBills().then(setHeldBills).catch(() => {});
                }
                setIsHoldModalOpen(true);
                setIsSidebarOpen(false);
              }}
              title="Hold / Park Current Bill or Resume Saved Bills"
            >
              <span className="sidebar-nav-icon">⏸</span>
              <span className="sidebar-nav-label">
                {cartItems.length > 0 ? 'Hold / Parked Bills' : `Parked Bills (${heldBills.length})`}
              </span>
            </button>

            <button
              type="button"
              className="sidebar-nav-btn"
              onClick={() => {
                setIsReturnsModalOpen(true);
                setIsSidebarOpen(false);
              }}
              title="Garment Returns & Size Exchanges"
            >
              <span className="sidebar-nav-icon"><IconSync size={17} /></span>
              <span className="sidebar-nav-label">Returns / Exchanges</span>
            </button>

            <button
              type="button"
              className="sidebar-nav-btn"
              onClick={() => {
                setIsBarcodeStudioOpen(true);
                setIsSidebarOpen(false);
              }}
              title="Print Thermal Barcode Stickers (50x25mm)"
            >
              <span className="sidebar-nav-icon"><IconTag size={17} /></span>
              <span className="sidebar-nav-label">Barcode Studio</span>
            </button>

            <button
              type="button"
              className={`sidebar-nav-btn ${activeNav === 'stock' ? 'active' : ''}`}
              onClick={() => {
                void loadCatalog();
                setActiveNav('stock');
                setIsSidebarOpen(false);
              }}
              aria-current={activeNav === 'stock' ? 'page' : undefined}
              title="Full Stock List (Available & Sold)"
            >
              <span className="sidebar-nav-icon"><IconShoppingBag size={17} /></span>
              <span className="sidebar-nav-label">Stock List</span>
            </button>

            <button
              type="button"
              className={`sidebar-nav-btn ${activeNav === 'admin' ? 'active' : ''}`}
              onClick={() => {
                setActiveNav('admin');
                setIsSidebarOpen(false);
              }}
              aria-current={activeNav === 'admin' ? 'page' : undefined}
              title="Inventory & Product Management"
            >
              <span className="sidebar-nav-icon"><IconSettings size={17} /></span>
              <span className="sidebar-nav-label">Inventory</span>
            </button>
          </div>

          <div className="sidebar-system-nav register-device-tools">
            <button type="button" className="sidebar-nav-btn" onClick={() => { setIsPrinterModalOpen(true); setIsSidebarOpen(false); }}>
              <IconPrinter size={17} /> Printer settings
            </button>
            <button type="button" className="sidebar-nav-btn" onClick={handleToggleFullscreen}>
              <IconSettings size={17} /> Fullscreen
            </button>
          </div>

          <div className="sidebar-bottom-action">
            <button
              type="button"
              className="sidebar-logout-ref-btn"
              onClick={() => {
                if (authUser) {
                  if (window.confirm('Do you want to log out of Krunnex POS?')) {
                    posApiClient.logout();
                    setAuthUser(null);
                    setProducts([]);
                    handleClearCart();
                    setRetailInvoice('');
                    setRetailSaleSequence((sequence) => sequence + 1);
                    setSelectedTableNumber('');
                    setIsSidebarOpen(false);
                  }
                } else {
                  setIsLoginModalOpen(true);
                  setIsSidebarOpen(false);
                }
              }}
            >
              <span className="logout-icon"><IconLogout size={17} /></span>
              <span>{authUser ? `Logout (${authUser.name.split(' ')[0]})` : 'Sign in'}</span>
            </button>
          </div>
        </aside>

        {/* 2. CENTER CONTENT (Admin OR Tracker OR Search + Products/Tables) */}
        {activeNav === 'admin' ? (
          <div className="pos-ref-center-content" style={{ padding: '20px', background: '#f8fafc', overflowY: 'auto' }}>
            <AdminLayout onBackToPos={() => { loadCatalog(); setActiveNav('new-order'); }} />
          </div>
        ) : activeNav === 'stock' ? (
          <div className="pos-ref-center-content" style={{ background: '#f8fafc', overflowY: 'auto' }}>
            <StockListView initialProducts={products} onBackToRegister={() => setActiveNav('new-order')} />
          </div>
        ) : activeNav === 'running-orders' ? (
          <div className="pos-ref-center-content running-orders-body">
            {authUser ? <RetailInvoicesView /> : <RunningOrdersView
              orders={allOrders}
              tables={tables}
              bills={bills}
              isLoading={isLoadingOrders}
              onRefresh={loadAllOrders}
              onOpenCheckout={(ord, tbl) => handleOpenCheckout(tbl, ord)}
              onSelectRunningTable={(tbl, ord) => {
                setSelectedTableNumber(tbl.tableNumber);
                setOrderType('DINE_IN');
                setRunningOrder(ord);
                setActiveNav('new-order');
              }}
              onCloseTable={handleCloseTable}
              onSwitchToNewOrder={handleNewOrder}
            />}
          </div>
        ) : (
          <>
            <main className="register-workspace krunnex-billing-workspace">
              <header className="register-workspace-heading krunnex-billing-header">
                <div>
                  <h1>Billing</h1>
                  <p className="krunnex-billing-sub">Scan barcode, search product or add items</p>
                </div>
                <div className="register-scan-actions krunnex-top-pills">
                  <button
                    type="button"
                    disabled={retailLocked || !cartItems.length}
                    onClick={async () => {
                      if (!cartItems.length) return;
                      const label = window.prompt('Hold Sale as (Customer / Note):', 'Walk-in Customer');
                      if (label === null) return;
                      if (posApiClient.getToken()) {
                        try {
                          await posApiClient.holdBill({ label: label.trim() || 'Held Sale', items: cartItems });
                          await posApiClient.getHeldBills().then(setHeldBills).catch(() => {});
                        } catch (err) {
                          setApiError(err instanceof Error ? err.message : 'Failed to hold sale');
                          return;
                        }
                      } else {
                        setHeldBills((prev) => [
                          { id: `local-${Date.now()}`, label: label.trim() || 'Held Sale', itemsJson: cartItems, createdAt: new Date().toISOString() },
                          ...prev,
                        ]);
                      }
                      handleClearCart();
                      setOrderSuccessMessage(`Held sale "${label.trim() || 'Held Sale'}"`);
                      setTimeout(() => setOrderSuccessMessage(null), 2500);
                    }}
                  >
                    ⏸ Hold Sale
                  </button>
                  <button
                    type="button"
                    disabled={retailLocked}
                    onClick={() => {
                      if (posApiClient.getToken()) {
                        posApiClient.getHeldBills().then(setHeldBills).catch(() => {});
                      }
                      setIsHoldModalOpen(true);
                    }}
                  >
                    ↻ Recall Sale{heldBills.length > 0 ? ` (${heldBills.length})` : ''}
                  </button>
                  <button type="button" disabled={retailLocked} onClick={handleNewOrder}>
                    📄 New Bill
                  </button>
                  <button type="button" disabled={retailLocked} onClick={() => setIsCameraModalOpen(true)}><IconCamera size={16} /> Camera Scan</button>
                  <button type="button" disabled={retailLocked} onClick={() => setIsMobilePairModalOpen(true)}><IconPhone size={16} /> Pair phone</button>
                </div>
              </header>

              <div className="register-toolbar register-scan-first krunnex-scan-bar">
                <form className="register-field" style={{ flex: 1 }} onSubmit={(event) => {
                  event.preventDefault();
                  if (!manualBarcodeCode.trim()) return;
                  handleBarcodeDetected(manualBarcodeCode);
                  setManualBarcodeCode('');
                  event.currentTarget.querySelector('input')?.focus();
                }}>
                  <label htmlFor="register-barcode" className="register-sr-only">Scan or enter barcode</label>
                  <div className="register-scan-controls">
                    <div className="register-input-shell krunnex-purple-input">
                      <IconBarcode size={19} />
                      <input id="register-barcode" className="hero-scanner-input" value={manualBarcodeCode}
                        onChange={(event) => setManualBarcodeCode(event.target.value)} placeholder="Scan barcode or search by name, SKU (F4)"
                        autoComplete="off" aria-keyshortcuts="F4" disabled={retailLocked} />
                      <kbd>F4</kbd>
                    </div>
                    <button type="submit" className="register-primary krunnex-purple-btn" disabled={retailLocked || !manualBarcodeCode.trim() || !products.length}>Add</button>
                  </div>
                </form>
                <button type="button" className="register-clear-bill" disabled={retailLocked}
                  aria-expanded={itemSearchOpen && !retailLocked} aria-controls="register-item-search"
                  onClick={() => setItemSearchOpen((open) => !open)}>Find item</button>
              </div>

              {/* Category Filter Pills */}
              <div className="krunnex-cat-pills" role="tablist" aria-label="Product categories">
                <button
                  type="button"
                  className={`krunnex-cat-pill ${selectedCategoryId === 'cat-all' ? 'active' : ''}`}
                  onClick={() => setSelectedCategoryId('cat-all')}
                >
                  All
                </button>
                {categories.filter((c) => c.id !== 'cat-all').map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`krunnex-cat-pill ${selectedCategoryId === cat.id ? 'active' : ''}`}
                    onClick={() => setSelectedCategoryId(cat.id)}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>

              {/* Quick-Pick Strip when a specific Category Pill is selected */}
              {selectedCategoryId !== 'cat-all' && !retailLocked && (
                <div className="krunnex-quick-strip">
                  {products
                    .filter((p) => p.isActive && (p.category?.id === selectedCategoryId || p.subcategory?.id === selectedCategoryId) && (!p.variants?.length || p.variants.some((v) => (v.currentStock ?? 1) > 0)))
                    .slice(0, 10)
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="krunnex-quick-chip"
                        onClick={() => {
                          if (p.variants.length > 1) {
                            setActiveModalProduct(p);
                          } else {
                            const v = p.variants[0];
                            handleAddToCart({
                              product: p,
                              selectedVariant: v,
                              selectedAddOns: [],
                              quantity: 1,
                              itemNotes: '',
                              unitPrice: v?.price ?? p.basePrice,
                              mrp: v?.mrp ?? p.mrp,
                            });
                          }
                        }}
                      >
                        <strong>{p.name}</strong>
                        <span>₹{(p.variants[0]?.price ?? p.basePrice).toFixed(0)}</span>
                      </button>
                    ))}
                </div>
              )}

              {catalogError && (
                <div className="register-catalog-notice" role="status">
                  <span>{catalogError}</span>
                  <button type="button" className="register-clear-bill" onClick={loadCatalog}>Reload items</button>
                </div>
              )}
              {isLoading && <p className="register-catalog-notice" role="status">Loading barcode records…</p>}
              {itemSearchOpen && !retailLocked && (
                <section id="register-item-search" className="register-item-search" aria-label="Find item">
                  <label htmlFor="register-query">Search products</label>
                  <input id="register-query" type="search" placeholder="Name, SKU or barcode" value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)} autoFocus />
                  {searchQuery.trim() && (filteredProducts.length ? (
                    <div className="register-search-results">
                      {filteredProducts.map((product) => (
                        <button type="button" key={product.id} aria-label={`Select ${product.name}`}
                          onClick={() => setActiveModalProduct(product)}>{product.name}{product.sku && <small>{product.sku}</small>}</button>
                      ))}
                    </div>
                  ) : <p>No matching products.</p>)}
                </section>
              )}

              <CartPanel
                items={cartItems}
                runningOrder={runningOrder}
                onUpdateQuantity={handleUpdateQuantity}
                onRemoveItem={handleRemoveItem}
                onClearCart={() => {
                  handleNewOrder();
                }}
                isRetail={orderType !== 'DINE_IN'}
                locked={retailLocked}
                lastScan={lastScan}
                backendCalculation={backendCalculation}
                onOpenCheckout={() => void handleOpenCheckout()}
              />

              {/* Bottom Dark-Navy Shortcut & Live Summary Bar */}
              <footer className="krunnex-bottom-bar" aria-label="Billing shortcuts and summary">
                <div className="krunnex-bottom-actions">
                  <button type="button" disabled={retailLocked || !cartItems.length} onClick={handleNewOrder}>🗑 Clear (Del)</button>
                  <button type="button" disabled={retailLocked} onClick={() => setIsReturnsModalOpen(true)}>↩ Return (F10)</button>
                  <button type="button" onClick={() => setIsDailyReportOpen(true)}>📊 Daily Z-Report</button>
                  <button type="button" onClick={() => setIsPrinterModalOpen(true)}>🖨 Printer</button>
                </div>
                <div className="krunnex-bottom-stats">
                  <span>Items: <strong>{cartItems.length}</strong></span>
                  <span>|</span>
                  <span>Qty: <strong>{cartItems.reduce((s, i) => s + i.quantity, 0)}</strong></span>
                  <span>|</span>
                  <span>Amount: <strong>₹{cartItems.reduce((s, i) => s + i.lineTotal, 0).toFixed(2)}</strong></span>
                </div>
              </footer>
            </main>

        </>
      )}
      {activeNav === 'new-order' && orderType !== 'DINE_IN' && (
        <aside className="register-payment-column">
          <RetailCheckoutPanel key={retailSaleSequence} cartItems={cartItems}
            onSignIn={() => setIsLoginModalOpen(true)}
            onBusyChange={setRetailBusy}
            onCheckoutSuccess={(invoiceNumber) => {
              setRetailInvoice(invoiceNumber);
              setApiError(null);
              setOrderSuccessMessage(null);
              void loadAllOrders();
              void loadCatalog();
            }}
            onNextSale={handleNewOrder}
          />
        </aside>
      )}
    </div>

      {(apiError || orderSuccessMessage || (catalogError && products.length > 0)) && (
        <div className={`register-feedback ${apiError || catalogError ? 'register-feedback-warning' : ''}`}
          role={apiError ? 'alert' : 'status'}>
          {apiError || (catalogError && products.length > 0 ? catalogError : orderSuccessMessage)}
          <button type="button" aria-label="Dismiss notification" onClick={() => {
            setApiError(null);
            setOrderSuccessMessage(null);
            if (products.length > 0) setCatalogError('');
          }}>×</button>
        </div>
      )}

      {/* Table Selector / Manager Modal */}
      <TableSelectorModal
        isOpen={isTableModalOpen}
        onClose={() => setIsTableModalOpen(false)}
        tables={tables}
        selectedTableNumber={selectedTableNumber}
        onSelectTable={(tblNum) => {
          setSelectedTableNumber(tblNum);
          setRunningOrder(null);
          if (tblNum && orderType !== 'DINE_IN') {
            setOrderType('DINE_IN');
          }
        }}
        onSelectRunningTable={handleSelectRunningTable}
        onCloseTable={handleCloseTable}
        onAddTable={handleAddTable}
        onDeleteTable={handleDeleteTable}
        onRefresh={loadTables}
        onOpenCheckout={(tbl) => handleOpenCheckout(tbl)}
      />

      {/* Product Customization Modal */}
      {activeModalProduct && (
        <ProductModal
          product={orderType === 'DINE_IN' ? activeModalProduct : { ...activeModalProduct, addOns: [] }}
          requireVariantSelection={orderType !== 'DINE_IN'}
          isOpen={Boolean(activeModalProduct)}
          onClose={() => {
            setActiveModalProduct(null);
            requestAnimationFrame(() => document.querySelector<HTMLInputElement>(itemSearchOpen ? '#register-query' : '#register-barcode')?.focus());
          }}
          onAddToCart={handleAddToCart}
        />
      )}

      {/* Order Review Modal */}
      <OrderReviewModal
        isOpen={isReviewOpen}
        onClose={() => setIsReviewOpen(false)}
        onConfirmOrder={handleConfirmOrder}
        items={cartItems}
        orderType={orderType}
        customerNotes={customerNotes}
        calculation={backendCalculation}
        isSubmitting={isSubmitting}
      />

      {/* Table Checkout & Settlement Modal */}
      <TableCheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => {
          setIsCheckoutOpen(false);
          setCheckoutOrder(null);
          setCheckoutTable(null);
        }}
        order={checkoutOrder || runningOrder}
        table={
          checkoutTable ||
          tables.find((t) => t.tableNumber.toLowerCase() === selectedTableNumber.toLowerCase()) ||
          null
        }
        pendingCartItems={orderType !== 'DINE_IN' ? cartItems : undefined}
        pendingOrderType={orderType}
        pendingCustomerNotes={customerNotes}
        backendCalculation={backendCalculation}
        onTakeawayPaymentSuccess={handleTakeawayPaymentSuccess}
        onPaymentSettled={handlePaymentSettled}
        onCloseTable={handleCloseTable}
        onCancelBill={handleCancelBill}
      />

      {/* Hardware Printer & ESC/POS Settings Modal */}
      <PrinterSettingsModal
        isOpen={isPrinterModalOpen}
        onClose={() => setIsPrinterModalOpen(false)}
      />

      {/* Node.js Backend Login Modal */}
      <LoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        onLoginSuccess={(user) => {
          setProducts([]);
          setAuthUser(user);
          loadCatalog();
        }}
      />

      {/* Phone Camera Barcode Scanner Modal */}
      <CameraBarcodeScannerModal
        isOpen={isCameraModalOpen}
        onClose={() => setIsCameraModalOpen(false)}
        products={products}
        onBarcodeDetected={handleBarcodeDetected}
      />

      {/* Wireless Mobile Handheld Scanner Pairing Modal */}
      <MobileScannerPairModal
        isOpen={isMobilePairModalOpen}
        onClose={() => setIsMobilePairModalOpen(false)}
        lastScannedItem={lastMobileScannedItem}
      />

      {/* Barcode Studio & Thermal Label Printing Modal */}
      <BarcodeLabelModal
        isOpen={isBarcodeStudioOpen}
        onClose={() => setIsBarcodeStudioOpen(false)}
        products={products}
      />

      {/* Daily Sales Closing Z-Report Modal */}
      <DailyClosingReportModal
        isOpen={isDailyReportOpen}
        onClose={() => setIsDailyReportOpen(false)}
        orders={allOrders}
        bills={bills}
      />

      {/* Returns, Size Exchanges & Vendor Debit Notes Modal */}
      <ReturnsExchangesModal
        isOpen={isReturnsModalOpen}
        onClose={() => setIsReturnsModalOpen(false)}
        products={products}
      />

      {/* Hold / Parked Bills Drawer */}
      <HoldBillsModal
        isOpen={isHoldModalOpen}
        onClose={() => setIsHoldModalOpen(false)}
        heldBills={heldBills}
        onResumeBill={async (hb) => {
          setCartItems(Array.isArray(hb.itemsJson) ? hb.itemsJson : []);
          if (posApiClient.getToken()) {
            await posApiClient.deleteHeldBill(hb.id).catch(() => {});
            setHeldBills((prev) => prev.filter((x) => x.id !== hb.id));
          }
          setIsHoldModalOpen(false);
        }}
        onDeleteBill={async (id) => {
          if (posApiClient.getToken()) {
            await posApiClient.deleteHeldBill(id).catch(() => {});
          }
          setHeldBills((prev) => prev.filter((x) => x.id !== id));
        }}
      />
    </div>
  );
}

export default App;
