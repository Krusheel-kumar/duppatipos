import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { db, pool } from './index.js';
import {
  barcodeUnits,
  categories,
  invoiceCounters,
  products,
  productVariants,
  stores,
  users,
} from './schema.js';
import { generateUniqueBarcode } from '../utils/barcodeGenerator.js';

async function seed() {
  console.log('Seeding Duppati Textile POS database...');

  let [store] = await db.select().from(stores).limit(1);
  if (!store) {
    [store] = await db
      .insert(stores)
      .values({
        name: 'DUPPATI (Krunnex Textiles)',
        address: 'Road No. 36, Jubilee Hills, Hyderabad',
        gstin: '36AABCU9603R1ZM',
        phone: '+91 98765 43210',
        invoicePrefix: 'INV',
      })
      .returning();
    console.log('Created store:', store.name);
  }

  const currentYear = new Date().getFullYear();
  const existingCounters = await db
    .select()
    .from(invoiceCounters)
    .where(eq(invoiceCounters.storeId, store.id));
  if (existingCounters.length === 0) {
    await db.insert(invoiceCounters).values({
      storeId: store.id,
      year: currentYear,
      lastSeq: 0,
    });
  }

  const adminEmail = 'admin@krunnex.com';
  const [existingAdmin] = await db.select().from(users).where(eq(users.email, adminEmail));
  if (!existingAdmin) {
    const adminHash = await bcrypt.hash('admin123', 10);
    const cashierHash = await bcrypt.hash('cashier123', 10);
    await db.insert(users).values([
      { storeId: store.id, name: 'Store Admin', email: adminEmail, passwordHash: adminHash, role: 'admin' },
      { storeId: store.id, name: 'Counter Cashier', email: 'cashier@krunnex.com', passwordHash: cashierHash, role: 'cashier' },
    ]);
    console.log('Created users: admin@krunnex.com, cashier@krunnex.com');
  }

  const existingCats = await db.select().from(categories).where(eq(categories.storeId, store.id));
  if (existingCats.length === 0) {
    const mainCats = await db
      .insert(categories)
      .values([
        { storeId: store.id, name: 'Bed Sheets', description: 'Luxury cotton, percale & sateen sheets', sortOrder: 1 },
        { storeId: store.id, name: 'Bed Covers & Spreads', description: 'Artisanal Dabu, Kantha & Coverlets', sortOrder: 2 },
        { storeId: store.id, name: 'Dupattas & Stoles', description: 'Pure Chanderi Silk, Kota Doria & Mulmul', sortOrder: 3 },
        { storeId: store.id, name: 'Kids Quilts & Dohars', description: 'Organic Mulmul Dohars & AC Quilts', sortOrder: 4 },
        { storeId: store.id, name: 'Kurtis & Ethnic', description: 'Handblock Mulmul & Festive Kurtis', sortOrder: 5 },
      ])
      .returning();

    const catByName = Object.fromEntries(mainCats.map((c) => [c.name, c.id]));

    const subCats = await db
      .insert(categories)
      .values([
        { storeId: store.id, parentId: catByName['Bed Sheets'], name: '400TC Egyptian Cotton', sortOrder: 1 },
        { storeId: store.id, parentId: catByName['Bed Sheets'], name: '300TC Organic Percale', sortOrder: 2 },
        { storeId: store.id, parentId: catByName['Bed Covers & Spreads'], name: 'Kantha Stitch', sortOrder: 1 },
        { storeId: store.id, parentId: catByName['Dupattas & Stoles'], name: 'Chanderi Silk Zari', sortOrder: 1 },
        { storeId: store.id, parentId: catByName['Kurtis & Ethnic'], name: 'Handblock Mulmul', sortOrder: 1 },
      ])
      .returning();

    const subByName = Object.fromEntries(subCats.map((c) => [c.name, c.id]));

    const seedProducts = [
      {
        categoryId: catByName['Bed Sheets'],
        subcategoryId: subByName['400TC Egyptian Cotton'],
        name: 'Egyptian Cotton Bedsheet (King 108"x108")',
        description: '400TC satin weave Egyptian cotton bedsheet with 2 matching pillow shams.',
        sku: 'KRN-BS-KNG-001',
        barcode: 'KRN-BS-KNG-001',
        fabric: '100% Egyptian Cotton (400TC)',
        hsnCode: '6302',
        brand: 'Duppati Living',
        mrp: '3499.00',
        basePrice: '2699.00',
        taxRate: '5.00',
        imageUrl: 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=500&auto=format&fit=crop&q=80',
        variants: [
          { name: 'King (108"x108") - Sage Olive', sizeLabel: 'King 108x108', sku: 'KRN-BS-KNG-001', barcode: 'KRN-BS-KNG-001', color: 'Sage Olive', threadCount: '400TC', dimensions: '108" x 108"', mrp: '3499.00', price: '2699.00', currentStock: 5, displayOrder: 1 },
          { name: 'Queen (90"x100") - Sage Olive', sizeLabel: 'Queen 90x100', sku: 'KRN-BS-QUN-002', barcode: 'KRN-BS-QUN-002', color: 'Sage Olive', threadCount: '400TC', dimensions: '90" x 100"', mrp: '2999.00', price: '2299.00', currentStock: 4, displayOrder: 2 },
        ],
      },
      {
        categoryId: catByName['Bed Covers & Spreads'],
        subcategoryId: subByName['Kantha Stitch'],
        name: 'Handcrafted Kantha Stitch Bedspread',
        description: 'Reversible pure cotton Kantha quilt bedspread with artisanal running stitch.',
        sku: 'KRN-BC-KNT-004',
        barcode: 'KRN-BC-KNT-004',
        fabric: '100% Handloom Cotton',
        hsnCode: '6304',
        brand: 'Duppati Artisanal',
        mrp: '4999.00',
        basePrice: '3899.00',
        taxRate: '5.00',
        imageUrl: 'https://images.unsplash.com/photo-1616627561950-9f746e330187?w=500&auto=format&fit=crop&q=80',
        variants: [
          { name: 'King - Indigo Dabu', sizeLabel: 'King 108x108', sku: 'KRN-BC-KNT-004', barcode: 'KRN-BC-KNT-004', color: 'Indigo', threadCount: '220TC', dimensions: '108" x 108"', mrp: '4999.00', price: '3899.00', currentStock: 3, displayOrder: 1 },
        ],
      },
      {
        categoryId: catByName['Dupattas & Stoles'],
        subcategoryId: subByName['Chanderi Silk Zari'],
        name: 'Pure Chanderi Silk Zari Dupatta',
        description: 'Lightweight handwoven Chanderi silk-cotton dupatta with zari border.',
        sku: 'KRN-DP-CHN-006',
        barcode: 'KRN-DP-CHN-006',
        fabric: 'Chanderi Silk Cotton',
        hsnCode: '5007',
        brand: 'Duppati Heritage',
        mrp: '2499.00',
        basePrice: '1950.00',
        taxRate: '5.00',
        imageUrl: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?w=500&auto=format&fit=crop&q=80',
        variants: [
          { name: '2.5m - Crimson Gold', sizeLabel: '2.5m', sku: 'KRN-DP-CHN-006', barcode: 'KRN-DP-CHN-006', color: 'Crimson Gold', dimensions: '2.5m x 1.1m', mrp: '2499.00', price: '1950.00', currentStock: 4, displayOrder: 1 },
        ],
      },
      {
        categoryId: catByName['Kurtis & Ethnic'],
        subcategoryId: subByName['Handblock Mulmul'],
        name: 'Jaipur Handblock Mulmul Kurti',
        description: 'Soft summer-friendly handblock printed cotton kurti.',
        sku: 'KRN-KR-HND-009',
        barcode: 'KRN-KR-HND-009',
        fabric: 'Pure Cotton Mulmul',
        hsnCode: '6206',
        brand: 'Duppati Pret',
        mrp: '1899.00',
        basePrice: '1499.00',
        taxRate: '12.00',
        imageUrl: 'https://images.unsplash.com/photo-1583391733956-6c78276477e2?w=500&auto=format&fit=crop&q=80',
        variants: [
          { name: 'M - Bagru Floral', sizeLabel: 'M', sku: 'KRN-KR-HND-009-M', barcode: 'KRN-KR-HND-009-M', color: 'Mustard Floral', mrp: '1899.00', price: '1499.00', currentStock: 4, displayOrder: 1 },
        ],
      },
    ];

    for (const p of seedProducts) {
      const { variants, ...prodData } = p;
      const [insertedProd] = await db.insert(products).values({ storeId: store.id, ...prodData }).returning();
      for (const v of variants) {
        const [insertedVar] = await db
          .insert(productVariants)
          .values({ productId: insertedProd.id, ...v })
          .returning();

        // Generate active piece barcodes for each unit in stock
        const unitRows = Array.from({ length: v.currentStock }, (_, idx) => ({
          storeId: store.id,
          productId: insertedProd.id,
          variantId: insertedVar.id,
          barcode: idx === 0 && v.barcode ? v.barcode : generateUniqueBarcode('DUP'),
          status: 'AVAILABLE' as const,
        }));
        if (unitRows.length > 0) {
          await db.insert(barcodeUnits).values(unitRows);
        }
      }
    }

    console.log('Seeded categories, sub-categories, products, and active piece barcodes.');
  }
}

seed()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('Seed failed:', err);
    await pool.end();
    process.exit(1);
  });
