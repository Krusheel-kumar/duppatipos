import {
  pgSchema,
  uuid,
  text,
  boolean,
  integer,
  numeric,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const textileSchema = pgSchema('textile_pos');

export const stores = textileSchema.table('stores', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  gstin: text('gstin').notNull().default(''),
  phone: text('phone').notNull().default(''),
  invoicePrefix: text('invoice_prefix').notNull().default('INV'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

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

export const categories = textileSchema.table('categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  storeId: uuid('store_id')
    .notNull()
    .references(() => stores.id, { onDelete: 'cascade' }),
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
  name: text('name').notNull(),
  description: text('description').default(''),
  sku: text('sku').default(''),
  barcode: text('barcode').default(''),
  fabric: text('fabric').default(''),
  hsnCode: text('hsn_code').default('6302'),
  brand: text('brand').default('Krunnex'),
  mrp: numeric('mrp', { precision: 12, scale: 2 }).notNull().default('0'),
  basePrice: numeric('base_price', { precision: 12, scale: 2 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('5.00'),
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
    invoiceNumber: text('invoice_number').notNull(),
    customerName: text('customer_name').default('Walk-in Guest'),
    customerPhone: text('customer_phone').default(''),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    status: text('status').$type<'PAID' | 'VOID'>().notNull().default('PAID'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('invoices_store_num_idx').on(table.storeId, table.invoiceNumber)]
);

export const invoiceItems = textileSchema.table('invoice_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
  variantId: uuid('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
  itemName: text('item_name').notNull(),
  variantName: text('variant_name').default('Standard'),
  sku: text('sku').default(''),
  hsnCode: text('hsn_code').default(''),
  quantity: integer('quantity').notNull(),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
  taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).notNull().default('5.00'),
  taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).notNull().default('0'),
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
