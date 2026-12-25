import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { serializeCsv } from './csv.ts';
import { runKMeansCustomerSegmentation } from './ml/kmeans.ts';
import { runAprioriAffinityMining } from './ml/apriori.ts';
import { runProductDemandForecast } from './ml/randomForest.ts';
import { generatePromotionRecommendations } from './ml/promotionEngine.ts';

function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const CATEGORIES = [
  { name: 'Electronics', description: 'Consumer audio, smart devices, and mobile accessories' },
  { name: 'Footwear', description: 'Performance running, lifestyle, and trail footwear' },
  { name: 'Apparel', description: 'Everyday technical outerwear, knitwear, and athletic apparel' },
  { name: 'Accessories', description: 'Watches, leather bags, eyewear, and everyday carry' },
  { name: 'Home & Living', description: 'Smart kitchen appliances, coffee gear, and home office' },
  { name: 'Fitness & Sports', description: 'Wearables, hydration gear, and recovery equipment' },
];

const PRODUCT_CATALOG: Array<{
  sku: string;
  name: string;
  category: string;
  sellingPrice: number;
  costPrice: number;
  stock: number;
  reorderPoint: number;
  excessThreshold: number;
  demandWeight: number;
}> = [
  // Electronics (10)
  { sku: 'SKU-EL-001', name: 'ProPulse 5G Smartphone', category: 'Electronics', sellingPrice: 749, costPrice: 480, stock: 34, reorderPoint: 25, excessThreshold: 140, demandWeight: 1.55 },
  { sku: 'SKU-EL-002', name: 'ProSound ANC Headphones', category: 'Electronics', sellingPrice: 229, costPrice: 112, stock: 18, reorderPoint: 25, excessThreshold: 150, demandWeight: 1.85 },
  { sku: 'SKU-EL-003', name: 'MagCharge Wireless Pad', category: 'Electronics', sellingPrice: 49, costPrice: 19, stock: 240, reorderPoint: 30, excessThreshold: 160, demandWeight: 1.35 },
  { sku: 'SKU-EL-004', name: 'Lumina 4K Webcam', category: 'Electronics', sellingPrice: 139, costPrice: 68, stock: 210, reorderPoint: 25, excessThreshold: 150, demandWeight: 0.75 },
  { sku: 'SKU-EL-005', name: 'KeyCraft Mechanical Keyboard', category: 'Electronics', sellingPrice: 159, costPrice: 78, stock: 95, reorderPoint: 20, excessThreshold: 140, demandWeight: 1.05 },
  { sku: 'SKU-EL-006', name: 'PulseMini Bluetooth Speaker', category: 'Electronics', sellingPrice: 89, costPrice: 38, stock: 265, reorderPoint: 30, excessThreshold: 170, demandWeight: 0.85 },
  { sku: 'SKU-EL-007', name: 'VoltBank 20K Power Hub', category: 'Electronics', sellingPrice: 65, costPrice: 29, stock: 120, reorderPoint: 25, excessThreshold: 150, demandWeight: 1.15 },
  { sku: 'SKU-EL-008', name: 'AeroCast USB-C Dock', category: 'Electronics', sellingPrice: 119, costPrice: 54, stock: 0, reorderPoint: 20, excessThreshold: 120, demandWeight: 0.9 },
  { sku: 'SKU-EL-009', name: 'SoundWave Earbuds Lite', category: 'Electronics', sellingPrice: 79, costPrice: 33, stock: 195, reorderPoint: 30, excessThreshold: 160, demandWeight: 0.95 },
  { sku: 'SKU-EL-010', name: 'SmartView Tablet Stand', category: 'Electronics', sellingPrice: 45, costPrice: 18, stock: 140, reorderPoint: 25, excessThreshold: 150, demandWeight: 0.7 },

  // Footwear (10)
  { sku: 'SKU-FT-001', name: 'AeroStride Running Shoes', category: 'Footwear', sellingPrice: 145, costPrice: 66, stock: 15, reorderPoint: 30, excessThreshold: 140, demandWeight: 1.95 },
  { sku: 'SKU-FT-002', name: 'TrailBlaze Hiking Boots', category: 'Footwear', sellingPrice: 185, costPrice: 89, stock: 230, reorderPoint: 25, excessThreshold: 150, demandWeight: 0.72 },
  { sku: 'SKU-FT-003', name: 'UrbanWalk Knit Sneakers', category: 'Footwear', sellingPrice: 115, costPrice: 52, stock: 88, reorderPoint: 25, excessThreshold: 140, demandWeight: 1.2 },
  { sku: 'SKU-FT-004', name: 'CloudStep Recovery Slides', category: 'Footwear', sellingPrice: 58, costPrice: 22, stock: 280, reorderPoint: 30, excessThreshold: 160, demandWeight: 0.95 },
  { sku: 'SKU-FT-005', name: 'CourtPro Leather Trainers', category: 'Footwear', sellingPrice: 132, costPrice: 61, stock: 64, reorderPoint: 20, excessThreshold: 130, demandWeight: 1.0 },
  { sku: 'SKU-FT-006', name: 'Velocity Carbon Racers', category: 'Footwear', sellingPrice: 210, costPrice: 118, stock: 14, reorderPoint: 20, excessThreshold: 100, demandWeight: 1.4 },
  { sku: 'SKU-FT-007', name: 'Summit Waterproof Loafers', category: 'Footwear', sellingPrice: 155, costPrice: 74, stock: 190, reorderPoint: 25, excessThreshold: 140, demandWeight: 0.65 },
  { sku: 'SKU-FT-008', name: 'FlexGrip Studio Trainers', category: 'Footwear', sellingPrice: 98, costPrice: 44, stock: 105, reorderPoint: 25, excessThreshold: 140, demandWeight: 0.9 },
  { sku: 'SKU-FT-009', name: 'Nordic Thermal Boots', category: 'Footwear', sellingPrice: 175, costPrice: 86, stock: 0, reorderPoint: 20, excessThreshold: 120, demandWeight: 0.8 },
  { sku: 'SKU-FT-010', name: 'FeatherLite Canvas Slip-Ons', category: 'Footwear', sellingPrice: 72, costPrice: 31, stock: 215, reorderPoint: 30, excessThreshold: 160, demandWeight: 0.78 },

  // Apparel (10)
  { sku: 'SKU-AP-001', name: 'Merino Knit Crewneck', category: 'Apparel', sellingPrice: 118, costPrice: 51, stock: 220, reorderPoint: 25, excessThreshold: 150, demandWeight: 0.88 },
  { sku: 'SKU-AP-002', name: 'StormShield Rain Jacket', category: 'Apparel', sellingPrice: 165, costPrice: 78, stock: 22, reorderPoint: 25, excessThreshold: 140, demandWeight: 1.45 },
  { sku: 'SKU-AP-003', name: 'Compression Crew Socks (3-Pack)', category: 'Apparel', sellingPrice: 32, costPrice: 11, stock: 195, reorderPoint: 35, excessThreshold: 180, demandWeight: 1.65 },
  { sku: 'SKU-AP-004', name: 'TechFleece Zip Hoodie', category: 'Apparel', sellingPrice: 96, costPrice: 42, stock: 110, reorderPoint: 25, excessThreshold: 150, demandWeight: 1.2 },
  { sku: 'SKU-AP-005', name: 'Stretch Chino Trousers', category: 'Apparel', sellingPrice: 88, costPrice: 39, stock: 255, reorderPoint: 30, excessThreshold: 160, demandWeight: 0.74 },
  { sku: 'SKU-AP-006', name: 'Linen Tailored Overshirt', category: 'Apparel', sellingPrice: 105, costPrice: 47, stock: 185, reorderPoint: 25, excessThreshold: 140, demandWeight: 0.68 },
  { sku: 'SKU-AP-007', name: 'Thermal Base Layer Top', category: 'Apparel', sellingPrice: 64, costPrice: 27, stock: 78, reorderPoint: 25, excessThreshold: 140, demandWeight: 1.05 },
  { sku: 'SKU-AP-008', name: 'PaceSetter Running Shorts', category: 'Apparel', sellingPrice: 54, costPrice: 21, stock: 94, reorderPoint: 25, excessThreshold: 150, demandWeight: 1.15 },
  { sku: 'SKU-AP-009', name: 'Alpine Down Puffer Vest', category: 'Apparel', sellingPrice: 142, costPrice: 69, stock: 17, reorderPoint: 20, excessThreshold: 120, demandWeight: 1.25 },
  { sku: 'SKU-AP-010', name: 'Organic Cotton Essential Tee', category: 'Apparel', sellingPrice: 38, costPrice: 14, stock: 310, reorderPoint: 40, excessThreshold: 200, demandWeight: 1.1 },

  // Accessories (9)
  { sku: 'SKU-AC-001', name: 'Chronos Classic Watch', category: 'Accessories', sellingPrice: 245, costPrice: 108, stock: 300, reorderPoint: 25, excessThreshold: 150, demandWeight: 0.65 },
  { sku: 'SKU-AC-002', name: 'Leather Messenger Bag', category: 'Accessories', sellingPrice: 195, costPrice: 86, stock: 245, reorderPoint: 20, excessThreshold: 140, demandWeight: 0.68 },
  { sku: 'SKU-AC-003', name: 'Polarized Aviator Sunglasses', category: 'Accessories', sellingPrice: 125, costPrice: 48, stock: 180, reorderPoint: 25, excessThreshold: 140, demandWeight: 0.85 },
  { sku: 'SKU-AC-004', name: 'RFID Slim Card Wallet', category: 'Accessories', sellingPrice: 52, costPrice: 19, stock: 130, reorderPoint: 30, excessThreshold: 160, demandWeight: 1.1 },
  { sku: 'SKU-AC-005', name: 'Commuter Tech Backpack', category: 'Accessories', sellingPrice: 138, costPrice: 62, stock: 42, reorderPoint: 25, excessThreshold: 130, demandWeight: 1.25 },
  { sku: 'SKU-AC-006', name: 'Braided Magnetic Watch Strap', category: 'Accessories', sellingPrice: 44, costPrice: 16, stock: 215, reorderPoint: 25, excessThreshold: 150, demandWeight: 0.8 },
  { sku: 'SKU-AC-007', name: 'Cashmere Travel Scarf', category: 'Accessories', sellingPrice: 89, costPrice: 39, stock: 195, reorderPoint: 20, excessThreshold: 140, demandWeight: 0.62 },
  { sku: 'SKU-AC-008', name: 'Titanium Key Organizer', category: 'Accessories', sellingPrice: 36, costPrice: 14, stock: 85, reorderPoint: 25, excessThreshold: 140, demandWeight: 0.9 },
  { sku: 'SKU-AC-009', name: 'Weekender Canvas Duffel', category: 'Accessories', sellingPrice: 158, costPrice: 72, stock: 19, reorderPoint: 20, excessThreshold: 130, demandWeight: 1.15 },

  // Home & Living (9)
  { sku: 'SKU-HL-001', name: 'BrewMaster Espresso Machine', category: 'Home & Living', sellingPrice: 349, costPrice: 175, stock: 48, reorderPoint: 20, excessThreshold: 120, demandWeight: 1.25 },
  { sku: 'SKU-HL-002', name: 'Artisan Arabica Beans (1kg)', category: 'Home & Living', sellingPrice: 34, costPrice: 14, stock: 230, reorderPoint: 35, excessThreshold: 170, demandWeight: 1.55 },
  { sku: 'SKU-HL-003', name: 'Nordic Ceramic Desk Lamp', category: 'Home & Living', sellingPrice: 92, costPrice: 41, stock: 225, reorderPoint: 25, excessThreshold: 150, demandWeight: 0.72 },
  { sku: 'SKU-HL-004', name: 'AromaMist Ultrasonic Diffuser', category: 'Home & Living', sellingPrice: 68, costPrice: 28, stock: 185, reorderPoint: 25, excessThreshold: 140, demandWeight: 0.78 },
  { sku: 'SKU-HL-005', name: 'Weighted Linen Throw Blanket', category: 'Home & Living', sellingPrice: 112, costPrice: 52, stock: 95, reorderPoint: 20, excessThreshold: 130, demandWeight: 0.92 },
  { sku: 'SKU-HL-006', name: 'Smart Air Purifier Compact', category: 'Home & Living', sellingPrice: 179, costPrice: 94, stock: 21, reorderPoint: 25, excessThreshold: 120, demandWeight: 1.3 },
  { sku: 'SKU-HL-007', name: 'Bamboo Monitor Riser', category: 'Home & Living', sellingPrice: 59, costPrice: 24, stock: 165, reorderPoint: 25, excessThreshold: 140, demandWeight: 0.85 },
  { sku: 'SKU-HL-008', name: 'Precision Pour-Over Kettle', category: 'Home & Living', sellingPrice: 84, costPrice: 39, stock: 74, reorderPoint: 20, excessThreshold: 130, demandWeight: 1.05 },
  { sku: 'SKU-HL-009', name: 'Vacuum Insulated Tumbler Set', category: 'Home & Living', sellingPrice: 46, costPrice: 18, stock: 260, reorderPoint: 30, excessThreshold: 170, demandWeight: 0.9 },

  // Fitness & Sports (8)
  { sku: 'SKU-FS-001', name: 'Smart Fitness Band Pro', category: 'Fitness & Sports', sellingPrice: 129, costPrice: 56, stock: 275, reorderPoint: 25, excessThreshold: 150, demandWeight: 0.76 },
  { sku: 'SKU-FS-002', name: 'HydroFlask Sport Bottle 32oz', category: 'Fitness & Sports', sellingPrice: 42, costPrice: 16, stock: 155, reorderPoint: 30, excessThreshold: 180, demandWeight: 1.65 },
  { sku: 'SKU-FS-003', name: 'ProGrip Yoga Mat 6mm', category: 'Fitness & Sports', sellingPrice: 74, costPrice: 31, stock: 205, reorderPoint: 25, excessThreshold: 150, demandWeight: 0.84 },
  { sku: 'SKU-FS-004', name: 'DeepTissue Massage Gun', category: 'Fitness & Sports', sellingPrice: 169, costPrice: 79, stock: 16, reorderPoint: 25, excessThreshold: 120, demandWeight: 1.38 },
  { sku: 'SKU-FS-005', name: 'Resistance Band Pro Kit', category: 'Fitness & Sports', sellingPrice: 48, costPrice: 18, stock: 140, reorderPoint: 25, excessThreshold: 150, demandWeight: 1.1 },
  { sku: 'SKU-FS-006', name: 'Adjustable Kettlebell 20kg', category: 'Fitness & Sports', sellingPrice: 135, costPrice: 72, stock: 0, reorderPoint: 15, excessThreshold: 90, demandWeight: 0.95 },
  { sku: 'SKU-FS-007', name: 'SpeedJump Steel Cable Rope', category: 'Fitness & Sports', sellingPrice: 28, costPrice: 10, stock: 240, reorderPoint: 30, excessThreshold: 170, demandWeight: 0.88 },
  { sku: 'SKU-FS-008', name: 'Foam Roller High-Density', category: 'Fitness & Sports', sellingPrice: 39, costPrice: 15, stock: 175, reorderPoint: 25, excessThreshold: 150, demandWeight: 0.82 },
];

