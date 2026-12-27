import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import initSqlJs, { type Database } from 'sql.js';

let dbInstance: Database | null = null;
let dbFilePath = '';

function resolveWasmPath(): string {
  const localDist = path.join(__dirname, 'sql-wasm.wasm');
  if (fs.existsSync(localDist)) return localDist;
  const nodeModulesWasm = path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  if (fs.existsSync(nodeModulesWasm)) return nodeModulesWasm;
  return require.resolve('sql.js/dist/sql-wasm.wasm');
}

export async function initLocalDb(): Promise<Database> {
  if (dbInstance) return dbInstance;

  const userDataDir = app.getPath('userData');
  fs.mkdirSync(userDataDir, { recursive: true });
  dbFilePath = path.join(userDataDir, 'pos-local.db');

  const wasmPath = resolveWasmPath();
  const SQL = await initSqlJs({
    locateFile: () => wasmPath,
  });

  if (fs.existsSync(dbFilePath)) {
    const fileBuffer = fs.readFileSync(dbFilePath);
    dbInstance = new SQL.Database(fileBuffer);
  } else {
    dbInstance = new SQL.Database();
  }

  dbInstance.run(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      parent_id TEXT,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      category_id TEXT,
      subcategory_id TEXT,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      sku TEXT DEFAULT '',
      barcode TEXT DEFAULT '',
      fabric TEXT DEFAULT '',
      hsn_code TEXT DEFAULT '6302',
      brand TEXT DEFAULT 'Duppati',
      mrp REAL DEFAULT 0,
      base_price REAL DEFAULT 0,
      tax_rate REAL DEFAULT 5.0,
      tracking_mode TEXT DEFAULT 'SERIALIZED',
      image_url TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS product_variants (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      name TEXT NOT NULL,
      size_label TEXT DEFAULT '',
      sku TEXT DEFAULT '',
      barcode TEXT DEFAULT '',
      color TEXT DEFAULT '',
      thread_count TEXT DEFAULT '',
      dimensions TEXT DEFAULT '',
      mrp REAL DEFAULT 0,
      price REAL DEFAULT 0,
      current_stock INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      display_order INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS barcode_units (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      variant_id TEXT NOT NULL,
      barcode TEXT NOT NULL UNIQUE,
      status TEXT DEFAULT 'AVAILABLE',
      sold_invoice_id TEXT,
      sold_at TEXT
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      id TEXT PRIMARY KEY,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      invoice_number TEXT NOT NULL,
      official_invoice_number TEXT,
      request_id TEXT UNIQUE,
      customer_name TEXT DEFAULT 'Walk-in Guest',
      customer_phone TEXT DEFAULT '',
      subtotal REAL DEFAULT 0,
      discount_amount REAL DEFAULT 0,
      tax_amount REAL DEFAULT 0,
      cgst_amount REAL DEFAULT 0,
      sgst_amount REAL DEFAULT 0,
      total_amount REAL DEFAULT 0,
      status TEXT DEFAULT 'PAID',
      items_json TEXT NOT NULL,
      payments_json TEXT NOT NULL,
      sync_status TEXT DEFAULT 'PENDING',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_outbox (
      id TEXT PRIMARY KEY,
      request_id TEXT UNIQUE NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT DEFAULT 'PENDING',
      attempts INTEGER DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);
    CREATE INDEX IF NOT EXISTS idx_barcode_units_code ON barcode_units(barcode);
    CREATE INDEX IF NOT EXISTS idx_outbox_status ON sync_outbox(status);
  `);

  persistLocalDb();
  return dbInstance;
}

export function getLocalDb(): Database {
  if (!dbInstance) {
    throw new Error('Local SQLite DB has not been initialized yet');
  }
  return dbInstance;
}

export function persistLocalDb(): void {
  if (!dbInstance || !dbFilePath) return;
  const binary = dbInstance.export();
  const tmpPath = `${dbFilePath}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.from(binary));
  fs.renameSync(tmpPath, dbFilePath);
}
