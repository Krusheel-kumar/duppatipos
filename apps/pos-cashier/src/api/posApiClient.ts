import type {
  Product,
  ProductCategory,
  CreateOrderRequest,
  Order,
  CalculationResponse,
  KitchenTicket,
  KitchenTicketItem,
  KitchenTicketStatus,
  PageResponse,
  Outlet,
  CategoryRequest,
  ProductRequest,
  AddOn,
  AddOnRequest,
  Bill,
  Payment,
  PaymentMethod,
  PaymentStatus,
  RestaurantTable,
  TableRequest,
  TableStatusUpdateRequest,
  AddOrderItemsRequest,
} from '../types/pos';

export class RetailInvoiceSaveError extends Error {
  readonly outcomeUncertain: boolean;

  constructor(message: string, outcomeUncertain: boolean) {
    super(message);
    this.outcomeUncertain = outcomeUncertain;
  }
}

export class BarcodeScanError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface RetailInvoiceSummary {
  id: string;
  invoiceNumber: string;
  customerName: string;
  totalAmount: number;
  status: string;
  createdAt: string;
}

export interface PosApiConfig {
  baseUrl: string;
  tenantId?: string;
  outletId?: string;
  authHeader?: string; // Basic auth or Bearer token
}

export class PosApiClient {
  private config: PosApiConfig;

  constructor(config?: Partial<PosApiConfig>) {
    const isDesktop =
      typeof window !== 'undefined' &&
      (window.location.protocol === 'file:' ||
        Boolean((window as unknown as { desktopPos?: { isDesktop?: boolean } }).desktopPos?.isDesktop));
    const envBaseUrl = (config?.baseUrl || import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080')
      .trim()
      .replace(/\/+$/, '');
    const rawBaseUrl =
      isDesktop && (!envBaseUrl || envBaseUrl.includes('localhost'))
        ? 'https://duppatipos.krunnex.in'
        : envBaseUrl;
    const normalizedBaseUrl = /^https?:\/\//i.test(rawBaseUrl) ? rawBaseUrl : `https://${rawBaseUrl}`;
    this.config = {
      baseUrl: normalizedBaseUrl,
      tenantId: config?.tenantId || import.meta.env.VITE_TENANT_ID || '11111111-1111-1111-1111-111111111111',
      outletId: config?.outletId || import.meta.env.VITE_OUTLET_ID || '22222222-2222-2222-2222-222222222222',
      authHeader: config?.authHeader || import.meta.env.VITE_AUTH_HEADER || 'Basic YWRtaW5Aa3J1bm5leC5jb206cGFzc3dvcmQxMjM=',
    };
  }

  public updateConfig(newConfig: Partial<PosApiConfig>) {
    this.config = { ...this.config, ...newConfig };
  }

  public getConfig(): PosApiConfig {
    return { ...this.config };
  }

  private getHeaders(includeJsonContentType = true): HeadersInit {
    const headers: Record<string, string> = {
      'Accept': 'application/json',
    };

    if (includeJsonContentType) {
      headers['Content-Type'] = 'application/json';
    }

    if (this.config.tenantId) {
      headers['X-Tenant-ID'] = this.config.tenantId;
    }

    const storedToken =
      typeof window !== 'undefined' ? window.localStorage.getItem('krunnex_pos_token') : null;
    if (storedToken) {
      headers['Authorization'] = `Bearer ${storedToken}`;
    } else if (this.config.authHeader) {
      headers['Authorization'] = this.config.authHeader;
    }

    return headers;
  }

  /**
   * Fetch active categories from backend: GET /api/v1/categories
   */
  public async getCategories(): Promise<ProductCategory[]> {
    try {
      const res = await fetch(`${this.config.baseUrl}/api/v1/categories`, {
        method: 'GET',
        headers: this.getHeaders(),
      });

      if (res.status === 401 && this.getToken()) {
        this.logout();
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('pos:session-expired'));
      }

      if (!res.ok) {
        throw new Error(`Failed to load categories: ${res.status} ${res.statusText}`);
      }

      return res.json();
    } catch (err) {
      const desktop = typeof window !== 'undefined' ? (window as unknown as { desktopPos?: { localGetCategories?: () => Promise<ProductCategory[]> } }).desktopPos : undefined;
      if (desktop?.localGetCategories) {
        const local = await desktop.localGetCategories();
        if (local.length > 0) return local;
      }
      throw err;
    }
  }

