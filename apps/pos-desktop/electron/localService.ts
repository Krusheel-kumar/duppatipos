import crypto from 'node:crypto';
import { getLocalDb, persistLocalDb } from './sqliteDb';

export interface SyncSnapshotPayload {
  store: Record<string, unknown>;
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
  barcodeUnits: Array<Record<string, unknown>>;
  syncedAt: string;
}

export interface OfflineInvoiceRequest {
  requestId?: string;
  customerName?: string;
  customerPhone?: string;
  discountAmount?: number;
  items: Array<{
    productId: string;
    variantId: string;
    itemName?: string;
    variantName?: string;
    hsnCode?: string;
    taxRate?: number;
    quantity: number;
    unitPrice: number;
    barcodeUnitId?: string;
    scannedBarcode?: string;
  }>;
  payments: Array<{
    method: string;
    amount: number;
    transactionRef?: string;
  }>;
}

function queryAll<T = Record<string, unknown>>(sqlStr: string, params: unknown[] = []): T[] {
  const db = getLocalDb();
  const stmt = db.prepare(sqlStr);
  stmt.bind(params as (string | number | Uint8Array | null)[]);
  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as T);
  }
  stmt.free();
  return rows;
}

function queryOne<T = Record<string, unknown>>(sqlStr: string, params: unknown[] = []): T | null {
  const rows = queryAll<T>(sqlStr, params);
  return rows.length > 0 ? rows[0] : null;
}

