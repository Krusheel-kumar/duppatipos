import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import App from './App';
import { posApiClient, RetailInvoiceSaveError } from './api/posApiClient';
import type { Product, ProductCategory } from './types/pos';

const mockCategories: ProductCategory[] = [
  { id: 'cat-bedsheets', name: 'Premium Bedsheets' },
  { id: 'cat-kurtis', name: 'Kids Kurtis' },
];

const mockProducts: Product[] = [
  {
    id: 'prod-bs-1',
    name: 'Egyptian Cotton Bedsheet (King 108"x108")',
    description: '400TC Egyptian cotton.',
    sku: 'KRN-BS-KNG-001',
    barcode: 'KRN-BS-KNG-001',
    fabric: '100% Egyptian Cotton (400TC)',
    hsnCode: '6302',
    mrp: 3499,
    basePrice: 2699,
    isActive: true,
    category: mockCategories[0],
    variants: [
      { id: 'var-1', name: 'King (108"x108") - Sage Olive', sizeLabel: 'King 108x108', price: 2699, mrp: 3499, isActive: true },
    ],
    addOns: [],
  },
  {
    id: 'prod-kt-1',
    name: "Kids' Handblock Mulmul Kurti",
    description: 'Mulmul cotton kurti.',
    sku: 'KRN-KT-04Y-010',
    barcode: 'KRN-KT-04Y-010',
    fabric: 'Pure Mulmul Cotton',
    hsnCode: '6104',
    mrp: 1299,
    basePrice: 899,
    isActive: true,
    category: mockCategories[1],
    variants: [
      { id: 'var-2', name: 'Size: 4-5 Years (Mustard Yellow)', sizeLabel: '4-5Y', price: 899, mrp: 1299, isActive: true },
    ],
    addOns: [],
  },
];