  /**
   * Fetch products from backend: GET /api/v1/products
   */
  public async getProducts(categoryId?: string): Promise<Product[]> {
    try {
      const url = new URL(`${this.config.baseUrl}/api/v1/products`);
      if (categoryId && categoryId !== 'cat-all') {
        url.searchParams.set('categoryId', categoryId);
      }

      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: this.getHeaders(),
      });

      if (res.status === 401 && this.getToken()) {
        this.logout();
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('pos:session-expired'));
      }

      if (!res.ok) {
        throw new Error(`Failed to load products: ${res.status} ${res.statusText}`);
      }

      return res.json();
    } catch (err) {
      const desktop = typeof window !== 'undefined' ? (window as unknown as { desktopPos?: { localGetProducts?: () => Promise<Product[]> } }).desktopPos : undefined;
      if (desktop?.localGetProducts) {
        const local = await desktop.localGetProducts();
        if (local.length > 0) {
          return categoryId && categoryId !== 'cat-all'
            ? local.filter((p) => p.category?.id === categoryId)
            : local;
        }
      }
      throw err;
    }
  }

  /**
   * Optional server-side pricing calculation: POST /api/v1/pricing/calculate
   */
  public async calculatePricing(items: { productId: string; variantId?: string; addOnIds: string[]; quantity: number }[]): Promise<CalculationResponse | null> {
    if (!this.config.outletId) return null;

    const res = await fetch(`${this.config.baseUrl}/api/v1/pricing/calculate`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({
        outletId: this.config.outletId,
        items,
      }),
    });

    if (!res.ok) {
      return null;
    }

    return res.json();
  }

  /**
   * Create order in backend: POST /api/v1/orders
   */
  public async createOrder(orderRequest: CreateOrderRequest): Promise<Order> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/orders`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(orderRequest),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const errorJson = await res.json();
        if (errorJson.error) {
          errorMsg = errorJson.error;
        } else if (errorJson.message) {
          errorMsg = errorJson.message;
        }
      } catch {
        // use default error message
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Get single order by ID: GET /api/v1/orders/{id}
   */
  public async getOrderById(orderId: string): Promise<Order> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/orders/${orderId}`, {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch order: ${res.status}`);
    }

    return res.json();
  }

  /**
   * List orders for an outlet: GET /api/v1/orders/outlet/{outletId}
   */
  public async getOrders(outletId?: string, status?: string): Promise<Order[]> {
    const targetOutletId = outletId || this.config.outletId;
    if (!targetOutletId) {
      throw new Error('Outlet ID is required to fetch orders');
    }
    const url = new URL(`${this.config.baseUrl}/api/v1/orders/outlet/${targetOutletId}`);
    if (status) {
      url.searchParams.set('status', status);
    }
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch orders: ${res.status}`);
    }
    return res.json();
  }

  /**
   * Update order status: PATCH /api/v1/orders/{id}/status
   */
  public async updateOrderStatus(orderId: string, status: string, cancellationReason?: string): Promise<Order> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify({ status, cancellationReason }),
    });
    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // default
      }
      throw new Error(errorMsg);
    }
    return res.json();
  }

  /**
   * Submit additional items to running order: POST /api/v1/orders/{id}/add-items
   */
  public async addOrderItems(orderId: string, req: AddOrderItemsRequest): Promise<Order> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/orders/${orderId}/add-items`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(req),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Update items on an existing running order: PUT /api/v1/orders/{id}/items
   */
  public async updateOrderItems(
    orderId: string,
    items: Array<{
      productId: string;
      variantId?: string;
      addOnIds?: string[];
      quantity: number;
      itemNotes?: string;
    }>
  ): Promise<Order> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/orders/${orderId}/items`, {
      method: 'PUT',
      headers: this.getHeaders(),
      body: JSON.stringify({ items }),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Fetch kitchen tickets for an outlet: GET /api/v1/kitchen-tickets/outlet/{outletId}
   */
  public async getKitchenTickets(
    outletId?: string,
    status?: KitchenTicketStatus,
    page = 0,
    size = 50
  ): Promise<PageResponse<KitchenTicket>> {
    const targetOutletId = outletId || this.config.outletId;
    if (!targetOutletId) {
      throw new Error('Outlet ID is required to fetch kitchen tickets');
    }

    const url = new URL(`${this.config.baseUrl}/api/v1/kitchen-tickets/outlet/${targetOutletId}`);
    url.searchParams.set('page', page.toString());
    url.searchParams.set('size', size.toString());
    if (status) {
      url.searchParams.set('status', status);
    }

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const errorJson = await res.json();
        if (errorJson.error) errorMsg = errorJson.error;
        else if (errorJson.message) errorMsg = errorJson.message;
      } catch {
        // use default error message
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Update ticket status: PATCH /api/v1/kitchen-tickets/{id}/status
   */
  public async updateKitchenTicketStatus(
    ticketId: string,
    status: KitchenTicketStatus,
    cancellationReason?: string
  ): Promise<KitchenTicket> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/kitchen-tickets/${ticketId}/status`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify({
        status,
        cancellationReason,
      }),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const errorJson = await res.json();
        if (errorJson.error) errorMsg = errorJson.error;
        else if (errorJson.message) errorMsg = errorJson.message;
      } catch {
        // use default error message
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Update item-level status: PATCH /api/v1/kitchen-tickets/items/{itemId}/status
   */
  public async updateKitchenTicketItemStatus(
    itemId: string,
    status: KitchenTicketStatus
  ): Promise<KitchenTicketItem> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/kitchen-tickets/items/${itemId}/status`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify({ status }),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const errorJson = await res.json();
        if (errorJson.error) errorMsg = errorJson.error;
        else if (errorJson.message) errorMsg = errorJson.message;
      } catch {
        // use default error message
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Fetch outlets: GET /api/v1/outlets
   */
  public async getOutlets(): Promise<Outlet[]> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/outlets`, {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      throw new Error(`Failed to load outlets: ${res.status} ${res.statusText}`);
    }

    return res.json();
  }

  /**
   * Create category: POST /api/v1/categories
   */
  public async createCategory(req: CategoryRequest): Promise<ProductCategory> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/categories`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(req),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // use default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  public async updateCategory(id: string, req: Partial<CategoryRequest>): Promise<ProductCategory> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/categories/${id}`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to update category: ${res.status}`);
    }
    return res.json();
  }

  /**
   * Soft-delete category: DELETE /api/v1/categories/{id}
   */
  public async deactivateCategory(id: string): Promise<ProductCategory> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/categories/${id}`, {
      method: 'DELETE',
      headers: this.getHeaders(false),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to delete category: ${res.status}`);
    }

    return res.json();
  }

  /**
   * Create product: POST /api/v1/products
   */
  public async createProduct(req: ProductRequest): Promise<Product> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/products`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(req),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // use default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  public async updateProduct(id: string, req: Partial<ProductRequest>): Promise<Product> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/products/${id}`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify(req),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to update product: ${res.status}`);
    }
    return res.json();
  }

  /**
   * Soft-delete product: DELETE /api/v1/products/{id}
   */
  public async deactivateProduct(id: string): Promise<Product> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/products/${id}`, {
      method: 'DELETE',
      headers: this.getHeaders(false),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Failed to delete product: ${res.status}`);
    }

    return res.json();
  }

  /**
   * Fetch add-ons: GET /api/v1/addons
   */
  public async getAddOns(): Promise<AddOn[]> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/addons`, {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      throw new Error(`Failed to load add-ons: ${res.status} ${res.statusText}`);
    }

    return res.json();
  }

  /**
   * Create add-on: POST /api/v1/addons
   */
  public async createAddOn(req: AddOnRequest): Promise<AddOn> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/addons`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(req),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // use default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Fetch outlet orders: GET /api/v1/orders/outlet/{outletId}
   */
  public async getOutletOrders(outletId?: string): Promise<Order[]> {
    const targetOutletId = outletId || this.config.outletId;
    if (!targetOutletId) {
      throw new Error('Outlet ID is required to fetch orders');
    }

    const res = await fetch(`${this.config.baseUrl}/api/v1/orders/outlet/${targetOutletId}`, {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      throw new Error(`Failed to load orders: ${res.status} ${res.statusText}`);
    }

    return res.json();
  }

  /**
   * Fetch outlet bills: GET /api/v1/bills/outlet/{outletId}
   */
  public async getOutletBills(outletId?: string): Promise<Bill[]> {
    const targetOutletId = outletId || this.config.outletId;
    if (!targetOutletId) {
      throw new Error('Outlet ID is required to fetch bills');
    }

    const res = await fetch(`${this.config.baseUrl}/api/v1/bills/outlet/${targetOutletId}`, {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      throw new Error(`Failed to load bills: ${res.status} ${res.statusText}`);
    }

    return res.json();
  }

  /**
   * Fetch restaurant tables for outlet: GET /api/v1/tables/outlet/{outletId}
   */
  public async getTables(outletId?: string): Promise<RestaurantTable[]> {
    const targetOutletId = outletId || this.config.outletId;
    if (!targetOutletId) {
      return [];
    }

    const res = await fetch(`${this.config.baseUrl}/api/v1/tables/outlet/${targetOutletId}`, {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      throw new Error(`Failed to load tables: ${res.status} ${res.statusText}`);
    }

    return res.json();
  }

  /**
   * Create restaurant table: POST /api/v1/tables
   */
  public async createTable(req: TableRequest): Promise<RestaurantTable> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/tables`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(req),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Update table status: PATCH /api/v1/tables/{id}/status
   */
  public async updateTableStatus(tableId: string, req: TableStatusUpdateRequest): Promise<RestaurantTable> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/tables/${tableId}/status`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify(req),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Delete table: DELETE /api/v1/tables/{id}
   */
  public async deleteTable(tableId: string): Promise<void> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/tables/${tableId}`, {
      method: 'DELETE',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // default
      }
      throw new Error(errorMsg);
    }
  }

  /**
   * Issue Bill for Order: POST /api/v1/bills
   */
  public async issueBill(orderId: string, notes?: string): Promise<Bill> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/bills`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({ orderId, notes }),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Get Bill for Order: GET /api/v1/bills/order/{orderId}
   */
  public async getBillByOrderId(orderId: string): Promise<Bill | null> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/bills/order/${orderId}`, {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      if (res.status === 404) return null;
      throw new Error(`Failed to load bill: ${res.status}`);
    }

    return res.json();
  }

  /**
   * List all bills for an outlet: GET /api/v1/bills/outlet/{outletId}
   */
  public async getBills(outletId?: string, status?: string): Promise<Bill[]> {
    const targetOutletId = outletId || this.config.outletId;
    if (!targetOutletId) {
      throw new Error('Outlet ID is required to fetch bills');
    }
    const url = new URL(`${this.config.baseUrl}/api/v1/bills/outlet/${targetOutletId}`);
    if (status) {
      url.searchParams.set('status', status);
    }
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch bills: ${res.status}`);
    }
    return res.json();
  }

  /**
   * Fetch payments for a bill: GET /api/v1/bills/{id}/payments
   */
  public async getBillPayments(billId: string): Promise<Payment[]> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/bills/${billId}/payments`, {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      throw new Error(`Failed to load payments: ${res.status}`);
    }

    return res.json();
  }

  /**
   * Record payment for Bill: POST /api/v1/bills/payments
   */
  public async recordPayment(
    billId: string,
    amount: number,
    paymentMethod: PaymentMethod,
    idempotencyKey?: string,
    transactionReference?: string
  ): Promise<Payment> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/bills/payments`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({
        billId,
        amount,
        paymentMethod,
        idempotencyKey,
        transactionReference,
      }),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Update payment status (e.g. confirm SUCCESSFUL): PATCH /api/v1/bills/payments/{id}/status
   */
  public async updatePaymentStatus(
    paymentId: string,
    status: PaymentStatus,
    failureReason?: string,
    refundReason?: string
  ): Promise<Payment> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/bills/payments/${paymentId}/status`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify({
        status,
        failureReason,
        refundReason,
      }),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  /**
   * Cancel an unpaid bill: PATCH /api/v1/bills/{id}/cancel
   */
  public async cancelBill(billId: string, reason?: string): Promise<Bill> {
    const url = new URL(`${this.config.baseUrl}/api/v1/bills/${billId}/cancel`);
    if (reason) {
      url.searchParams.set('reason', reason);
    }
    const res = await fetch(url.toString(), {
      method: 'PATCH',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      let errorMsg = `Server error ${res.status}`;
      try {
        const err = await res.json();
        if (err.error || err.message) errorMsg = err.error || err.message;
      } catch {
        // default
      }
      throw new Error(errorMsg);
    }

    return res.json();
  }

  // --- Node.js Textile POS MVP Endpoints ---

  public getToken(): string | null {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem('krunnex_pos_token');
  }

  public logout(): void {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('krunnex_pos_token');
      window.localStorage.removeItem('krunnex_pos_user');
      window.localStorage.removeItem('krunnex_pos_store');
    }
  }

  public async login(email: string, password: string, rememberMe = true): Promise<{
    token: string;
    user: { id: string; name: string; email: string; role: 'admin' | 'cashier' };
    store: {
      id: string;
      name: string;
      address: string;
      gstin: string;
      phone: string;
      receiptTitle?: string;
      receiptFooter?: string;
      receiptLogoUrl?: string;
      receiptOptions?: Record<string, unknown>;
    };
  }> {
    const desktop =
      typeof window !== 'undefined'
        ? (window as unknown as {
            desktopPos?: {
              apiLogin?: (p: { baseUrl?: string; email: string; password: string; rememberMe?: boolean }) => Promise<{
                ok: boolean;
                status: number;
                data: Record<string, unknown>;
              }>;
            };
          }).desktopPos
        : undefined;

    let data: {
      token: string;
      user: { id: string; name: string; email: string; role: 'admin' | 'cashier' };
      store: {
        id: string;
        name: string;
        address: string;
        gstin: string;
        phone: string;
        receiptTitle?: string;
        receiptFooter?: string;
        receiptLogoUrl?: string;
        receiptOptions?: Record<string, unknown>;
      };
      error?: string;
    };

    if (desktop?.apiLogin) {
      const result = await desktop.apiLogin({
        baseUrl: this.config.baseUrl,
        email,
        password,
        rememberMe,
      });
      if (!result.ok) {
        throw new Error((result.data?.error as string) || `Login failed (${result.status})`);
      }
      data = result.data as typeof data;
    } else {
      const res = await fetch(`${this.config.baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ email, password, rememberMe }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Login failed (${res.status})`);
      }

      data = await res.json();
    }
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('krunnex_pos_token', data.token);
      window.localStorage.setItem('krunnex_pos_user', JSON.stringify(data.user));
      window.localStorage.setItem('krunnex_pos_store', JSON.stringify(data.store));
      this.syncDesktopBridge();
    }
    return data;
  }

  public syncDesktopBridge(): void {
    if (typeof window === 'undefined') return;
    const desktop = (window as unknown as {
      desktopPos?: { configureSync?: (cfg: { apiBaseUrl: string; token: string }) => Promise<unknown> };
    }).desktopPos;
    const token = this.getToken();
    if (desktop?.configureSync && token) {
      void desktop.configureSync({ apiBaseUrl: this.config.baseUrl, token });
    }
  }

  public async getRetailInvoices(signal?: AbortSignal): Promise<RetailInvoiceSummary[]> {
    const response = await fetch(`${this.config.baseUrl}/api/v1/invoices`, {
      headers: this.getHeaders(),
      signal,
    });
    if (!response.ok) throw new Error('Unable to load invoices. Check your connection and sign-in.');
    return response.json();
  }

  public async getRetailInvoice(invoiceNumber: string): Promise<Awaited<ReturnType<typeof this.createInvoice>>> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/invoices/${encodeURIComponent(invoiceNumber)}`, {
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error('Unable to load this invoice.');
    return res.json();
  }

  public async sendWhatsAppBill(invoiceNumber: string, phone?: string, customerName?: string): Promise<{ ok: boolean }> {
    const res = await fetch(`${this.config.baseUrl}/api/v1/invoices/${encodeURIComponent(invoiceNumber)}/whatsapp`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({ phone, customerName }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `WhatsApp send failed (${res.status})`);
    }
    return data;
  }

  public async createInvoice(payload: {
    requestId?: string;
    customerName?: string;
    customerPhone?: string;
    discountAmount?: number;
    items: Array<{ productId: string; variantId?: string | null; quantity: number }>;
    payments: Array<{ method: 'CASH' | 'UPI' | 'CARD' | 'OTHER'; amount: number; referenceNo?: string }>;
  }): Promise<{
    store: {
      id: string;
      name: string;
      address: string;
      gstin: string;
      phone: string;
      receiptTitle?: string;
      receiptFooter?: string;
      receiptLogoUrl?: string;
      receiptOptions?: Record<string, unknown>;
    };
    invoice: {
      id: string;
      invoiceNumber: string;
      customerName: string;
      customerPhone: string;
      subtotal: number;
      discountAmount: number;
      taxAmount: number;
      totalAmount: number;
      status: string;
      createdAt: string;
      items: Array<{
        id: string;
        itemName: string;
        variantName: string;
        hsnCode: string;
        quantity: number;
        unitPrice: number;
        taxRate: number;
        taxAmount: number;
        lineTotal: number;
      }>;
      payments: Array<{ id: string; method: string; amount: number; referenceNo?: string }>;
    };
  }> {
    let res: Response;
    try {
      res = await fetch(`${this.config.baseUrl}/api/v1/invoices`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      const desktop = typeof window !== 'undefined' ? (window as unknown as { desktopPos?: { localCreateInvoice?: (p: unknown) => Promise<unknown> } }).desktopPos : undefined;
      if (desktop?.localCreateInvoice) {
        return desktop.localCreateInvoice(payload) as Promise<never>;
      }
      throw new RetailInvoiceSaveError('The invoice response was lost. Retry this same sale to check whether it was saved.', true);
    }

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const message = typeof body.error === 'string' ? body.error : `Invoice creation failed (${res.status}).`;
      throw new RetailInvoiceSaveError(message, res.status >= 500);
    }

    try {
      return await res.json();
    } catch {
      throw new RetailInvoiceSaveError('The invoice response could not be read. Retry this same sale.', true);
    }
  }

  public async getDailyReport(date?: string): Promise<{
    date: string;
    billCount: number;
    itemsSold?: number;
    grossSales: number;
    totalTax: number;
    totalDiscount: number;
    netSales: number;
    paymentBreakdown: Record<'CASH' | 'UPI' | 'CARD' | 'OTHER', number>;
  }> {
    const url = new URL(`${this.config.baseUrl}/api/v1/reports/daily`);
    if (date) url.searchParams.set('date', date);
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: this.getHeaders(),
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch daily report (${res.status})`);
    }

    return res.json();
  }

  public async getDateWiseSalesReport(from?: string, to?: string): Promise<{
    from: string;
    to: string;
    summary: {
      totalBills: number;
      totalItemsSold: number;
      grossSales: number;
      totalDiscount: number;
      totalTax: number;
      totalCgst: number;
      totalSgst: number;
      netSales: number;
      avgBillValue: number;
      paymentBreakdown: Record<'CASH' | 'UPI' | 'CARD' | 'OTHER', number>;
    };
    days: Array<{
      date: string;
      billCount: number;
      itemsSold: number;
      grossSales: number;
      totalDiscount: number;
      totalTax: number;
      totalCgst: number;
      totalSgst: number;
      netSales: number;
      cashTotal: number;
      upiTotal: number;
      cardTotal: number;
      otherTotal: number;
    }>;
  }> {
    const url = new URL(`${this.config.baseUrl}/api/v1/reports/date-wise`);
    if (from) url.searchParams.set('from', from);
    if (to) url.searchParams.set('to', to);
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to fetch date-wise sales (${res.status})`);
    return res.json();
  }

  public async scanBarcode(code: string): Promise<{
    barcodeUnitId: string;
    barcode: string;
    status: 'AVAILABLE' | 'SOLD' | 'RETURNED' | 'VOIDED';
    product: { id: string; name: string; brand?: string; fabric?: string; hsnCode?: string; taxRate: number; mrp: number; basePrice: number };
    variant: { id: string; name: string; sizeLabel?: string; price: number; mrp: number; currentStock: number };
  }> {
    try {
      const res = await fetch(`${this.config.baseUrl}/api/v1/barcodes/scan/${encodeURIComponent(code.trim())}`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new BarcodeScanError(data.error || `Barcode scan failed (${res.status})`, res.status, data.code);
      }
      return data;
    } catch (err) {
      if (err instanceof BarcodeScanError) throw err;
      const desktop = typeof window !== 'undefined' ? (window as unknown as {
        desktopPos?: {
          localScanBarcode?: (c: string) => Promise<{
            ok: boolean;
            code?: string;
            message?: string;
            data?: {
              product: { id: string; name: string; brand?: string; fabric?: string; hsnCode?: string; taxRate: number; mrp: number; basePrice: number };
              variant: { id: string; name: string; sizeLabel?: string; price: number; mrp: number; currentStock: number };
              barcodeUnitId: string | null;
              scannedBarcode: string;
            };
          }>;
        };
      }).desktopPos : undefined;
      if (desktop?.localScanBarcode) {
        const local = await desktop.localScanBarcode(code);
        if (!local.ok || !local.data) {
          throw new BarcodeScanError(local.message || 'Barcode not found in local catalog', local.code === 'BARCODE_ALREADY_USED' ? 409 : 404, local.code);
        }
        return {
          barcodeUnitId: local.data.barcodeUnitId || '',
          barcode: local.data.scannedBarcode,
          status: 'AVAILABLE',
          product: local.data.product,
          variant: local.data.variant,
        };
      }
      throw err;
    }
  }

  public async editBarcode(barcodeUnitId: string, barcode: string) {
    const res = await fetch(`${this.config.baseUrl}/api/v1/barcodes/${barcodeUnitId}`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify({ barcode }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Failed to edit barcode (${res.status})`);
    return data;
  }

  public async adjustVariantStock(variantId: string, addQuantity: number) {
    const res = await fetch(`${this.config.baseUrl}/api/v1/variants/${variantId}/stock`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify({ addQuantity }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Failed to adjust stock (${res.status})`);
    return data;
  }

  public async returnInvoice(
    invoiceNumber: string,
    payload: {
      reason?: string;
      refundMethod?: 'CASH' | 'UPI' | 'STORE_CREDIT';
      restockBarcodes?: boolean;
      items: Array<{ invoiceItemId: string; quantity: number }>;
    }
  ) {
    const res = await fetch(`${this.config.baseUrl}/api/v1/invoices/${encodeURIComponent(invoiceNumber)}/return`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Return failed (${res.status})`);
    return data;
  }

  public async holdBill(payload: { label?: string; customerName?: string; customerPhone?: string; items: unknown[] }) {
    const res = await fetch(`${this.config.baseUrl}/api/v1/held-bills`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Hold bill failed (${res.status})`);
    return data;
  }

  public async getHeldBills() {
    const res = await fetch(`${this.config.baseUrl}/api/v1/held-bills`, {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to fetch held bills (${res.status})`);
    return res.json();
  }

  public async deleteHeldBill(id: string) {
    const res = await fetch(`${this.config.baseUrl}/api/v1/held-bills/${id}`, {
      method: 'DELETE',
      headers: this.getHeaders(false),
    });
    if (!res.ok) throw new Error(`Failed to delete held bill (${res.status})`);
    return res.json();
  }

  public async lookupCustomer(phone: string) {
    const res = await fetch(`${this.config.baseUrl}/api/v1/customers/lookup?phone=${encodeURIComponent(phone)}`, {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(`Customer lookup failed (${res.status})`);
    return res.json();
  }

  public async getInvoiceByNumber(invoiceNumber: string) {
    const res = await fetch(`${this.config.baseUrl}/api/v1/invoices/${encodeURIComponent(invoiceNumber.trim())}`, {
      method: 'GET',
      headers: this.getHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Invoice not found (${res.status})`);
    return data;
  }

  public async getUsers() {
    const res = await fetch(`${this.config.baseUrl}/api/v1/users`, {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to fetch users (${res.status})`);
    return res.json();
  }

  public async createUser(payload: { name: string; email: string; password: string; role: 'admin' | 'cashier' }) {
    const res = await fetch(`${this.config.baseUrl}/api/v1/users`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Failed to create user (${res.status})`);
    return data;
  }

  public async updateUser(id: string, payload: { name?: string; password?: string; role?: 'admin' | 'cashier'; isActive?: boolean }) {
    const res = await fetch(`${this.config.baseUrl}/api/v1/users/${id}`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Failed to update user (${res.status})`);
    return data;
  }

  public async checkHealth(): Promise<boolean> {
    try {
      const desktop =
        typeof window !== 'undefined'
          ? (window as unknown as { desktopPos?: { checkHealth?: (baseUrl?: string) => Promise<boolean> } }).desktopPos
          : undefined;
      if (desktop?.checkHealth) {
        return await desktop.checkHealth(this.config.baseUrl);
      }
      const res = await fetch(`${this.config.baseUrl}/api/v1/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(10000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async getStore() {
    const res = await fetch(`${this.config.baseUrl}/api/v1/store`, {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (res.status === 401 && this.getToken()) {
      this.logout();
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('pos:session-expired'));
    }
    if (!res.ok) throw new Error(`Failed to fetch store (${res.status})`);
    return res.json();
  }

  public async updateStore(payload: {
    name?: string;
    address?: string;
    gstin?: string;
    phone?: string;
    invoicePrefix?: string;
    receiptTitle?: string;
    receiptFooter?: string;
    receiptLogoUrl?: string;
    receiptOptions?: {
      showLogo?: boolean;
      logoWidthPx?: number;
      showHsn?: boolean;
      showGstBreakup?: boolean;
      showMrpSavings?: boolean;
      showInvoiceBarcode?: boolean;
      fontStyle?: 'THERMAL_MONO' | 'RETAIL_SANS';
    };
    lowStockThreshold?: number;
  }) {
    const res = await fetch(`${this.config.baseUrl}/api/v1/store`, {
      method: 'PATCH',
      headers: this.getHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Failed to update store (${res.status})`);
    return data;
  }

  public async getGstr1Report(from?: string, to?: string) {
    const url = new URL(`${this.config.baseUrl}/api/v1/reports/gstr1`);
    if (from) url.searchParams.set('from', from);
    if (to) url.searchParams.set('to', to);
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to fetch GSTR-1 report (${res.status})`);
    return res.json();
  }

  public async downloadGstr1Csv(from?: string, to?: string) {
    const url = new URL(`${this.config.baseUrl}/api/v1/reports/gstr1`);
    url.searchParams.set('format', 'csv');
    if (from) url.searchParams.set('from', from);
    if (to) url.searchParams.set('to', to);
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: this.getHeaders(),
    });
    if (!res.ok) throw new Error(`Failed to download GSTR-1 CSV (${res.status})`);
    return res.text();
  }
}

export const posApiClient = new PosApiClient();
