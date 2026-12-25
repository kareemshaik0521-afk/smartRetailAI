import type { DatabaseSync } from 'node:sqlite';
import { parseCsv } from './csv.ts';
import { runKMeansCustomerSegmentation } from './ml/kmeans.ts';
import { runAprioriAffinityMining } from './ml/apriori.ts';
import { runProductDemandForecast } from './ml/randomForest.ts';
import { generatePromotionRecommendations } from './ml/promotionEngine.ts';

export interface KaggleColumnMapping {
  orderId?: string;
  orderDate?: string;
  customerId?: string;
  customerName?: string;
  location?: string;
  sku?: string;
  productName?: string;
  category?: string;
  price?: string;
  priceIsLineTotal?: boolean;
  cost?: string;
  profit?: string;
  quantity?: string;
  discount?: string;
  stock?: string;
  channel?: string;
}

export interface KagglePreviewSummary {
  detectedPreset: string;
  headers: string[];
  suggestedMapping: KaggleColumnMapping;
  totalRows: number;
  validRows: number;
  skippedCancelledOrInvalid: number;
  uniqueOrders: number;
  uniqueCustomers: number;
  uniqueProducts: number;
  dateRange: { min: string | null; max: string | null };
  sampleParsedRows: Array<{
    orderId: string;
    orderDate: string;
    customerId: string;
    location: string;
    sku: string;
    productName: string;
    category: string;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    discountPct: number;
  }>;
}

export interface KaggleImportOptions {
  csvText: string;
  mapping: KaggleColumnMapping;
  replaceExisting: boolean;
  defaultCostRatio: number;
  maxRows?: number;
}

export interface KaggleImportResult {
  importedOrders: number;
  importedLineItems: number;
  importedCustomers: number;
  importedProducts: number;
  skippedRows: number;
  mlSummary: {
    segmentsCount: number;
    silhouetteScore: number | null;
    affinityRulesCount: number;
    forecastsTrained: number;
    recommendationsCount: number;
  };
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findHeader(headers: string[], candidates: string[]): string | undefined {
  const normMap = new Map(headers.map((h) => [normalizeHeader(h), h]));
  for (const cand of candidates) {
    const found = normMap.get(normalizeHeader(cand));
    if (found) return found;
  }
  return undefined;
}

export function detectKagglePresetAndMapping(headers: string[]): {
  detectedPreset: string;
  mapping: KaggleColumnMapping;
} {
  const normSet = new Set(headers.map(normalizeHeader));

  let detectedPreset = 'Custom Retail CSV';
  let priceIsLineTotal = false;

  if (
    (normSet.has('invoiceno') || normSet.has('invoice')) &&
    normSet.has('stockcode') &&
    normSet.has('invoicedate')
  ) {
    detectedPreset = 'Kaggle / UCI Online Retail';
  } else if (
    normSet.has('orderid') &&
    normSet.has('orderdate') &&
    normSet.has('sales') &&
    normSet.has('profit')
  ) {
    detectedPreset = 'Kaggle Sample Superstore';
    priceIsLineTotal = true;
  } else if (
    normSet.has('invoiceid') &&
    normSet.has('productline') &&
    normSet.has('unitprice')
  ) {
    detectedPreset = 'Kaggle Supermarket Sales';
  } else if (
    normSet.has('inventorylevel') &&
    normSet.has('unitssold') &&
    normSet.has('productid')
  ) {
    detectedPreset = 'Kaggle Retail Store Inventory';
  }

  const mapping: KaggleColumnMapping = {
    orderId: findHeader(headers, [
      'InvoiceNo',
      'Invoice ID',
      'Invoice',
      'Order ID',
      'OrderID',
      'Transaction_ID',
      'TransactionID',
      'external_id',
    ]),
    orderDate: findHeader(headers, [
      'InvoiceDate',
      'Order Date',
      'OrderDate',
      'Transaction_Date',
      'Date',
    ]),
    customerId: findHeader(headers, [
      'CustomerID',
      'Customer ID',
      'Customer_ID',
      'customer_external_id',
      'CustID',
      'Customer',
    ]),
    customerName: findHeader(headers, ['Customer Name', 'CustomerName', 'Customer', 'Name']),
    location: findHeader(headers, [
      'Country',
      'City',
      'State',
      'Region',
      'Location',
      'Market',
    ]),
    sku: findHeader(headers, [
      'StockCode',
      'Product ID',
      'ProductID',
      'SKU',
      'product_sku',
      'ItemID',
    ]),
    productName: findHeader(headers, [
      'Description',
      'Product Name',
      'ProductName',
      'Product line',
      'Item Name',
      'Product',
    ]),
    category: findHeader(headers, [
      'Category',
      'Sub-Category',
      'SubCategory',
      'Product line',
      'Department',
      'Product Category',
    ]),
    price: findHeader(headers, [
      'UnitPrice',
      'Unit Price',
      'Price',
      'selling_price',
      'Sales',
      'Amount',
    ]),
    priceIsLineTotal,
    cost: findHeader(headers, ['Cost', 'Cost Price', 'cost_price', 'UnitCost']),
    profit: findHeader(headers, ['Profit']),
    quantity: findHeader(headers, ['Quantity', 'Qty', 'Units Sold', 'UnitsSold']),
    discount: findHeader(headers, ['Discount', 'discount_pct', 'discount_applied_pct']),
    stock: findHeader(headers, [
      'Inventory Level',
      'Available Stock',
      'available_stock',
      'Stock',
      'StockOnHand',
    ]),
    channel: findHeader(headers, ['Channel', 'Ship Mode', 'Payment', 'Store ID', 'Sales Channel']),
  };

  return { detectedPreset, mapping };
}

function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // YYYY-MM-DD (optionally with timestamp)
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // MM/DD/YYYY or DD/MM/YYYY (optionally with HH:MM)
  const slashMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    let year = slashMatch[3];
    if (year.length === 2) year = `20${year}`;