export function applySyncSnapshot(snapshot: SyncSnapshotPayload): void {
  const db = getLocalDb();
  db.run('BEGIN TRANSACTION');
  try {
    if (snapshot.store && snapshot.store.id) {
      db.run('INSERT OR REPLACE INTO store_settings (id, data_json) VALUES (?, ?)', [
        String(snapshot.store.id),
        JSON.stringify(snapshot.store),
      ]);
    }

    if (Array.isArray(snapshot.categories)) {
      db.run('DELETE FROM categories');
      const catStmt = db.prepare(
        'INSERT INTO categories (id, parent_id, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const c of snapshot.categories) {
        catStmt.run([
          String(c.id),
          c.parentId ? String(c.parentId) : null,
          String(c.name || ''),
          String(c.description || ''),
          Number(c.sortOrder || 0),
          c.isActive === false ? 0 : 1,
        ]);
      }
      catStmt.free();
    }

    if (Array.isArray(snapshot.products)) {
      db.run('DELETE FROM product_variants');
      db.run('DELETE FROM products');
      const prodStmt = db.prepare(
        `INSERT INTO products (
          id, category_id, subcategory_id, name, description, sku, barcode,
          fabric, hsn_code, brand, mrp, base_price, tax_rate, tracking_mode, image_url, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const varStmt = db.prepare(
        `INSERT INTO product_variants (
          id, product_id, name, size_label, sku, barcode, color, thread_count,
          dimensions, mrp, price, current_stock, is_active, display_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const p of snapshot.products) {
        prodStmt.run([
          String(p.id),
          p.categoryId ? String(p.categoryId) : null,
          p.subcategoryId ? String(p.subcategoryId) : null,
          String(p.name || ''),
          String(p.description || ''),
          String(p.sku || ''),
          String(p.barcode || ''),
          String(p.fabric || ''),
          String(p.hsnCode || '6302'),
          String(p.brand || 'Duppati'),
          Number(p.mrp || 0),
          Number(p.basePrice || 0),
          Number(p.taxRate ?? 5),
          String(p.trackingMode || 'SERIALIZED'),
          String(p.imageUrl || ''),
          p.isActive === false ? 0 : 1,
        ]);

        const variants = Array.isArray(p.variants) ? (p.variants as Array<Record<string, unknown>>) : [];
        for (const v of variants) {
          varStmt.run([
            String(v.id),
            String(p.id),
            String(v.name || 'Standard'),
            String(v.sizeLabel || ''),
            String(v.sku || ''),
            String(v.barcode || ''),
            String(v.color || ''),
            String(v.threadCount || ''),
            String(v.dimensions || ''),
            Number(v.mrp || p.mrp || 0),
            Number(v.price || p.basePrice || 0),
            Number(v.currentStock ?? 0),
            v.isActive === false ? 0 : 1,
            Number(v.displayOrder ?? 0),
          ]);
        }
      }
      prodStmt.free();
      varStmt.free();
    }

    if (Array.isArray(snapshot.barcodeUnits)) {
      db.run('DELETE FROM barcode_units');
      const unitStmt = db.prepare(
        'INSERT OR REPLACE INTO barcode_units (id, product_id, variant_id, barcode, status, sold_invoice_id, sold_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      for (const u of snapshot.barcodeUnits) {
        unitStmt.run([
          String(u.id),
          String(u.productId),
          String(u.variantId),
          String(u.barcode || '').toUpperCase(),
          String(u.status || 'AVAILABLE'),
          u.soldInvoiceId ? String(u.soldInvoiceId) : null,
          u.soldAt ? String(u.soldAt) : null,
        ]);
      }
      unitStmt.free();
    }

    db.run('INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)', [
      'last_sync_at',
      snapshot.syncedAt || new Date().toISOString(),
    ]);

    db.run('COMMIT');
    persistLocalDb();
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
}

export function getLocalStore(): Record<string, unknown> | null {
  const row = queryOne<{ data_json: string }>('SELECT data_json FROM store_settings LIMIT 1');
  if (!row) return null;
  try {
    return JSON.parse(row.data_json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function getLocalCategories(): Array<Record<string, unknown>> {
  return queryAll('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC').map((c) => ({
    id: c.id,
    parentId: c.parent_id || null,
    name: c.name,
    description: c.description || '',
    sortOrder: Number(c.sort_order || 0),
    isActive: Boolean(c.is_active),
  }));
}

export function getLocalProducts(): Array<Record<string, unknown>> {
  const products = queryAll('SELECT * FROM products WHERE is_active = 1 ORDER BY name ASC');
  const variants = queryAll('SELECT * FROM product_variants WHERE is_active = 1 ORDER BY display_order ASC');
  const variantsByProduct = new Map<string, Array<Record<string, unknown>>>();

  for (const v of variants) {
    const pid = String(v.product_id);
    const list = variantsByProduct.get(pid) || [];
    list.push({
      id: v.id,
      productId: v.product_id,
      name: v.name,
      sizeLabel: v.size_label || '',
      sku: v.sku || '',
      barcode: v.barcode || '',
      color: v.color || '',
      threadCount: v.thread_count || '',
      dimensions: v.dimensions || '',
      mrp: Number(v.mrp || 0),
      price: Number(v.price || 0),
      currentStock: Number(v.current_stock || 0),
      isActive: Boolean(v.is_active),
      displayOrder: Number(v.display_order || 0),
    });
    variantsByProduct.set(pid, list);
  }

  return products.map((p) => ({
    id: p.id,
    categoryId: p.category_id || '',
    subcategoryId: p.subcategory_id || null,
    name: p.name,
    description: p.description || '',
    sku: p.sku || '',
    barcode: p.barcode || '',
    fabric: p.fabric || '',
    hsnCode: p.hsn_code || '6302',
    brand: p.brand || 'Duppati',
    mrp: Number(p.mrp || 0),
    basePrice: Number(p.base_price || 0),
    taxRate: Number(p.tax_rate ?? 5),
    trackingMode: p.tracking_mode || 'SERIALIZED',
    imageUrl: p.image_url || '',
    isActive: Boolean(p.is_active),
    variants: variantsByProduct.get(String(p.id)) || [],
  }));
}

export function scanLocalBarcode(rawCode: string): {
  ok: boolean;
  code?: string;
  message?: string;
  data?: {
    product: Record<string, unknown>;
    variant: Record<string, unknown>;
    barcodeUnitId: string | null;
    scannedBarcode: string;
  };
} {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) {
    return { ok: false, code: 'EMPTY_BARCODE', message: 'Barcode cannot be empty' };
  }

  const unit = queryOne<Record<string, unknown>>('SELECT * FROM barcode_units WHERE UPPER(barcode) = ?', [code]);
  if (unit) {
    if (String(unit.status) === 'SOLD') {
      return {
        ok: false,
        code: 'BARCODE_ALREADY_USED',
        message: `Barcode ${code} has already been sold and cannot be billed again.`,
      };
    }
    if (String(unit.status) === 'VOIDED') {
      return {
        ok: false,
        code: 'BARCODE_VOIDED',
        message: `Barcode ${code} is voided.`,
      };
    }
    const products = getLocalProducts();
    const product = products.find((p) => p.id === unit.product_id);
    const variant = (product?.variants as Array<Record<string, unknown>> | undefined)?.find(
      (v) => v.id === unit.variant_id
    );
    if (product && variant) {
      return {
        ok: true,
        data: {
          product,
          variant,
          barcodeUnitId: String(unit.id),
          scannedBarcode: code,
        },
      };
    }
  }

  const products = getLocalProducts();
  for (const product of products) {
    const variants = (product.variants as Array<Record<string, unknown>>) || [];
    const matchedVariant = variants.find(
      (v) => String(v.barcode || '').trim().toUpperCase() === code || String(v.sku || '').trim().toUpperCase() === code
    );
    if (matchedVariant) {
      return {
        ok: true,
        data: {
          product,
          variant: matchedVariant,
          barcodeUnitId: null,
          scannedBarcode: code,
        },
      };
    }
    if (
      String(product.barcode || '').trim().toUpperCase() === code ||
      String(product.sku || '').trim().toUpperCase() === code
    ) {
      const firstVariant = variants[0];
      if (firstVariant) {
        return {
          ok: true,
          data: {
            product,
            variant: firstVariant,
            barcodeUnitId: null,
            scannedBarcode: code,
          },
        };
      }
    }
  }

  return { ok: false, code: 'BARCODE_NOT_FOUND', message: `Barcode ${code} not found in local catalog` };
}

export function createOfflineInvoice(payload: OfflineInvoiceRequest): {
  store: Record<string, unknown> | null;
  invoice: Record<string, unknown>;
} {
  const db = getLocalDb();
  const requestId = payload.requestId || crypto.randomUUID();

  const existing = queryOne<Record<string, unknown>>('SELECT * FROM invoices WHERE request_id = ?', [requestId]);
  if (existing) {
    return {
      store: getLocalStore(),
      invoice: {
        id: existing.id,
        invoiceNumber: existing.official_invoice_number || existing.invoice_number,
        customerName: existing.customer_name,
        customerPhone: existing.customer_phone,
        subtotal: Number(existing.subtotal),
        discountAmount: Number(existing.discount_amount),
        taxAmount: Number(existing.tax_amount),
        totalAmount: Number(existing.total_amount),
        status: existing.status,
        createdAt: existing.created_at,
        items: JSON.parse(String(existing.items_json)),
        payments: JSON.parse(String(existing.payments_json)),
      },
    };
  }

  db.run('BEGIN TRANSACTION');
  try {
    const seqRow = queryOne<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'offline_invoice_seq'");
    const nextSeq = (seqRow ? Number(seqRow.value) : 0) + 1;
    const year = new Date().getFullYear();
    const provisionalNumber = `OFF-T1-${year}-${String(nextSeq).padStart(4, '0')}`;
    const invoiceId = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    let subtotal = 0;
    let totalTax = 0;
    const processedItems: Array<Record<string, unknown>> = [];

    for (const item of payload.items) {
      const qty = Math.max(1, Number(item.quantity || 1));
      const unitPrice = Number(item.unitPrice || 0);
      const taxRate = Number(item.taxRate ?? 5);
      const lineBase = unitPrice * qty;
      const lineTax = Number(((lineBase * taxRate) / 100).toFixed(2));
      subtotal += lineBase;
      totalTax += lineTax;

      processedItems.push({
        id: crypto.randomUUID(),
        productId: item.productId,
        variantId: item.variantId,
        itemName: item.itemName || 'Textile Item',
        variantName: item.variantName || '',
        hsnCode: item.hsnCode || '6302',
        quantity: qty,
        unitPrice,
        taxRate,
        taxAmount: lineTax,
        lineTotal: Number((lineBase + lineTax).toFixed(2)),
        barcodeUnitId: item.barcodeUnitId || null,
        scannedBarcode: item.scannedBarcode || null,
      });

      if (item.barcodeUnitId) {
        db.run("UPDATE barcode_units SET status = 'SOLD', sold_invoice_id = ?, sold_at = ? WHERE id = ?", [
          invoiceId,
          nowIso,
          item.barcodeUnitId,
        ]);
      } else if (item.scannedBarcode) {
        db.run(
          "UPDATE barcode_units SET status = 'SOLD', sold_invoice_id = ?, sold_at = ? WHERE UPPER(barcode) = ?",
          [invoiceId, nowIso, item.scannedBarcode.trim().toUpperCase()]
        );
      }

      db.run('UPDATE product_variants SET current_stock = MAX(0, current_stock - ?) WHERE id = ?', [
        qty,
        item.variantId,
      ]);
    }

    const discountAmount = Number(payload.discountAmount || 0);
    const totalAmount = Math.max(0, Number((subtotal + totalTax - discountAmount).toFixed(2)));
    const cgstAmount = Number((totalTax / 2).toFixed(2));
    const sgstAmount = Number((totalTax - cgstAmount).toFixed(2));

    const payments = payload.payments.map((p) => ({
      id: crypto.randomUUID(),
      method: p.method,
      amount: Number(p.amount),
      transactionRef: p.transactionRef || '',
    }));

    db.run('INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)', ['offline_invoice_seq', String(nextSeq)]);

    db.run(
      `INSERT INTO invoices (
        id, invoice_number, official_invoice_number, request_id, customer_name, customer_phone,
        subtotal, discount_amount, tax_amount, cgst_amount, sgst_amount, total_amount, status,
        items_json, payments_json, sync_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PAID', ?, ?, 'PENDING', ?)`,
      [
        invoiceId,
        provisionalNumber,
        null,
        requestId,
        payload.customerName || 'Walk-in Guest',
        payload.customerPhone || '',
        subtotal,
        discountAmount,
        totalTax,
        cgstAmount,
        sgstAmount,
        totalAmount,
        JSON.stringify(processedItems),
        JSON.stringify(payments),
        nowIso,
      ]
    );

    db.run(
      `INSERT INTO sync_outbox (id, request_id, payload_json, status, attempts, last_error, created_at)
       VALUES (?, ?, ?, 'PENDING', 0, NULL, ?)`,
      [crypto.randomUUID(), requestId, JSON.stringify({ ...payload, requestId }), nowIso]
    );

    db.run('COMMIT');
    persistLocalDb();

    return {
      store: getLocalStore(),
      invoice: {
        id: invoiceId,
        invoiceNumber: provisionalNumber,
        customerName: payload.customerName || 'Walk-in Guest',
        customerPhone: payload.customerPhone || '',
        subtotal,
        discountAmount,
        taxAmount: totalTax,
        totalAmount,
        status: 'PAID',
        createdAt: nowIso,
        items: processedItems,
        payments,
      },
    };
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
}

export function getPendingOutboxItems(): Array<{
  id: string;
  request_id: string;
  payload_json: string;
  attempts: number;
}> {
  return queryAll("SELECT id, request_id, payload_json, attempts FROM sync_outbox WHERE status = 'PENDING' ORDER BY created_at ASC");
}

export function markOutboxSynced(requestId: string, officialInvoiceNumber: string): void {
  const db = getLocalDb();
  db.run("UPDATE sync_outbox SET status = 'SYNCED', last_error = NULL WHERE request_id = ?", [requestId]);
  db.run("UPDATE invoices SET sync_status = 'SYNCED', official_invoice_number = ? WHERE request_id = ?", [
    officialInvoiceNumber,
    requestId,
  ]);
  persistLocalDb();
}

export function markOutboxConflict(requestId: string, errorMessage: string): void {
  const db = getLocalDb();
  db.run("UPDATE sync_outbox SET status = 'CONFLICT', attempts = attempts + 1, last_error = ? WHERE request_id = ?", [
    errorMessage,
    requestId,
  ]);
  db.run("UPDATE invoices SET sync_status = 'CONFLICT' WHERE request_id = ?", [requestId]);
  persistLocalDb();
}

export function bumpOutboxAttempt(requestId: string, errorMessage: string): void {
  const db = getLocalDb();
  db.run('UPDATE sync_outbox SET attempts = attempts + 1, last_error = ? WHERE request_id = ?', [
    errorMessage,
    requestId,
  ]);
  persistLocalDb();
}

export function getSyncStats(): { pendingCount: number; conflictCount: number; lastSyncAt: string | null } {
  const pending = queryOne<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM sync_outbox WHERE status = 'PENDING'");
  const conflict = queryOne<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM sync_outbox WHERE status = 'CONFLICT'");
  const lastSync = queryOne<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'last_sync_at'");
  return {
    pendingCount: Number(pending?.cnt || 0),
    conflictCount: Number(conflict?.cnt || 0),
    lastSyncAt: lastSync?.value || null,
  };
}