const FIRST_NAMES = [
  'Olivia', 'Liam', 'Sophia', 'Noah', 'Ava', 'Ethan', 'Maya', 'Lucas',
  'Isabella', 'Mason', 'Chloe', 'Logan', 'Amelia', 'Jacob', 'Harper', 'Aiden',
  'Ella', 'Elijah', 'Grace', 'James', 'Zoe', 'Benjamin', 'Lily', 'Daniel',
  'Aria', 'Henry', 'Nora', 'Sebastian', 'Hannah', 'Jack', 'Priya', 'Arjun',
  'Sana', 'Rohan', 'Meera', 'Kabir', 'Elena', 'Marcus', 'Clara', 'Julian',
];

const LAST_NAMES = [
  'Carter', 'Patel', 'Bennett', 'Kim', 'Nguyen', 'Brooks', 'Rivera', 'Foster',
  'Sharma', 'Hayes', 'Coleman', 'Singh', 'Diaz', 'Murphy', 'Ward', 'Reed',
  'Bell', 'Cooper', 'Morgan', 'Ross', 'Henderson', 'Flores', 'Price', 'Perry',
];

const LOCATIONS = [
  'New York, NY',
  'San Francisco, CA',
  'Chicago, IL',
  'Austin, TX',
  'Seattle, WA',
  'Boston, MA',
];

