import {
  pgSchema,
  uuid,
  text,
  boolean,
  integer,
  numeric,
  timestamp,
  uniqueIndex,
  jsonb,
} from 'drizzle-orm/pg-core';

export const textileSchema = pgSchema('textile_pos');

export interface StoreReceiptOptions {
  showLogo?: boolean;
  logoWidthPx?: number;
  showHsn?: boolean;
  showGstBreakup?: boolean;
  showMrpSavings?: boolean;
  showInvoiceBarcode?: boolean;
  fontStyle?: 'THERMAL_MONO' | 'RETAIL_SANS';
}

export const stores = textileSchema.table('stores', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  gstin: text('gstin').notNull().default(''),
  phone: text('phone').notNull().default(''),
  invoicePrefix: text('invoice_prefix').notNull().default('INV'),
  receiptTitle: text('receipt_title').notNull().default('TAX INVOICE'),
  receiptFooter: text('receipt_footer').notNull().default('7 Days Return / Size Exchange with Digital Bill. Thank you!'),
  receiptLogoUrl: text('receipt_logo_url').notNull().default(''),
  receiptOptions: jsonb('receipt_options').$type<StoreReceiptOptions>().notNull().default({
    showLogo: true,
    logoWidthPx: 140,
    showHsn: true,
    showGstBreakup: true,
    showMrpSavings: true,
    showInvoiceBarcode: true,
    fontStyle: 'THERMAL_MONO',
  }),
  lowStockThreshold: integer('low_stock_threshold').notNull().default(3),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const invoiceCounters = textileSchema.table(
  'invoice_counters',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    year: integer('year').notNull(),
    lastSeq: integer('last_seq').notNull().default(0),
  },
  (table) => [uniqueIndex('invoice_counters_store_year_idx').on(table.storeId, table.year)]
);

export const users = textileSchema.table(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role').$type<'admin' | 'cashier'>().notNull().default('cashier'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('users_email_idx').on(table.email)]
);

export const customers = textileSchema.table(
  'customers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    name: text('name').notNull().default('Walk-in Guest'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('customers_store_phone_idx').on(table.storeId, table.phone)]
);

export const categories = textileSchema.table('categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  storeId: uuid('store_id')
    .notNull()
    .references(() => stores.id, { onDelete: 'cascade' }),
  parentId: uuid('parent_id'), // NULL = main category, non-null = sub-category
  name: text('name').notNull(),
  description: text('description').default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const products = textileSchema.table('products', {
  id: uuid('id').defaultRandom().primaryKey(),
  storeId: uuid('store_id')
    .notNull()
    .references(() => stores.id, { onDelete: 'cascade' }),
  categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
  subcategoryId: uuid('subcategory_id').references(() => categories.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  description: text('description').default(''),
  sku: text('sku').default(''),
  barcode: text('barcode').default(''),
  fabric: text('fabric').default(''),
  hsnCode: text('hsn_code').default('6302'),
  brand: text('brand').default('Duppati'),
  mrp: numeric('mrp', { precision: 12, scale: 2 }).notNull().default('0'),
  basePrice: numeric('base_price', { precision: 12, scale: 2 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('5.00'),
  trackingMode: text('tracking_mode').$type<'SERIALIZED' | 'BULK'>().notNull().default('SERIALIZED'),
  imageUrl: text('image_url').default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const productVariants = textileSchema.table('product_variants', {
  id: uuid('id').defaultRandom().primaryKey(),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  sizeLabel: text('size_label').default(''),
  sku: text('sku').default(''),
  barcode: text('barcode').default(''),
  color: text('color').default(''),
  threadCount: text('thread_count').default(''),
  dimensions: text('dimensions').default(''),
  mrp: numeric('mrp', { precision: 12, scale: 2 }).notNull().default('0'),
  price: numeric('price', { precision: 12, scale: 2 }).notNull().default('0'),
  currentStock: integer('current_stock').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  displayOrder: integer('display_order').notNull().default(0),
});

export const invoices = textileSchema.table(
  'invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    cashierId: uuid('cashier_id').references(() => users.id, { onDelete: 'set null' }),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    invoiceNumber: text('invoice_number').notNull(),
    customerName: text('customer_name').default('Walk-in Guest'),
    customerPhone: text('customer_phone').default(''),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    cgstAmount: numeric('cgst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    sgstAmount: numeric('sgst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    status: text('status').$type<'PAID' | 'VOID' | 'PARTIAL_RETURN' | 'RETURNED'>().notNull().default('PAID'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('invoices_store_num_idx').on(table.storeId, table.invoiceNumber)]
);

export const barcodeUnits = textileSchema.table(
  'barcode_units',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => productVariants.id, { onDelete: 'cascade' }),
    barcode: text('barcode').notNull(),
    status: text('status').$type<'AVAILABLE' | 'SOLD' | 'RETURNED' | 'VOIDED'>().notNull().default('AVAILABLE'),
    soldInvoiceId: uuid('sold_invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    soldAt: timestamp('sold_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('barcode_units_store_code_idx').on(table.storeId, table.barcode)]
);

export const invoiceItems = textileSchema.table('invoice_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
  variantId: uuid('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
  barcodeUnitId: uuid('barcode_unit_id').references(() => barcodeUnits.id, { onDelete: 'set null' }),
  barcodeSnapshot: text('barcode_snapshot').default(''),
  itemName: text('item_name').notNull(),
  variantName: text('variant_name').default('Standard'),
  sku: text('sku').default(''),
  hsnCode: text('hsn_code').default(''),
  quantity: integer('quantity').notNull(),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
  taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('5.00'),
  taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  cgstAmount: numeric('cgst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  sgstAmount: numeric('sgst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
});

export const payments = textileSchema.table('payments', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  method: text('method').$type<'CASH' | 'UPI' | 'CARD' | 'OTHER'>().notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  referenceNo: text('reference_no').default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const returns = textileSchema.table('returns', {
  id: uuid('id').defaultRandom().primaryKey(),
  storeId: uuid('store_id')
    .notNull()
    .references(() => stores.id, { onDelete: 'cascade' }),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  returnNumber: text('return_number').notNull(),
  reason: text('reason').default('Size / Color Exchange'),
  refundMethod: text('refund_method').$type<'CASH' | 'UPI' | 'STORE_CREDIT'>().notNull().default('STORE_CREDIT'),
  refundAmount: numeric('refund_amount', { precision: 12, scale: 2 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const returnItems = textileSchema.table('return_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  returnId: uuid('return_id')
    .notNull()
    .references(() => returns.id, { onDelete: 'cascade' }),
  invoiceItemId: uuid('invoice_item_id').references(() => invoiceItems.id, { onDelete: 'set null' }),
  barcodeUnitId: uuid('barcode_unit_id').references(() => barcodeUnits.id, { onDelete: 'set null' }),
  quantity: integer('quantity').notNull(),
  refundAmount: numeric('refund_amount', { precision: 12, scale: 2 }).notNull(),
});

export const heldBills = textileSchema.table('held_bills', {
  id: uuid('id').defaultRandom().primaryKey(),
  storeId: uuid('store_id')
    .notNull()
    .references(() => stores.id, { onDelete: 'cascade' }),
  cashierId: uuid('cashier_id').references(() => users.id, { onDelete: 'set null' }),
  label: text('label').notNull().default('Held Customer Bill'),
  customerName: text('customer_name').default(''),
  customerPhone: text('customer_phone').default(''),
  itemsJson: jsonb('items_json').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