describe('Single-Store Textile Retail POS', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.setItem(
      'krunnex_pos_user',
      JSON.stringify({ name: 'Test Cashier', email: 'cashier@krunnex.com', role: 'cashier' })
    );
    window.localStorage.setItem('krunnex_pos_token', 'test-jwt');
    vi.spyOn(posApiClient, 'checkHealth').mockResolvedValue(true);
    vi.spyOn(posApiClient, 'getOrders').mockResolvedValue([]);
    vi.spyOn(posApiClient, 'getBills').mockResolvedValue([]);
    vi.spyOn(posApiClient, 'getTables').mockResolvedValue([]);
    vi.spyOn(posApiClient, 'calculatePricing').mockResolvedValue(null);
    vi.spyOn(posApiClient, 'scanBarcode').mockRejectedValue(new Error('offline'));
    posApiClient.updateConfig({
      baseUrl: 'http://localhost:8080',
      tenantId: '11111111-1111-1111-1111-111111111111',
      outletId: '22222222-2222-2222-2222-222222222222',
    });
  });

  it('renders Krunnex Luxe Retail branding and retail action tools', async () => {
    vi.spyOn(posApiClient, 'getCategories').mockResolvedValue(mockCategories);
    vi.spyOn(posApiClient, 'getProducts').mockResolvedValue(mockProducts);

    render(<App />);

    // Brand title
    expect(screen.getByAltText(/krunnex/i)).toBeInTheDocument();

    // Retail action buttons in header / sidebar
    expect(screen.getAllByText('Camera Scan')[0]).toBeInTheDocument();
    expect(screen.getAllByText('Barcode Studio')[0]).toBeInTheDocument();
    expect(screen.getByText('Returns / Exchanges')).toBeInTheDocument();
    expect(screen.getAllByText('Daily Sales (Z)')[0]).toBeInTheDocument();
  });

  it('loads textile products and allows adding to cart via catalog or scan', async () => {
    vi.spyOn(posApiClient, 'getCategories').mockResolvedValue(mockCategories);
    vi.spyOn(posApiClient, 'getProducts').mockResolvedValue(mockProducts);

    render(<App />);

    expect(screen.queryByRole('button', { name: `Select ${mockProducts[0].name}` })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Find item' }));
    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'Egyptian' } });
    await screen.findByRole('button', { name: `Select ${mockProducts[0].name}` });

    // Click product to select
    fireEvent.click(screen.getByLabelText('Select Egyptian Cotton Bedsheet (King 108"x108")'));

    // Modal opens with variants
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Select Size \/ Variant/i })).toBeInTheDocument();
    });

    // Add to cart
    fireEvent.click(screen.getByRole('button', { name: /Add to Cart/i }));

    // Cart shows the item and Checkout button
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Complete sale' })).toBeEnabled();
    });
  });

  it('accepts a prefixed scanner barcode while a customer field is focused', async () => {
    vi.spyOn(posApiClient, 'getCategories').mockResolvedValue(mockCategories);
    vi.spyOn(posApiClient, 'getProducts').mockResolvedValue(mockProducts);
    render(<App />);

    await waitFor(() => expect(screen.queryByText('Loading barcode records…')).not.toBeInTheDocument());
    const mobile = screen.getByLabelText(/Customer mobile/);
    fireEvent.change(mobile, { target: { value: '9876543210' } });
    fireEvent.keyDown(mobile, { key: 'F9' });
    for (const character of mockProducts[0].barcode!) {
      expect(fireEvent.keyDown(mobile, { key: character })).toBe(false);
    }
    expect(fireEvent.keyDown(mobile, { key: 'Enter' })).toBe(false);
    expect(mobile).toHaveValue('9876543210');
    await waitFor(() => {
      expect(screen.getByRole('cell', { name: /Egyptian Cotton Bedsheet/ })).toBeInTheDocument();
    });
  });

  it('scans a product and only shows a receipt after the invoice is saved', async () => {
    vi.spyOn(posApiClient, 'getCategories').mockResolvedValue(mockCategories);
    vi.spyOn(posApiClient, 'getProducts').mockResolvedValue(mockProducts);
    vi.spyOn(posApiClient, 'getToken').mockReturnValue('test-token');
    const saveInvoice = vi.spyOn(posApiClient, 'createInvoice')
      .mockRejectedValueOnce(new RetailInvoiceSaveError('Response lost', true))
      .mockResolvedValueOnce({
        store: { id: 'store-1', name: 'Retail store', address: '', gstin: '', phone: '' },
        invoice: {
          id: 'invoice-1',
          invoiceNumber: 'INV-0001',
          customerName: '',
          customerPhone: '',
          subtotal: 2699,
          discountAmount: 0,
          taxAmount: 0,
          totalAmount: 2699,
          status: 'PAID',
          createdAt: '2026-12-07T10:00:00Z',
          items: [{ id: 'line-1', itemName: mockProducts[0].name, variantName: mockProducts[0].variants[0].name, hsnCode: '6302', quantity: 1, unitPrice: 2699, taxRate: 0, taxAmount: 0, lineTotal: 2699 }],
          payments: [{ id: 'payment-1', method: 'CASH', amount: 2699 }],
        },
      });
    render(<App />);

    await waitFor(() => expect(screen.queryByText('Loading barcode records…')).not.toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Scan or enter barcode'), { target: { value: mockProducts[0].barcode } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    const checkout = within(screen.getByRole('region', { name: 'Payment' }));
    await waitFor(() => expect(checkout.getByRole('button', { name: 'Complete sale' })).not.toBeDisabled());
    fireEvent.change(checkout.getByLabelText(/Customer mobile/), { target: { value: '9876543210' } });
    fireEvent.change(checkout.getByLabelText('Cash received'), { target: { value: '2700' } });
    fireEvent.click(checkout.getByRole('button', { name: 'Complete sale' }));

    expect(await checkout.findByRole('alert')).toHaveTextContent('The sale may already be saved.');
    expect(checkout.getByLabelText('Cash received')).toBeDisabled();
    expect(checkout.queryByText('Sale complete')).not.toBeInTheDocument();
    fireEvent.click(checkout.getByRole('button', { name: 'Retry saving sale' }));
    expect(await checkout.findByRole('heading', { name: 'Sale complete' })).toBeInTheDocument();
    expect(saveInvoice.mock.calls[1][0]).toEqual(saveInvoice.mock.calls[0][0]);
    expect(saveInvoice).toHaveBeenLastCalledWith(expect.objectContaining({
      customerPhone: '9876543210',
      items: [{ productId: 'prod-bs-1', variantId: 'var-1', quantity: 1 }],
      payments: [{ method: 'CASH', amount: 2699 }],
    }));
    expect(checkout.getByText('INV-0001')).toBeInTheDocument();
    expect(checkout.getByRole('button', { name: 'Print receipt' })).toBeEnabled();
    fireEvent.click(checkout.getByRole('button', { name: 'Next sale' }));
    expect(screen.getByRole('button', { name: 'Complete sale' })).toBeDisabled();
  });

  it('opens Camera Barcode Scanner when Camera Scan is clicked', async () => {
    vi.spyOn(posApiClient, 'getCategories').mockResolvedValue(mockCategories);
    vi.spyOn(posApiClient, 'getProducts').mockResolvedValue(mockProducts);

    render(<App />);

    fireEvent.click(screen.getAllByText('Camera Scan')[0]);

    await waitFor(() => {
      expect(screen.getByText('Phone Camera Barcode Scanner')).toBeInTheDocument();
      expect(screen.getByText(/1-Click Quick Scan Buttons/i)).toBeInTheDocument();
    });
  });

  it('opens Barcode Label Studio when Barcode Studio is clicked', async () => {
    vi.spyOn(posApiClient, 'getCategories').mockResolvedValue(mockCategories);
    vi.spyOn(posApiClient, 'getProducts').mockResolvedValue(mockProducts);

    render(<App />);

    fireEvent.click(screen.getAllByText('Barcode Studio')[0]);

    await waitFor(() => {
      expect(screen.getByText('Barcode Label Studio & Generator')).toBeInTheDocument();
      expect(screen.getByText(/Print \d+ Label/i)).toBeInTheDocument();
    });
  });

  it('opens Daily Sales Closing Z-Report modal', async () => {
    vi.spyOn(posApiClient, 'getCategories').mockResolvedValue(mockCategories);
    vi.spyOn(posApiClient, 'getProducts').mockResolvedValue(mockProducts);

    render(<App />);

    fireEvent.click(screen.getAllByText('Daily Sales (Z)')[0]);

    await waitFor(() => {
      expect(screen.getByText('Daily Sales Closing Report (Z-Report)')).toBeInTheDocument();
      expect(screen.getByText(/PAYMENT MODE RECONCILIATION/i)).toBeInTheDocument();
    });
  });

  it('shows AuthLoginScreen when counter is not signed in', async () => {
    window.localStorage.removeItem('krunnex_pos_user');
    window.localStorage.removeItem('krunnex_pos_token');
    vi.spyOn(posApiClient, 'getCategories').mockResolvedValue(mockCategories);
    vi.spyOn(posApiClient, 'getProducts').mockResolvedValue(mockProducts);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Sign in to Duppati POS/i)).toBeInTheDocument();
      expect(screen.getByText(/Keep this counter signed in \(7 days\)/i)).toBeInTheDocument();
    });
  });
});