const CHANNELS = ['Web', 'Mobile App', 'In-Store POS'];

export function seedDatabaseIfEmpty(db: DatabaseSync, forceReseed = false): { seeded: boolean } {
  const existingCount = db
    .prepare(`SELECT COUNT(*) AS cnt FROM products`)
    .get() as { cnt: number };

  if (existingCount.cnt > 0 && !forceReseed) {
    return { seeded: false };
  }

  if (forceReseed) {
    db.exec('BEGIN');
    try {
      db.exec(`
        DELETE FROM product_affinity_rules;
        DELETE FROM campaigns;
        DELETE FROM campaign_recommendations;
        DELETE FROM demand_forecasts;
        DELETE FROM transaction_items;
        DELETE FROM transactions;
        DELETE FROM promotions;
        DELETE FROM inventory;
        DELETE FROM products;
        DELETE FROM customers;
        DELETE FROM customer_segments;
        DELETE FROM categories;
      `);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  const rng = seededRng(20261214);
  const nowMs = Date.now();
  const dayMs = 86400000;

  db.exec('BEGIN');
  try {
    // 1. Categories
    const insertCat = db.prepare(`INSERT INTO categories (name, description) VALUES (?, ?)`);
    const categoryIdMap = new Map<string, number>();
    for (const c of CATEGORIES) {
      const info = insertCat.run(c.name, c.description);
      categoryIdMap.set(c.name, Number(info.lastInsertRowid));
    }

    // 2. Products & Inventory (56 products)
    const insertProd = db.prepare(`
      INSERT INTO products (sku, name, category_id, selling_price, cost_price, profit_margin_pct, status, is_synthetic)
      VALUES (?, ?, ?, ?, ?, ?, 'Active', 1)
    `);
    const insertInv = db.prepare(`
      INSERT INTO inventory (product_id, available_stock, reorder_point, excess_threshold, warehouse_location)
      VALUES (?, ?, ?, ?, ?)
    `);

    const productRecords: Array<{
      id: number;
      sku: string;
      name: string;
      category: string;
      sellingPrice: number;
      costPrice: number;
      demandWeight: number;
    }> = [];

    const warehouses = ['East Coast Hub', 'West Coast Hub', 'Central Fulfillment Hub'];
    PRODUCT_CATALOG.forEach((p, idx) => {
      const catId = categoryIdMap.get(p.category)!;
      const marginPct = Number((((p.sellingPrice - p.costPrice) / p.sellingPrice) * 100).toFixed(2));
      const info = insertProd.run(
        p.sku,
        p.name,
        catId,
        p.sellingPrice,
        p.costPrice,
        marginPct
      );
      const prodId = Number(info.lastInsertRowid);
      insertInv.run(
        prodId,
        p.stock,
        p.reorderPoint,
        p.excessThreshold,
        warehouses[idx % warehouses.length]
      );
      productRecords.push({
        id: prodId,
        sku: p.sku,
        name: p.name,
        category: p.category,
        sellingPrice: p.sellingPrice,
        costPrice: p.costPrice,
        demandWeight: p.demandWeight,
      });
    });

    const skuToProd = new Map(productRecords.map((p) => [p.sku, p]));

    // 3. Customers (220 synthetic customers with 4 distinct behavioral archetypes)
    const insertCust = db.prepare(`
      INSERT INTO customers (
        external_id, name, email, location, preferred_category,
        recency_days, purchase_frequency, total_spending, avg_order_value,
        discount_usage_rate, total_purchases, is_synthetic
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    interface SeedCustomer {
      id: number;
      externalId: string;
      archetype: 'premium' | 'frequent' | 'budget' | 'inactive';
      preferredCategory: string;
    }

    const seedCustomers: SeedCustomer[] = [];
    for (let i = 1; i <= 220; i++) {
      const extId = `CUST-${String(i).padStart(4, '0')}`;
      const fname = FIRST_NAMES[(i * 7 + Math.floor(rng() * 10)) % FIRST_NAMES.length];
      const lname = LAST_NAMES[(i * 11 + Math.floor(rng() * 7)) % LAST_NAMES.length];
      const fullName = `${fname} ${lname}`;
      const email = `${fname.toLowerCase()}.${lname.toLowerCase()}.${i}@synthetic-retail.example`;
      const location = LOCATIONS[i % LOCATIONS.length];
      const preferredCategory = CATEGORIES[i % CATEGORIES.length].name;

      // 20% Premium, 30% Frequent, 28% Budget, 22% Inactive
      const r = i % 100;
      let archetype: SeedCustomer['archetype'] = 'frequent';
      if (r < 20) archetype = 'premium';
      else if (r < 50) archetype = 'frequent';
      else if (r < 78) archetype = 'budget';
      else archetype = 'inactive';

      const info = insertCust.run(
        extId,
        fullName,
        email,
        location,
        preferredCategory,
        30,
        1,
        0,
        0,
        0,
        0
      );

      seedCustomers.push({
        id: Number(info.lastInsertRowid),
        externalId: extId,
        archetype,
        preferredCategory,
      });
    }

    // 4. Historical Promotions (8 promotions)
    const insertPromo = db.prepare(`
      INSERT INTO promotions (external_id, name, category, discount_pct, start_date, end_date, uplift_pct, status, is_synthetic)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const promoSeeds = [
      { ext: 'PROMO-001', name: 'Summer Audio Week', cat: 'Electronics', disc: 10, startAgo: 155, endAgo: 140, uplift: 24, status: 'Completed' },
      { ext: 'PROMO-002', name: 'Marathon Season Footwear', cat: 'Footwear', disc: 15, startAgo: 130, endAgo: 115, uplift: 32, status: 'Completed' },
      { ext: 'PROMO-003', name: 'Autumn Layering Event', cat: 'Apparel', disc: 15, startAgo: 100, endAgo: 86, uplift: 27, status: 'Completed' },
      { ext: 'PROMO-004', name: 'Watch & Leather Showcase', cat: 'Accessories', disc: 20, startAgo: 78, endAgo: 64, uplift: 35, status: 'Completed' },
      { ext: 'PROMO-005', name: 'Work-From-Home Refresh', cat: 'Home & Living', disc: 10, startAgo: 58, endAgo: 45, uplift: 21, status: 'Completed' },
      { ext: 'PROMO-006', name: 'Active Recovery Weekend', cat: 'Fitness & Sports', disc: 15, startAgo: 38, endAgo: 28, uplift: 29, status: 'Completed' },
      { ext: 'PROMO-007', name: 'Cyber Electronics Preview', cat: 'Electronics', disc: 15, startAgo: 20, endAgo: 10, uplift: 33, status: 'Completed' },
      { ext: 'PROMO-008', name: 'Winter Accessories Warmup', cat: 'Accessories', disc: 15, startAgo: 6, endAgo: -10, uplift: 26, status: 'Active' },
    ];

    const promoRecords: Array<{
      id: number;
      category: string;
      discountPct: number;
      startDate: string;
      endDate: string;
    }> = [];

    for (const pr of promoSeeds) {
      const startDate = new Date(nowMs - pr.startAgo * dayMs).toISOString().slice(0, 10);
      const endDate = new Date(nowMs - pr.endAgo * dayMs).toISOString().slice(0, 10);
      const info = insertPromo.run(
        pr.ext,
        pr.name,
        pr.cat,
        pr.disc,
        startDate,
        endDate,
        pr.uplift,
        pr.status
      );
      promoRecords.push({
        id: Number(info.lastInsertRowid),
        category: pr.cat,
        discountPct: pr.disc,
        startDate,
        endDate,
      });
    }

    // 5. Transactions (1,280+ transactions across 180 days with realistic patterns & basket affinities)
    const insertTx = db.prepare(`
      INSERT INTO transactions (
        external_id, customer_id, transaction_date, total_amount,
        discount_applied_pct, promotion_id, channel, is_synthetic
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const insertTxItem = db.prepare(`
      INSERT INTO transaction_items (
        transaction_id, product_id, quantity, unit_price, unit_cost, line_total
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    // Weighted product picker
    const weightedPool: typeof productRecords = [];
    for (const p of productRecords) {
      const copies = Math.max(1, Math.round(p.demandWeight * 6));
      for (let c = 0; c < copies; c++) {
        weightedPool.push(p);
      }
    }

    // Strong co-purchase pairs for authentic Apriori rule discovery
    const affinityPairs: Array<[string, string, number]> = [
      ['SKU-EL-001', 'SKU-EL-002', 0.62], // Smartphone -> ANC Headphones
      ['SKU-EL-001', 'SKU-EL-003', 0.48], // Smartphone -> MagCharge Pad
      ['SKU-FT-001', 'SKU-AP-003', 0.58], // Running Shoes -> Compression Socks
      ['SKU-FT-001', 'SKU-FS-002', 0.45], // Running Shoes -> HydroFlask
      ['SKU-HL-001', 'SKU-HL-002', 0.68], // Espresso Machine -> Arabica Beans
      ['SKU-AP-002', 'SKU-AC-005', 0.42], // Rain Jacket -> Commuter Backpack
    ];

    let txSeq = 1;
    const txCsvRows: Array<Record<string, string | number>> = [];

    for (const cust of seedCustomers) {
      let txCount = 4;
      let minDaysAgo = 1;
      let maxDaysAgo = 175;
      let discProb = 0.25;
      let qtyMax = 2;

      if (cust.archetype === 'premium') {
        txCount = 6 + Math.floor(rng() * 4);
        minDaysAgo = 2;
        maxDaysAgo = 140;
        discProb = 0.14;
        qtyMax = 3;
      } else if (cust.archetype === 'frequent') {
        txCount = 7 + Math.floor(rng() * 5);
        minDaysAgo = 1;
        maxDaysAgo = 165;
        discProb = 0.32;
        qtyMax = 2;
      } else if (cust.archetype === 'budget') {
        txCount = 4 + Math.floor(rng() * 4);
        minDaysAgo = 4;
        maxDaysAgo = 175;
        discProb = 0.78;
        qtyMax = 2;
      } else {
        // Inactive: last purchase 75–175 days ago, fewer orders
        txCount = 2 + Math.floor(rng() * 2);
        minDaysAgo = 78;
        maxDaysAgo = 178;
        discProb = 0.38;
        qtyMax = 1;
      }

      for (let t = 0; t < txCount; t++) {
        const daysAgo = minDaysAgo + Math.floor(rng() * (maxDaysAgo - minDaysAgo + 1));
        const txDate = new Date(nowMs - daysAgo * dayMs).toISOString().slice(0, 10);

        // Choose anchor product (biased toward preferred category & higher price for premium)
        const catPool = weightedPool.filter((p) =>
          cust.archetype === 'premium'
            ? p.sellingPrice >= 90 && (rng() < 0.65 ? p.category === cust.preferredCategory : true)
            : rng() < 0.55
            ? p.category === cust.preferredCategory
            : true
        );
        const anchorPool = catPool.length > 0 ? catPool : weightedPool;
        const primary = anchorPool[Math.floor(rng() * anchorPool.length)];

        const basket: Array<{ prod: (typeof productRecords)[0]; qty: number }> = [
          {
            prod: primary,
            qty: 1 + (cust.archetype === 'premium' && rng() < 0.45 ? 1 : Math.floor(rng() * qtyMax)),
          },
        ];

        // Inject real market-basket co-purchases
        for (const [antSku, conSku, prob] of affinityPairs) {
          if (primary.sku === antSku && rng() < prob) {
            const companion = skuToProd.get(conSku);
            if (companion && !basket.some((b) => b.prod.id === companion.id)) {
              basket.push({ prod: companion, qty: 1 });
            }
          }
        }

        // Occasional extra basket item
        if (basket.length === 1 && rng() < 0.25) {
          const extra = weightedPool[Math.floor(rng() * weightedPool.length)];
          if (extra.id !== primary.id) {
            basket.push({ prod: extra, qty: 1 });
          }
        }

        // Check active promotion for anchor category or budget buyer discount
        const activePromo = promoRecords.find(
          (pr) =>
            pr.category === primary.category &&
            txDate >= pr.startDate &&
            txDate <= pr.endDate
        );

        let discountPct = 0;
        let promoId: number | null = null;
        if (activePromo && rng() < 0.72) {
          discountPct = activePromo.discountPct;
          promoId = activePromo.id;
        } else if (rng() < discProb) {
          discountPct = cust.archetype === 'budget' ? [10, 15, 20][Math.floor(rng() * 3)] : 10;
        }

        let totalAmount = 0;
        for (const item of basket) {
          const effectiveUnit = item.prod.sellingPrice * (1 - discountPct / 100);
          totalAmount += effectiveUnit * item.qty;
        }
        totalAmount = Number(totalAmount.toFixed(2));

        const txExtId = `TX-${String(txSeq).padStart(5, '0')}`;
        txSeq++;
        const channel = CHANNELS[Math.floor(rng() * CHANNELS.length)];

        const txInfo = insertTx.run(
          txExtId,
          cust.id,
          txDate,
          totalAmount,
          discountPct,
          promoId,
          channel
        );
        const txId = Number(txInfo.lastInsertRowid);

        for (const item of basket) {
          const unitPrice = Number((item.prod.sellingPrice * (1 - discountPct / 100)).toFixed(2));
          const lineTotal = Number((unitPrice * item.qty).toFixed(2));
          insertTxItem.run(
            txId,
            item.prod.id,
            item.qty,
            unitPrice,
            item.prod.costPrice,
            lineTotal
          );

          if (txCsvRows.length < 1500) {
            txCsvRows.push({
              external_id: txExtId,
              customer_external_id: cust.externalId,
              product_sku: item.prod.sku,
              quantity: item.qty,
              transaction_date: txDate,
              discount_applied_pct: discountPct,
              channel,
            });
          }
        }
      }
    }

    // 6. Seed 6 initial campaigns across lifecycle statuses
    const insertCampaign = db.prepare(`
      INSERT INTO campaigns (
        name, product_id, target_segment, discount_pct, start_date, end_date,
        expected_revenue, expected_profit, actual_revenue, actual_profit, status, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Synthetic Seed')
    `);

    const campaignSeeds = [
      {
        name: 'Chronos Watch Re-Engagement 15%',
        sku: 'SKU-AC-001',
        seg: 'Inactive Customers',
        disc: 15,
        startOffset: -5,
        endOffset: 20,
        expRev: 14577.5,
        expProf: 7017.5,
        actRev: 5414.5,
        actProf: 2606.5,
        status: 'Active',
      },
      {
        name: 'Wireless Pad Bundle Booster 10%',
        sku: 'SKU-EL-003',
        seg: 'Frequent Buyers',
        disc: 10,
        startOffset: -8,
        endOffset: 14,
        expRev: 4851.0,
        expProf: 2761.0,
        actRev: 2116.8,
        actProf: 1204.8,
        status: 'Active',
      },
      {
        name: 'Leather Messenger Clearance 20%',
        sku: 'SKU-AC-002',
        seg: 'Budget Shoppers',
        disc: 20,
        startOffset: -45,
        endOffset: -20,
        expRev: 9672.0,
        expProf: 4340.0,
        actRev: 10140.0,
        actProf: 4550.0,
        status: 'Completed',
      },
      {
        name: 'Smart Fitness Band Winter Offer',
        sku: 'SKU-FS-001',
        seg: 'Budget Shoppers',
        disc: 15,
        startOffset: 3,
        endOffset: 28,
        expRev: 7894.8,
        expProf: 3862.8,
        actRev: null,
        actProf: null,
        status: 'Approved',
      },
      {
        name: 'TrailBlaze Boots Seasonal Push',
        sku: 'SKU-FT-002',
        seg: 'Inactive Customers',
        disc: 15,
        startOffset: 5,
        endOffset: 30,
        expRev: 8806.0,
        expProf: 3822.0,
        actRev: null,
        actProf: null,
        status: 'Pending Approval',
      },
      {
        name: 'Merino Knitwear VIP Preview',
        sku: 'SKU-AP-001',
        seg: 'Premium Customers',
        disc: 10,
        startOffset: 10,
        endOffset: 25,
        expRev: 6372.0,
        expProf: 3312.0,
        actRev: null,
        actProf: null,
        status: 'Draft',
      },
    ];

    for (const cs of campaignSeeds) {
      const prod = skuToProd.get(cs.sku);
      if (!prod) continue;
      const start = new Date(nowMs + cs.startOffset * dayMs).toISOString().slice(0, 10);
      const end = new Date(nowMs + cs.endOffset * dayMs).toISOString().slice(0, 10);
      insertCampaign.run(
        cs.name,
        prod.id,
        cs.seg,
        cs.disc,
        start,
        end,
        cs.expRev,
        cs.expProf,
        cs.actRev,
        cs.actProf,
        cs.status
      );
    }

    db.exec('COMMIT');

    // Export synthetic CSV files into /datasets/ for inspection & template downloads
    writeDatasetCsvFiles(db, txCsvRows);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  // Run genuine ML pipelines on the seeded database
  runKMeansCustomerSegmentation(db, 4);
  runAprioriAffinityMining(db, 0.012, 0.22, 1.12);

  // Train Random Forest forecasts for top 18 products upfront; others compute on demand
  const firstProducts = db
    .prepare(`SELECT id FROM products ORDER BY id ASC LIMIT 18`)
    .all() as Array<{ id: number }>;
  for (const p of firstProducts) {
    runProductDemandForecast(db, p.id, 30);
  }

  generatePromotionRecommendations(db);

  return { seeded: true };
}

function writeDatasetCsvFiles(
  db: DatabaseSync,
  txCsvRows: Array<Record<string, string | number>>
): void {
  const datasetsDir = path.resolve(process.cwd(), 'datasets');
  if (!fs.existsSync(datasetsDir)) {
    fs.mkdirSync(datasetsDir, { recursive: true });
  }

  const customers = db
    .prepare(
      `SELECT external_id, name, email, location, preferred_category FROM customers ORDER BY id`
    )
    .all() as Array<Record<string, unknown>>;
  fs.writeFileSync(
    path.join(datasetsDir, 'customers.csv'),
    serializeCsv(['external_id', 'name', 'email', 'location', 'preferred_category'], customers)
  );

  const products = db
    .prepare(
      `SELECT p.sku, p.name, c.name AS category, p.selling_price, p.cost_price, p.status
       FROM products p JOIN categories c ON c.id = p.category_id ORDER BY p.id`
    )
    .all() as Array<Record<string, unknown>>;
  fs.writeFileSync(
    path.join(datasetsDir, 'products.csv'),
    serializeCsv(['sku', 'name', 'category', 'selling_price', 'cost_price', 'status'], products)
  );

  const inventory = db
    .prepare(
      `SELECT p.sku AS product_sku, i.available_stock, i.reorder_point, i.excess_threshold, i.warehouse_location
       FROM inventory i JOIN products p ON p.id = i.product_id ORDER BY p.id`
    )
    .all() as Array<Record<string, unknown>>;
  fs.writeFileSync(
    path.join(datasetsDir, 'inventory.csv'),
    serializeCsv(
      ['product_sku', 'available_stock', 'reorder_point', 'excess_threshold', 'warehouse_location'],
      inventory
    )
  );

  const promotions = db
    .prepare(
      `SELECT external_id, name, category, discount_pct, start_date, end_date, uplift_pct, status
       FROM promotions ORDER BY id`
    )
    .all() as Array<Record<string, unknown>>;
  fs.writeFileSync(
    path.join(datasetsDir, 'promotions.csv'),
    serializeCsv(
      ['external_id', 'name', 'category', 'discount_pct', 'start_date', 'end_date', 'uplift_pct', 'status'],
      promotions
    )
  );

  fs.writeFileSync(
    path.join(datasetsDir, 'transactions.csv'),
    serializeCsv(
      [
        'external_id',
        'customer_external_id',
        'product_sku',
        'quantity',
        'transaction_date',
        'discount_applied_pct',
        'channel',
      ],
      txCsvRows
    )
  );
}
