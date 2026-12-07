import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { db, pool } from './index.js';
import { stores, users, categories, products, productVariants } from './schema.js';

async function seed() {
  console.log('Seeding Krunnex Textile POS database...');

  // 1. Ensure default store exists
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

  // 2. Ensure admin and cashier users exist
  const adminEmail = 'admin@krunnex.com';
  const [existingAdmin] = await db.select().from(users).where(eq(users.email, adminEmail));
  if (!existingAdmin) {
    const adminHash = await bcrypt.hash('admin123', 10);
    const cashierHash = await bcrypt.hash('cashier123', 10);
    await db.insert(users).values([
      {
        storeId: store.id,
        name: 'Store Admin',
        email: adminEmail,
        passwordHash: adminHash,
        role: 'admin',
      },
      {
        storeId: store.id,
        name: 'Counter Cashier',
        email: 'cashier@krunnex.com',
        passwordHash: cashierHash,
        role: 'cashier',
      },
    ]);
    console.log('Created users: admin@krunnex.com (admin123), cashier@krunnex.com (cashier123)');
  }

  // 3. Seed textile categories & products if empty
  const existingCats = await db.select().from(categories).where(eq(categories.storeId, store.id));
  if (existingCats.length === 0) {
    const insertedCats = await db
      .insert(categories)
      .values([
        { storeId: store.id, name: 'Bed Sheets', description: '400TC Egyptian Cotton, Percale & Sateen Sheets', sortOrder: 1 },
        { storeId: store.id, name: 'Bed Covers & Spreads', description: 'Artisanal Dabu, Kantha Quilts & Coverlets', sortOrder: 2 },
        { storeId: store.id, name: 'Dupattas & Stoles', description: 'Pure Chanderi Silk, Kota Doria & Mulmul Stoles', sortOrder: 3 },
        { storeId: store.id, name: 'Kids Quilts & Dohars', description: 'Organic Mulmul Dohars & All-Season AC Quilts', sortOrder: 4 },
        { storeId: store.id, name: 'Kurtis & Ethnic', description: 'Handblock Mulmul & Festive Chanderi Kurtis', sortOrder: 5 },
      ])
      .returning();

    const catByName = Object.fromEntries(insertedCats.map((c) => [c.name, c.id]));

    const seedProducts = [
      {
        categoryId: catByName['Bed Sheets'],
        name: 'Egyptian Cotton Bedsheet (King 108"x108")',
        description: '400TC satin weave Egyptian cotton bedsheet with 2 matching pillow shams.',
        sku: 'KRN-BS-KNG-001',
        barcode: 'KRN-BS-KNG-001',
        fabric: '100% Egyptian Cotton (400TC)',
        hsnCode: '6302',
        brand: 'Krunnex Living',
        mrp: '3499.00',
        basePrice: '2699.00',
        taxRate: '5.00',
        imageUrl: 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=500&auto=format&fit=crop&q=80',
        variants: [
          { name: 'King (108"x108") - Sage Olive', sizeLabel: 'King 108x108', sku: 'KRN-BS-KNG-001', barcode: 'KRN-BS-KNG-001', color: 'Sage Olive', threadCount: '400TC', dimensions: '108" x 108"', mrp: '3499.00', price: '2699.00', currentStock: 14, displayOrder: 1 },
          { name: 'Queen (90"x100") - Sage Olive', sizeLabel: 'Queen 90x100', sku: 'KRN-BS-QUN-002', barcode: 'KRN-BS-QUN-002', color: 'Sage Olive', threadCount: '400TC', dimensions: '90" x 100"', mrp: '2999.00', price: '2299.00', currentStock: 8, displayOrder: 2 },
          { name: 'King (108"x108") - Ivory White', sizeLabel: 'King 108x108', sku: 'KRN-BS-KNG-003', barcode: 'KRN-BS-KNG-003', color: 'Ivory White', threadCount: '400TC', dimensions: '108" x 108"', mrp: '3499.00', price: '2699.00', currentStock: 11, displayOrder: 3 },
        ],
      },
      {
        categoryId: catByName['Bed Covers & Spreads'],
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
          { name: 'King - Indigo Dabu', sizeLabel: 'King 108x108', sku: 'KRN-BC-KNT-004', barcode: 'KRN-BC-KNT-004', color: 'Indigo', threadCount: '220TC', dimensions: '108" x 108"', mrp: '4999.00', price: '3899.00', currentStock: 6, displayOrder: 1 },
          { name: 'King - Terracotta Rust', sizeLabel: 'King 108x108', sku: 'KRN-BC-KNT-005', barcode: 'KRN-BC-KNT-005', color: 'Terracotta', threadCount: '220TC', dimensions: '108" x 108"', mrp: '4999.00', price: '3899.00', currentStock: 5, displayOrder: 2 },
        ],
      },
      {
        categoryId: catByName['Dupattas & Stoles'],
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
          { name: '2.5m - Crimson Gold', sizeLabel: '2.5m', sku: 'KRN-DP-CHN-006', barcode: 'KRN-DP-CHN-006', color: 'Crimson Gold', dimensions: '2.5m x 1.1m', mrp: '2499.00', price: '1950.00', currentStock: 18, displayOrder: 1 },
          { name: '2.5m - Emerald Mint', sizeLabel: '2.5m', sku: 'KRN-DP-CHN-007', barcode: 'KRN-DP-CHN-007', color: 'Emerald Mint', dimensions: '2.5m x 1.1m', mrp: '2499.00', price: '1950.00', currentStock: 12, displayOrder: 2 },
        ],
      },
      {
        categoryId: catByName['Kids Quilts & Dohars'],
        name: 'Organic Mulmul 3-Layer Kids Dohar',
        description: 'Ultra-breathable 100% organic mulmul cotton AC blanket for kids.',
        sku: 'KRN-KD-MUL-008',
        barcode: 'KRN-KD-MUL-008',
        fabric: '100% Organic Mulmul',
        hsnCode: '6301',
        brand: 'Krunnex Junior',
        mrp: '1699.00',
        basePrice: '1299.00',
        taxRate: '5.00',
        imageUrl: 'https://images.unsplash.com/photo-1519689680058-324335c77eba?w=500&auto=format&fit=crop&q=80',
        variants: [
          { name: 'Single (60"x90") - Pastel Sky', sizeLabel: '60x90', sku: 'KRN-KD-MUL-008', barcode: 'KRN-KD-MUL-008', color: 'Pastel Sky', dimensions: '60" x 90"', mrp: '1699.00', price: '1299.00', currentStock: 20, displayOrder: 1 },
        ],
      },
      {
        categoryId: catByName['Kurtis & Ethnic'],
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
          { name: 'M - Bagru Floral', sizeLabel: 'M', sku: 'KRN-KR-HND-009-M', barcode: 'KRN-KR-HND-009-M', color: 'Mustard Floral', mrp: '1899.00', price: '1499.00', currentStock: 9, displayOrder: 1 },
          { name: 'L - Bagru Floral', sizeLabel: 'L', sku: 'KRN-KR-HND-009-L', barcode: 'KRN-KR-HND-009-L', color: 'Mustard Floral', mrp: '1899.00', price: '1499.00', currentStock: 7, displayOrder: 2 },
        ],
      },
    ];

    for (const p of seedProducts) {
      const { variants, ...prodData } = p;
      const [insertedProd] = await db
        .insert(products)
        .values({ storeId: store.id, ...prodData })
        .returning();

      await db.insert(productVariants).values(
        variants.map((v) => ({
          productId: insertedProd.id,
          ...v,
        }))
      );
    }

    console.log(`Seeded ${insertedCats.length} categories and ${seedProducts.length} textile products.`);
  } else {
    console.log('Catalog already seeded, skipping.');
  }
}

seed()
  .then(async () => {
    await pool.end();
    console.log('Seed completed.');
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('Seed failed:', err);
    await pool.end();
    process.exit(1);
  });