    let month = p1;
    let day = p2;
    if (p1 > 12 && p2 <= 12) {
      day = p1;
      month = p2;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function inferCategoryFromName(name: string): string {
  const n = name.toLowerCase();
  if (/(bag|tote|wallet|watch|sunglass|belt|scarf|key|charm|pouch|case)/.test(n)) {
    return 'Accessories';
  }
  if (/(shoe|boot|sneaker|sandal|slipper|sock|trainer)/.test(n)) {
    return 'Footwear';
  }
  if (/(shirt|jacket|coat|hoodie|sweater|dress|pant|trouser|tee|apparel|fleece)/.test(n)) {
    return 'Apparel';
  }
  if (/(phone|headphone|speaker|usb|cable|charger|keyboard|webcam|light|led|lamp|clock|radio)/.test(n)) {
    return 'Electronics';
  }
  if (/(mug|cup|glass|bowl|plate|candle|holder|vase|cushion|throw|kitchen|tea|coffee|box|tin|frame)/.test(n)) {
    return 'Home & Living';
  }
  return 'General Retail';
}

function parseNumeric(raw: string | undefined): number {
  if (!raw) return NaN;
  const cleaned = raw.replace(/[$,\s]/g, '');
  return Number(cleaned);
}

function parseRowsWithMapping(
  rows: Record<string, string>[],
  mapping: KaggleColumnMapping,
  defaultCostRatio: number,
  maxRows = 25000
) {
  const parsedItems: Array<{
    orderId: string;
    orderDate: string;
    customerId: string;
    customerName: string;
    location: string;
    sku: string;
    productName: string;
    category: string;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    discountPct: number;
    stockHint: number | null;
    channel: string;
  }> = [];

  let skipped = 0;
  const limit = Math.min(rows.length, maxRows);

  for (let i = 0; i < limit; i++) {
    const r = rows[i];
    const rawOrder = mapping.orderId ? (r[mapping.orderId] ?? '').trim() : `ORD-${i + 1}`;
    if (rawOrder.toUpperCase().startsWith('C')) {
      // Cancelled invoice in Online Retail format
      skipped++;
      continue;
    }

    const rawDate = mapping.orderDate ? (r[mapping.orderDate] ?? '') : '';
    const orderDate = parseFlexibleDate(rawDate) ?? new Date().toISOString().slice(0, 10);

    const qtyRaw = mapping.quantity ? parseNumeric(r[mapping.quantity]) : 1;
    const quantity = Number.isFinite(qtyRaw) ? Math.round(qtyRaw) : 0;
    if (quantity <= 0) {
      skipped++;
      continue;
    }

    const priceRaw = mapping.price ? parseNumeric(r[mapping.price]) : NaN;
    if (!Number.isFinite(priceRaw) || priceRaw <= 0) {
      skipped++;
      continue;
    }

    const unitPrice = mapping.priceIsLineTotal
      ? Number((priceRaw / quantity).toFixed(2))
      : Number(priceRaw.toFixed(2));
    if (unitPrice <= 0) {
      skipped++;
      continue;
    }

    const rawName = (mapping.productName ? r[mapping.productName] : '')?.trim() || '';
    const rawSku = (mapping.sku ? r[mapping.sku] : '')?.trim() || '';
    let derivedSku = '';
    if (!rawSku && rawName) {
      let hash = 0;
      for (let h = 0; h < rawName.length; h++) {
        hash = (hash * 31 + rawName.charCodeAt(h)) >>> 0;
      }
      const slug = rawName
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 20);
      derivedSku = `SKU-${slug}-${hash.toString(36).toUpperCase().slice(0, 5)}`;
    }
    const sku = rawSku || derivedSku;
    const productName = rawName || sku;
    if (!sku || !productName) {
      skipped++;
      continue;
    }

    const rawCat = mapping.category ? (r[mapping.category] ?? '').trim() : '';
    const category = rawCat || inferCategoryFromName(productName);

    const rawCustId = mapping.customerId ? (r[mapping.customerId] ?? '').trim() : '';
    const rawCustName = (mapping.customerName ? r[mapping.customerName] : '')?.trim() || '';
    const customerId =
      rawCustId ||
      (rawCustName
        ? `CUST-${rawCustName.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28)}`
        : `GUEST-${rawOrder}`);
    const customerName =
      rawCustName || (rawCustId ? `Customer ${rawCustId}` : `Guest ${rawOrder}`);
    const location =
      (mapping.location ? r[mapping.location] : '')?.trim() || 'Unspecified Region';

    let unitCost = Number((unitPrice * defaultCostRatio).toFixed(2));
    if (mapping.cost && r[mapping.cost]) {
      const c = parseNumeric(r[mapping.cost]);
      if (Number.isFinite(c) && c >= 0) {
        unitCost = Number(c.toFixed(2));
      }
    } else if (mapping.profit && r[mapping.profit]) {
      const prof = parseNumeric(r[mapping.profit]);
      if (Number.isFinite(prof)) {
        const lineTotal = mapping.priceIsLineTotal ? priceRaw : unitPrice * quantity;
        const derivedCost = (lineTotal - prof) / quantity;
        if (derivedCost >= 0 && derivedCost < unitPrice * 2) {
          unitCost = Number(derivedCost.toFixed(2));
        }
      }
    }

    let discountPct = 0;
    if (mapping.discount && r[mapping.discount]) {
      const d = parseNumeric(r[mapping.discount]);
      if (Number.isFinite(d) && d > 0) {
        discountPct = d <= 1 ? Number((d * 100).toFixed(1)) : Number(Math.min(80, d).toFixed(1));
      }
    }

    let stockHint: number | null = null;
    if (mapping.stock && r[mapping.stock]) {
      const st = parseNumeric(r[mapping.stock]);
      if (Number.isFinite(st) && st >= 0) {
        stockHint = Math.round(st);
      }
    }

    const channel = (mapping.channel ? r[mapping.channel] : '')?.trim() || 'Online';

    parsedItems.push({
      orderId: rawOrder,
      orderDate,
      customerId,
      customerName,
      location,
      sku,
      productName,
      category,
      quantity,
      unitPrice,
      unitCost,
      discountPct,
      stockHint,
      channel,
    });
  }

  return { parsedItems, skipped };
}

export function previewKaggleCsv(
  csvText: string,
  customMapping?: KaggleColumnMapping,
  defaultCostRatio = 0.55
): KagglePreviewSummary {
  const parsed = parseCsv(csvText);
  const { detectedPreset, mapping: autoMapping } = detectKagglePresetAndMapping(parsed.headers);
  const activeMapping = customMapping ? { ...autoMapping, ...customMapping } : autoMapping;

  const { parsedItems, skipped } = parseRowsWithMapping(
    parsed.rows,
    activeMapping,
    defaultCostRatio,
    25000
  );

  const uniqueOrders = new Set(parsedItems.map((i) => i.orderId)).size;
  const uniqueCustomers = new Set(parsedItems.map((i) => i.customerId)).size;
  const uniqueProducts = new Set(parsedItems.map((i) => i.sku)).size;

  const dates = parsedItems.map((i) => i.orderDate).sort();

  return {
    detectedPreset,
    headers: parsed.headers,
    suggestedMapping: activeMapping,
    totalRows: parsed.rows.length,
    validRows: parsedItems.length,
    skippedCancelledOrInvalid: skipped,
    uniqueOrders,
    uniqueCustomers,
    uniqueProducts,
    dateRange: {
      min: dates[0] ?? null,
      max: dates[dates.length - 1] ?? null,
    },
    sampleParsedRows: parsedItems.slice(0, 8),
  };
}

export function importKaggleDataset(
  db: DatabaseSync,
  options: KaggleImportOptions
): KaggleImportResult {
  const parsed = parseCsv(options.csvText);
  const { parsedItems, skipped } = parseRowsWithMapping(
    parsed.rows,
    options.mapping,
    options.defaultCostRatio,
    options.maxRows ?? 25000
  );

  if (parsedItems.length === 0) {
    throw new Error(
      'No valid transaction rows could be parsed with the current column mapping.'
    );
  }

  db.exec('BEGIN');
  let importedOrders = 0;
  let importedCustomers = 0;
  let importedProducts = 0;

  try {
    if (options.replaceExisting) {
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
    }

    // 1. Upsert categories
    const categoryMap = new Map<string, number>();
    const existingCats = db
      .prepare(`SELECT id, name FROM categories`)
      .all() as Array<{ id: number; name: string }>;
    for (const c of existingCats) categoryMap.set(c.name, c.id);

    const insertCat = db.prepare(`INSERT INTO categories (name, description) VALUES (?, ?)`);
    for (const item of parsedItems) {
      if (!categoryMap.has(item.category)) {
        const info = insertCat.run(item.category, `Imported category: ${item.category}`);
        categoryMap.set(item.category, Number(info.lastInsertRowid));
      }
    }

    // 2. Upsert products & compute velocity/stock hints
    const productStats = new Map<
      string,
      {
        sku: string;
        name: string;
        category: string;
        price: number;
        cost: number;
        totalQty: number;
        stockHint: number | null;
      }
    >();

    for (const item of parsedItems) {
      const existing = productStats.get(item.sku);
      if (!existing) {
        productStats.set(item.sku, {
          sku: item.sku,
          name: item.productName,
          category: item.category,
          price: item.unitPrice,
          cost: item.unitCost,
          totalQty: item.quantity,
          stockHint: item.stockHint,
        });
      } else {
        existing.totalQty += item.quantity;
        if (item.stockHint !== null) existing.stockHint = item.stockHint;
      }
    }

    const skuToProdId = new Map<string, number>();
    const existingProds = db
      .prepare(`SELECT id, sku FROM products`)
      .all() as Array<{ id: number; sku: string }>;
    for (const p of existingProds) skuToProdId.set(p.sku, p.id);

    const upsertProd = db.prepare(`
      INSERT INTO products (sku, name, category_id, selling_price, cost_price, profit_margin_pct, status, is_synthetic)
      VALUES (?, ?, ?, ?, ?, ?, 'Active', 0)
      ON CONFLICT(sku) DO UPDATE SET
        name = excluded.name,
        category_id = excluded.category_id,
        selling_price = excluded.selling_price,
        cost_price = excluded.cost_price,
        profit_margin_pct = excluded.profit_margin_pct,
        is_synthetic = 0
    `);

    const upsertInv = db.prepare(`
      INSERT INTO inventory (product_id, available_stock, reorder_point, excess_threshold, warehouse_location, updated_at)
      VALUES (?, ?, ?, ?, 'Kaggle Imported Warehouse', datetime('now'))
      ON CONFLICT(product_id) DO UPDATE SET
        available_stock = excluded.available_stock,
        reorder_point = excluded.reorder_point,
        excess_threshold = excluded.excess_threshold,
        updated_at = datetime('now')
    `);

    const selectProdId = db.prepare(`SELECT id FROM products WHERE sku = ?`);

    for (const st of productStats.values()) {
      const catId = categoryMap.get(st.category)!;
      const marginPct = Number((((st.price - st.cost) / st.price) * 100).toFixed(2));
      upsertProd.run(st.sku, st.name, catId, st.price, st.cost, marginPct);
      const pidRow = selectProdId.get(st.sku) as { id: number };
      const pid = pidRow.id;
      if (!skuToProdId.has(st.sku)) {
        importedProducts++;
      }
      skuToProdId.set(st.sku, pid);

      // If CSV had no explicit stock column, derive varied warehouse stock positions
      // proportional to velocity so inventory & optimization engines remain meaningful
      const derivedStock =
        st.stockHint !== null
          ? st.stockHint
          : Math.max(8, Math.round(st.totalQty * (0.65 + ((pid * 37) % 100) / 45)));
      const reorderPt = Math.max(10, Math.round(st.totalQty * 0.25));
      const excessThresh = Math.max(reorderPt * 3, Math.round(st.totalQty * 1.4));
      upsertInv.run(pid, derivedStock, reorderPt, excessThresh);
    }

    // 3. Upsert customers
    const custMap = new Map<string, number>();
    const existingCusts = db
      .prepare(`SELECT id, external_id FROM customers`)
      .all() as Array<{ id: number; external_id: string }>;
    for (const c of existingCusts) custMap.set(c.external_id, c.id);

    const upsertCust = db.prepare(`
      INSERT INTO customers (external_id, name, email, location, preferred_category, is_synthetic)
      VALUES (?, ?, ?, ?, ?, 0)
      ON CONFLICT(external_id) DO UPDATE SET
        name = excluded.name,
        location = excluded.location,
        preferred_category = excluded.preferred_category,
        is_synthetic = 0
    `);
    const selectCustId = db.prepare(`SELECT id FROM customers WHERE external_id = ?`);

    const seenCustInfo = new Map<
      string,
      { name: string; location: string; category: string }
    >();
    for (const item of parsedItems) {
      if (!seenCustInfo.has(item.customerId)) {
        seenCustInfo.set(item.customerId, {
          name: item.customerName,
          location: item.location,
          category: item.category,
        });
      }
    }

    for (const [extId, info] of seenCustInfo.entries()) {
      const safeEmail = `${extId.toLowerCase().replace(/[^a-z0-9]/g, '') || 'customer'}@kaggle-import.local`;
      upsertCust.run(extId, info.name, safeEmail, info.location, info.category);
      if (!custMap.has(extId)) {
        importedCustomers++;
      }
      const row = selectCustId.get(extId) as { id: number };
      custMap.set(extId, row.id);
    }

    // 4. Group line items by orderId and insert transactions + transaction_items
    const orders = new Map<
      string,
      {
        customerId: number;
        orderDate: string;
        discountPct: number;
        channel: string;
        items: typeof parsedItems;
      }
    >();

    for (const item of parsedItems) {
      const dbCustId = custMap.get(item.customerId)!;
      let ord = orders.get(item.orderId);
      if (!ord) {
        ord = {
          customerId: dbCustId,
          orderDate: item.orderDate,
          discountPct: item.discountPct,
          channel: item.channel,
          items: [],
        };
        orders.set(item.orderId, ord);
      }
      ord.items.push(item);
    }

    const insertTx = db.prepare(`
      INSERT OR IGNORE INTO transactions (
        external_id, customer_id, transaction_date, total_amount,
        discount_applied_pct, channel, is_synthetic
      ) VALUES (?, ?, ?, ?, ?, ?, 0)
    `);
    const insertTxItem = db.prepare(`
      INSERT INTO transaction_items (
        transaction_id, product_id, quantity, unit_price, unit_cost, line_total
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const [extOrderId, ord] of orders.entries()) {
      const totalAmount = Number(
        ord.items
          .reduce(
            (sum, i) =>
              sum +
              (options.mapping.priceIsLineTotal
                ? i.unitPrice
                : i.unitPrice * (1 - i.discountPct / 100)) *
                i.quantity,
            0
          )
          .toFixed(2)
      );

      const txInfo = insertTx.run(
        extOrderId,
        ord.customerId,
        ord.orderDate,
        totalAmount,
        ord.discountPct,
        ord.channel
      );
      const txId = Number(txInfo.lastInsertRowid);
      if (txId > 0) {
        importedOrders++;
        for (const item of ord.items) {
          const pid = skuToProdId.get(item.sku)!;
          const effPrice = options.mapping.priceIsLineTotal
            ? item.unitPrice
            : Number((item.unitPrice * (1 - item.discountPct / 100)).toFixed(2));
          const lineTotal = Number((effPrice * item.quantity).toFixed(2));
          insertTxItem.run(txId, pid, item.quantity, effPrice, item.unitCost, lineTotal);
        }
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  // 5. Re-run ML pipelines on the real Kaggle data
  let segmentsCount = 0;
  let silhouetteScore: number | null = null;
  const custTotal = (db.prepare(`SELECT COUNT(*) AS cnt FROM customers`).get() as { cnt: number })
    .cnt;
  if (custTotal >= 4) {
    const segRes = runKMeansCustomerSegmentation(db, 4);
    segmentsCount = segRes.clusters.length;
    silhouetteScore = segRes.silhouetteScore;
  }

  const affinityRules = runAprioriAffinityMining(db, 0.008, 0.2, 1.1);

  const topProds = db
    .prepare(
      `SELECT ti.product_id, SUM(ti.quantity) AS units
       FROM transaction_items ti
       GROUP BY ti.product_id
       ORDER BY units DESC
       LIMIT 20`
    )
    .all() as Array<{ product_id: number }>;
  for (const p of topProds) {
    runProductDemandForecast(db, p.product_id, 30);
  }

  const recs = generatePromotionRecommendations(db);

  return {
    importedOrders,
    importedLineItems: parsedItems.length,
    importedCustomers,
    importedProducts,
    skippedRows: skipped,
    mlSummary: {
      segmentsCount,
      silhouetteScore,
      affinityRulesCount: affinityRules.length,
      forecastsTrained: topProds.length,
      recommendationsCount: recs.length,
    },
  };
}
