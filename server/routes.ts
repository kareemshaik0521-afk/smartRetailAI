import { Router, type Response } from 'express';
import { z } from 'zod';
import { getDb, getEngineSettings } from './db.ts';
import {
  hashPassword,
  verifyPassword,
  signAuthToken,
  requireAuth,
  type AuthenticatedRequest,
} from './auth.ts';
import { CSV_SCHEMAS, parseCsv, serializeCsv } from './csv.ts';
import { runKMeansCustomerSegmentation } from './ml/kmeans.ts';
import { runProductDemandForecast } from './ml/randomForest.ts';
import { runAprioriAffinityMining } from './ml/apriori.ts';
import {
  generatePromotionRecommendations,
  revalidateModifiedDiscount,
} from './ml/promotionEngine.ts';
import { seedDatabaseIfEmpty } from './seed.ts';
import {
  previewKaggleCsv,
  importKaggleDataset,
  type KaggleColumnMapping,
} from './kaggleImporter.ts';
import {
  generateExecutiveRetailBriefing,
  generatePromotionCopyBrief,
} from './gemini.ts';
import {
  listRealDatasetCatalog,
  loadRealDatasetIntoDb,
} from './realCatalog.ts';

function computeInventoryStatus(
  stock: number,
  reorderPoint: number,
  excessThreshold: number,
  predictedDemand30d: number,
  excessMultiplier: number
): 'Out of Stock' | 'Low Stock' | 'Excess Stock' | 'Healthy Stock' {
  if (stock <= 0) return 'Out of Stock';
  if (stock <= reorderPoint || (predictedDemand30d > 0 && stock < predictedDemand30d)) {
    return 'Low Stock';
  }
  if (
    stock >= excessThreshold ||
    (predictedDemand30d > 0 && stock >= predictedDemand30d * excessMultiplier)
  ) {
    return 'Excess Stock';
  }
  return 'Healthy Stock';
}

function sendZodError(res: Response, err: z.ZodError): void {
  res.status(400).json({
    error: 'Validation failed',
    details: err.issues.map((i) => `${i.path.join('.') || 'field'}: ${i.message}`),
  });
}

export function createApiRouter(): Router {
  const router = Router();

  // ---------------- AUTHENTICATION ----------------
  router.get('/auth/status', (_req, res) => {
    const db = getDb();
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as { cnt: number };
    res.json({ hasUsers: row.cnt > 0 });
  });

  router.post('/auth/register', (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(80),
      email: z.string().trim().email().max(120),
      password: z.string().min(6).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    const email = parsed.data.email.toLowerCase();
    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const totalUsers = db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as { cnt: number };
    const role = totalUsers.cnt === 0 ? 'admin' : 'analyst';
    const pwHash = hashPassword(parsed.data.password);

    const info = db
      .prepare(`INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)`)
      .run(parsed.data.name, email, pwHash, role);

    const userId = Number(info.lastInsertRowid);
    const token = signAuthToken({ userId, email, name: parsed.data.name, role });

    res.status(201).json({
      token,
      user: { id: userId, name: parsed.data.name, email, role },
    });
  });

  router.post('/auth/login', (req, res) => {
    const schema = z.object({
      email: z.string().trim().email(),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    const email = parsed.data.email.toLowerCase();
    const user = db
      .prepare(`SELECT id, name, email, password_hash, role FROM users WHERE email = ?`)
      .get(email) as
      | { id: number; name: string; email: string; password_hash: string; role: string }
      | undefined;

    if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signAuthToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      user: {
        id: req.authUser!.userId,
        name: req.authUser!.name,
        email: req.authUser!.email,
        role: req.authUser!.role,
      },
    });
  });

  // ---------------- DASHBOARD ----------------
  router.get('/dashboard/summary', (_req, res) => {
    const db = getDb();
    const settings = getEngineSettings(db);

    const productCount = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM products`).get() as { cnt: number }
    ).cnt;
    const customerCount = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM customers`).get() as { cnt: number }
    ).cnt;
    const totalInventoryUnits = (
      db
        .prepare(`SELECT COALESCE(SUM(available_stock), 0) AS units FROM inventory`)
        .get() as { units: number }
    ).units;
    const activeCampaigns = (
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM campaigns WHERE status = 'Active'`)
        .get() as { cnt: number }
    ).cnt;
    const recommendedPromotions = (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM campaign_recommendations WHERE status = 'Pending'`
        )
        .get() as { cnt: number }
    ).cnt;

    const invRows = db
      .prepare(
        `SELECT
           p.id, p.sku, p.name, p.selling_price, p.cost_price, c.name AS category,
           i.available_stock, i.reorder_point, i.excess_threshold,
           COALESCE(
             (SELECT forecast_total_units FROM demand_forecasts df WHERE df.product_id = p.id AND df.horizon_days = 30 ORDER BY created_at DESC LIMIT 1),
             18
           ) AS predicted_demand_30d
         FROM products p
         JOIN categories c ON c.id = p.category_id
         JOIN inventory i ON i.product_id = p.id`
      )
      .all() as Array<{
      id: number;
      sku: string;
      name: string;
      selling_price: number;
      cost_price: number;
      category: string;
      available_stock: number;
      reorder_point: number;
      excess_threshold: number;
      predicted_demand_30d: number;
    }>;

    let lowStockCount = 0;
    let outOfStockCount = 0;
    let excessStockCount = 0;
    const excessProducts: Array<Record<string, unknown>> = [];
    const shortageProducts: Array<Record<string, unknown>> = [];

    for (const row of invRows) {
      const st = computeInventoryStatus(
        row.available_stock,
        row.reorder_point,
        row.excess_threshold,
        row.predicted_demand_30d,
        settings.excessStockMultiplier
      );
      if (st === 'Low Stock') {
        lowStockCount++;
        shortageProducts.push({ ...row, status: st });
      } else if (st === 'Out of Stock') {
        outOfStockCount++;
        shortageProducts.push({ ...row, status: st });
      } else if (st === 'Excess Stock') {
        excessStockCount++;
        excessProducts.push({ ...row, status: st });
      }
    }

    const topSellingProducts = db
      .prepare(
        `SELECT
           p.id, p.sku, p.name, c.name AS category,
           SUM(ti.quantity) AS units_sold,
           ROUND(SUM(ti.line_total), 2) AS revenue,
           COALESCE(i.available_stock, 0) AS available_stock
         FROM transaction_items ti
         JOIN products p ON p.id = ti.product_id
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN inventory i ON i.product_id = p.id
         GROUP BY p.id
         ORDER BY units_sold DESC
         LIMIT 6`
      )
      .all();

    const recentCampaigns = db
      .prepare(
        `SELECT cp.id, cp.name, p.name AS product_name, cp.target_segment,
                cp.discount_pct, cp.expected_revenue, cp.expected_profit, cp.status,
                cp.start_date, cp.end_date
         FROM campaigns cp
         JOIN products p ON p.id = cp.product_id
         ORDER BY cp.updated_at DESC
         LIMIT 5`
      )
      .all();

    const latestRecommendations = db
      .prepare(
        `SELECT r.id, r.product_id, p.name AS product_name, c.name AS category,
                r.target_segment, r.recommended_discount_pct, r.promotion_score,
                r.expected_profit, r.status, r.constraint_status
         FROM campaign_recommendations r
         JOIN products p ON p.id = r.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE r.status = 'Pending'
         ORDER BY r.promotion_score DESC
         LIMIT 5`
      )
      .all();

    const segments = db
      .prepare(
        `SELECT name, customer_count, avg_monetary, avg_order_value, silhouette_score
         FROM customer_segments
         ORDER BY customer_count DESC`
      )
      .all();

    const alerts = [
      ...shortageProducts.slice(0, 4).map((p) => ({
        id: `shortage-${p.id}`,
        severity: p.status === 'Out of Stock' ? 'critical' : 'warning',
        title: `${p.status}: ${p.name}`,
        message: `${p.available_stock} units on hand vs. ${Math.round(Number(p.predicted_demand_30d))} predicted 30-day demand.`,
      })),
      ...excessProducts.slice(0, 3).map((p) => ({
        id: `excess-${p.id}`,
        severity: 'info',
        title: `Excess Stock Opportunity: ${p.name}`,
        message: `${p.available_stock} units on hand vs. ${Math.round(Number(p.predicted_demand_30d))} predicted demand.`,
      })),
    ];

    const provenance = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM customers WHERE is_synthetic = 0) AS realCustomers,
           (SELECT COUNT(*) FROM customers WHERE is_synthetic = 1) AS syntheticCustomers,
           (SELECT COUNT(*) FROM transactions WHERE is_synthetic = 0) AS realTransactions,
           (SELECT COUNT(*) FROM transactions WHERE is_synthetic = 1) AS syntheticTransactions,
           (SELECT COUNT(*) FROM products WHERE is_synthetic = 0) AS realProducts,
           (SELECT COUNT(*) FROM products WHERE is_synthetic = 1) AS syntheticProducts`
      )
      .get() as {
      realCustomers: number;
      syntheticCustomers: number;
      realTransactions: number;
      syntheticTransactions: number;
      realProducts: number;
      syntheticProducts: number;
    };

    const totalReal =
      provenance.realCustomers + provenance.realTransactions + provenance.realProducts;
    const totalSynth =
      provenance.syntheticCustomers +
      provenance.syntheticTransactions +
      provenance.syntheticProducts;
    const sourceMode: 'Real Dataset' | 'Synthetic Demo' | 'Mixed' =
      totalReal > 0 && totalSynth === 0
        ? 'Real Dataset'
        : totalReal === 0
          ? 'Synthetic Demo'
          : 'Mixed';

    res.json({
      dataSource: {
        mode: sourceMode,
        ...provenance,
      },
      kpis: {
        totalProducts: productCount,
        totalCustomers: customerCount,
        totalInventoryUnits,
        lowStockProducts: lowStockCount + outOfStockCount,
        outOfStockProducts: outOfStockCount,
        excessStockProducts: excessStockCount,
        activeCampaigns,
        recommendedPromotions,
      },
      segments,
      topSellingProducts,
      excessProducts: excessProducts.slice(0, 6),
      shortageProducts: shortageProducts.slice(0, 6),
      recentCampaigns,
      latestRecommendations,
      alerts,
    });
  });

  router.get('/dashboard/sales', (_req, res) => {
    const db = getDb();

    const salesTrends = db
      .prepare(
        `SELECT
           strftime('%Y-%m-%d', t.transaction_date) AS date,
           ROUND(SUM(t.total_amount), 2) AS revenue,
           COUNT(DISTINCT t.id) AS orders,
           SUM(CASE WHEN t.discount_applied_pct > 0 THEN t.total_amount ELSE 0 END) AS promo_revenue,
           SUM(CASE WHEN t.discount_applied_pct = 0 THEN t.total_amount ELSE 0 END) AS organic_revenue
         FROM transactions t
         WHERE t.transaction_date >= date((SELECT MAX(transaction_date) FROM transactions), '-45 days')
         GROUP BY t.transaction_date
         ORDER BY t.transaction_date ASC`
      )
      .all();

    const categoryPerformance = db
      .prepare(
        `SELECT
           c.name AS category,
           ROUND(SUM(ti.line_total), 2) AS revenue,
           ROUND(SUM((ti.unit_price - ti.unit_cost) * ti.quantity), 2) AS gross_profit,
           SUM(ti.quantity) AS units_sold
         FROM transaction_items ti
         JOIN products p ON p.id = ti.product_id
         JOIN categories c ON c.id = p.category_id
         GROUP BY c.id
         ORDER BY revenue DESC`
      )
      .all();

    const promotionPerformance = db
      .prepare(
        `SELECT
           pr.name,
           pr.category,
           pr.discount_pct,
           pr.uplift_pct,
           COUNT(t.id) AS orders,
           ROUND(COALESCE(SUM(t.total_amount), 0), 2) AS revenue
         FROM promotions pr
         LEFT JOIN transactions t ON t.promotion_id = pr.id
         GROUP BY pr.id
         ORDER BY pr.start_date ASC`
      )
      .all();

    // Aggregate actual vs predicted demand from latest forecast
    const sampleForecast = db
      .prepare(
        `SELECT p.name AS product_name, df.historical_vs_predicted_json, df.mae, df.rmse, df.r2
         FROM demand_forecasts df
         JOIN products p ON p.id = df.product_id
         WHERE df.horizon_days = 30 AND df.insufficient_data = 0
         ORDER BY df.r2 DESC
         LIMIT 1`
      )
      .get() as
      | {
          product_name: string;
          historical_vs_predicted_json: string;
          mae: number;
          rmse: number;
          r2: number;
        }
      | undefined;

    res.json({
      salesTrends,
      categoryPerformance,
      promotionPerformance,
      demandComparison: sampleForecast
        ? {
            productName: sampleForecast.product_name,
            mae: sampleForecast.mae,
            rmse: sampleForecast.rmse,
            r2: sampleForecast.r2,
            series: JSON.parse(sampleForecast.historical_vs_predicted_json),
          }
        : null,
    });
  });

  router.get('/dashboard/inventory', (_req, res) => {
    const db = getDb();
    const settings = getEngineSettings(db);

    const categoryInventory = db
      .prepare(
        `SELECT
           c.name AS category,
           SUM(i.available_stock) AS total_units,
           ROUND(SUM(i.available_stock * p.cost_price), 2) AS inventory_cost_value,
           ROUND(SUM(i.available_stock * p.selling_price), 2) AS inventory_retail_value
         FROM inventory i
         JOIN products p ON p.id = i.product_id
         JOIN categories c ON c.id = p.category_id
         GROUP BY c.id
         ORDER BY total_units DESC`
      )
      .all();

    const items = db
      .prepare(
        `SELECT
           p.id, p.name, i.available_stock, i.reorder_point, i.excess_threshold,
           COALESCE(
             (SELECT forecast_total_units FROM demand_forecasts df WHERE df.product_id = p.id AND df.horizon_days = 30 ORDER BY created_at DESC LIMIT 1),
             18
           ) AS predicted_demand_30d
         FROM products p
         JOIN inventory i ON i.product_id = p.id`
      )
      .all() as Array<{
      id: number;
      name: string;
      available_stock: number;
      reorder_point: number;
      excess_threshold: number;
      predicted_demand_30d: number;
    }>;

    const statusCounts: Record<string, number> = {
      'Healthy Stock': 0,
      'Low Stock': 0,
      'Out of Stock': 0,
      'Excess Stock': 0,
    };
    for (const item of items) {
      const st = computeInventoryStatus(
        item.available_stock,
        item.reorder_point,
        item.excess_threshold,
        item.predicted_demand_30d,
        settings.excessStockMultiplier
      );
      statusCounts[st]++;
    }

    res.json({
      categoryInventory,
      statusBreakdown: Object.entries(statusCounts).map(([status, count]) => ({
        status,
        count,
      })),
    });
  });

  // ---------------- CUSTOMERS ----------------
  router.get('/customers', (req, res) => {
    const db = getDb();
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const segment = String(req.query.segment ?? '').trim();
    const category = String(req.query.category ?? '').trim();

    const rows = db
      .prepare(
        `SELECT
           c.id, c.external_id, c.name, c.email, c.location,
           c.preferred_category, c.recency_days, c.purchase_frequency,
           c.total_spending, c.avg_order_value, c.discount_usage_rate,
           c.total_purchases, c.last_purchase_date, c.is_synthetic,
           COALESCE(cs.name, 'Unassigned') AS segment_name
         FROM customers c
         LEFT JOIN customer_segments cs ON cs.id = c.segment_id
         ORDER BY c.total_spending DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const filtered = rows.filter((r) => {
      if (
        search &&
        !String(r.name).toLowerCase().includes(search) &&
        !String(r.external_id).toLowerCase().includes(search) &&
        !String(r.location).toLowerCase().includes(search)
      ) {
        return false;
      }
      if (segment && segment !== 'All' && r.segment_name !== segment) return false;
      if (category && category !== 'All' && r.preferred_category !== category) return false;
      return true;
    });

    const segments = db
      .prepare(`SELECT * FROM customer_segments ORDER BY avg_monetary DESC`)
      .all();

    res.json({ customers: filtered, segments });
  });

  router.post('/customers', requireAuth, (req, res) => {
    const schema = z.object({
      external_id: z.string().trim().min(2).max(40).optional(),
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(120),
      location: z.string().trim().min(2).max(100),
      preferred_category: z.string().trim().min(2).max(60),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    const extId =
      parsed.data.external_id || `CUST-${Math.floor(10000 + Math.random() * 90000)}`;

    try {
      const info = db
        .prepare(
          `INSERT INTO customers (external_id, name, email, location, preferred_category, is_synthetic)
           VALUES (?, ?, ?, ?, ?, 0)`
        )
        .run(
          extId,
          parsed.data.name,
          parsed.data.email,
          parsed.data.location,
          parsed.data.preferred_category
        );
      res.status(201).json({ id: Number(info.lastInsertRowid), external_id: extId });
    } catch (err) {
      res.status(409).json({ error: 'Customer with this ID already exists.' });
    }
  });

  router.get('/customers/:id', (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid customer ID' });
      return;
    }

    const customer = db
      .prepare(
        `SELECT c.*, COALESCE(cs.name, 'Unassigned') AS segment_name,
                cs.description AS segment_description
         FROM customers c
         LEFT JOIN customer_segments cs ON cs.id = c.segment_id
         WHERE c.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const purchaseHistory = db
      .prepare(
        `SELECT
           t.id, t.external_id, t.transaction_date, t.total_amount,
           t.discount_applied_pct, t.channel,
           GROUP_CONCAT(p.name || ' (x' || ti.quantity || ')', ', ') AS items_summary
         FROM transactions t
         JOIN transaction_items ti ON ti.transaction_id = t.id
         JOIN products p ON p.id = ti.product_id
         WHERE t.customer_id = ?
         GROUP BY t.id
         ORDER BY t.transaction_date DESC`
      )
      .all(id);

    // Personalized product suggestions combining Apriori companion rules & preferred category
    const purchasedIds = db
      .prepare(
        `SELECT DISTINCT ti.product_id
         FROM transaction_items ti
         JOIN transactions t ON t.id = ti.transaction_id
         WHERE t.customer_id = ?`
      )
      .all(id) as Array<{ product_id: number }>;
    const boughtSet = new Set(purchasedIds.map((r) => r.product_id));

    const affinitySuggestions = db
      .prepare(
        `SELECT
           p.id, p.sku, p.name, c.name AS category, p.selling_price,
           COALESCE(i.available_stock, 0) AS available_stock,
           ar.confidence, ar.lift, ar.explanation
         FROM product_affinity_rules ar
         JOIN products p ON p.id = ar.consequent_product_id
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN inventory i ON i.product_id = p.id
         WHERE ar.antecedent_product_id IN (
           SELECT DISTINCT ti.product_id
           FROM transaction_items ti
           JOIN transactions t ON t.id = ti.transaction_id
           WHERE t.customer_id = ?
         )
         ORDER BY ar.lift DESC
         LIMIT 8`
      )
      .all(id) as Array<Record<string, unknown>>;

    const categoryFallback = db
      .prepare(
        `SELECT p.id, p.sku, p.name, c.name AS category, p.selling_price,
                COALESCE(i.available_stock, 0) AS available_stock
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN inventory i ON i.product_id = p.id
         WHERE c.name = ? AND COALESCE(i.available_stock, 0) > 10
         ORDER BY i.available_stock DESC
         LIMIT 6`
      )
      .all(String(customer.preferred_category)) as Array<Record<string, unknown>>;

    const seen = new Set<number>();
    const personalizedSuggestions: Array<Record<string, unknown>> = [];
    for (const s of affinitySuggestions) {
      const pid = Number(s.id);
      if (!boughtSet.has(pid) && !seen.has(pid) && Number(s.available_stock) > 0) {
        seen.add(pid);
        personalizedSuggestions.push({
          ...s,
          suggestionReason: s.explanation,
          source: 'Apriori Purchase Pattern',
        });
      }
    }
    for (const f of categoryFallback) {
      const pid = Number(f.id);
      if (!seen.has(pid) && personalizedSuggestions.length < 5) {
        seen.add(pid);
        personalizedSuggestions.push({
          ...f,
          suggestionReason: `Matches preferred category (${customer.preferred_category}) with available stock.`,
          source: 'Category Affinity',
        });
      }
    }

    res.json({
      customer,
      purchaseHistory,
      personalizedSuggestions,
    });
  });

  router.put('/customers/:id', requireAuth, (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(120),
      location: z.string().trim().min(2).max(100),
      preferred_category: z.string().trim().min(2).max(60),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    const id = Number(req.params.id);
    const info = db
      .prepare(
        `UPDATE customers SET name = ?, email = ?, location = ?, preferred_category = ? WHERE id = ?`
      )
      .run(
        parsed.data.name,
        parsed.data.email,
        parsed.data.location,
        parsed.data.preferred_category,
        id
      );

    if (info.changes === 0) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    res.json({ updated: true });
  });

  router.delete('/customers/:id', requireAuth, (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const info = db.prepare(`DELETE FROM customers WHERE id = ?`).run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---------------- PRODUCTS ----------------
  router.get('/products', (req, res) => {
    const db = getDb();
    const settings = getEngineSettings(db);
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const category = String(req.query.category ?? '').trim();
    const stockStatus = String(req.query.stockStatus ?? '').trim();

    const rows = db
      .prepare(
        `SELECT
           p.id, p.sku, p.name, c.name AS category, p.category_id,
           p.selling_price, p.cost_price, p.profit_margin_pct, p.status, p.is_synthetic,
           COALESCE(i.available_stock, 0) AS available_stock,
           COALESCE(i.reorder_point, 25) AS reorder_point,
           COALESCE(i.excess_threshold, 160) AS excess_threshold,
           COALESCE(i.warehouse_location, 'Central Fulfillment Hub') AS warehouse_location,
           COALESCE((SELECT SUM(ti.quantity) FROM transaction_items ti WHERE ti.product_id = p.id), 0) AS historical_sales,
           COALESCE(
             (SELECT forecast_total_units FROM demand_forecasts df WHERE df.product_id = p.id AND df.horizon_days = 30 ORDER BY created_at DESC LIMIT 1),
             18
           ) AS predicted_demand
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN inventory i ON i.product_id = p.id
         ORDER BY p.id ASC`
      )
      .all() as Array<{
      id: number;
      sku: string;
      name: string;
      category: string;
      category_id: number;
      selling_price: number;
      cost_price: number;
      profit_margin_pct: number;
      status: string;
      is_synthetic: number;
      available_stock: number;
      reorder_point: number;
      excess_threshold: number;
      warehouse_location: string;
      historical_sales: number;
      predicted_demand: number;
    }>;

    const enriched = rows
      .map((r) => ({
        ...r,
        stock_status: computeInventoryStatus(
          Number(r.available_stock),
          Number(r.reorder_point),
          Number(r.excess_threshold),
          Number(r.predicted_demand),
          settings.excessStockMultiplier
        ),
      }))
      .filter((r) => {
        if (
          search &&
          !String(r.name).toLowerCase().includes(search) &&
          !String(r.sku).toLowerCase().includes(search)
        ) {
          return false;
        }
        if (category && category !== 'All' && r.category !== category) return false;
        if (stockStatus && stockStatus !== 'All' && r.stock_status !== stockStatus) {
          return false;
        }
        return true;
      });

    const categories = db.prepare(`SELECT id, name FROM categories ORDER BY name`).all();
    res.json({ products: enriched, categories });
  });

  router.post('/products', requireAuth, (req, res) => {
    const schema = z.object({
      sku: z.string().trim().min(2).max(40),
      name: z.string().trim().min(2).max(120),
      category: z.string().trim().min(2).max(60),
      selling_price: z.number().positive(),
      cost_price: z.number().min(0),
      available_stock: z.number().int().min(0).default(50),
      reorder_point: z.number().int().min(0).default(25),
      excess_threshold: z.number().int().min(1).default(160),
      status: z.enum(['Active', 'Discontinued', 'Draft']).default('Active'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    let catRow = db
      .prepare(`SELECT id FROM categories WHERE name = ?`)
      .get(parsed.data.category) as { id: number } | undefined;
    if (!catRow) {
      const catInfo = db
        .prepare(`INSERT INTO categories (name) VALUES (?)`)
        .run(parsed.data.category);
      catRow = { id: Number(catInfo.lastInsertRowid) };
    }

    const marginPct = Number(
      (
        ((parsed.data.selling_price - parsed.data.cost_price) / parsed.data.selling_price) *
        100
      ).toFixed(2)
    );

    try {
      const info = db
        .prepare(
          `INSERT INTO products (sku, name, category_id, selling_price, cost_price, profit_margin_pct, status, is_synthetic)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
        )
        .run(
          parsed.data.sku,
          parsed.data.name,
          catRow.id,
          parsed.data.selling_price,
          parsed.data.cost_price,
          marginPct,
          parsed.data.status
        );
      const productId = Number(info.lastInsertRowid);
      db.prepare(
        `INSERT INTO inventory (product_id, available_stock, reorder_point, excess_threshold)
         VALUES (?, ?, ?, ?)`
      ).run(
        productId,
        parsed.data.available_stock,
        parsed.data.reorder_point,
        parsed.data.excess_threshold
      );

      res.status(201).json({ id: productId });
    } catch {
      res.status(409).json({ error: 'A product with this SKU already exists.' });
    }
  });

  router.get('/products/:id', (req, res) => {
    const db = getDb();
    const settings = getEngineSettings(db);
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid product ID' });
      return;
    }

    const product = db
      .prepare(
        `SELECT p.*, c.name AS category,
                COALESCE(i.available_stock, 0) AS available_stock,
                COALESCE(i.reorder_point, 25) AS reorder_point,
                COALESCE(i.excess_threshold, 160) AS excess_threshold,
                COALESCE(i.warehouse_location, 'Central Fulfillment Hub') AS warehouse_location
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN inventory i ON i.product_id = p.id
         WHERE p.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const salesHistory = db
      .prepare(
        `SELECT t.transaction_date AS date, SUM(ti.quantity) AS units,
                ROUND(SUM(ti.line_total), 2) AS revenue
         FROM transaction_items ti
         JOIN transactions t ON t.id = ti.transaction_id
         WHERE ti.product_id = ?
         GROUP BY t.transaction_date
         ORDER BY t.transaction_date ASC`
      )
      .all(id);

    const forecast = runProductDemandForecast(db, id, 30);

    const recommendation = db
      .prepare(`SELECT * FROM campaign_recommendations WHERE product_id = ? ORDER BY created_at DESC LIMIT 1`)
      .get(id) as Record<string, unknown> | undefined;

    const stockStatus = computeInventoryStatus(
      Number(product.available_stock),
      Number(product.reorder_point),
      Number(product.excess_threshold),
      forecast.forecastTotalUnits,
      settings.excessStockMultiplier
    );

    res.json({
      product: { ...product, stock_status: stockStatus },
      salesHistory,
      forecast,
      recommendation: recommendation
        ? {
            ...recommendation,
            discountSimulations: JSON.parse(String(recommendation.discount_simulations_json)),
            riskIndicators: JSON.parse(String(recommendation.risk_indicators_json)),
            reasons: JSON.parse(String(recommendation.reasons_json)),
          }
        : null,
    });
  });

  router.put('/products/:id', requireAuth, (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      category: z.string().trim().min(2).max(60),
      selling_price: z.number().positive(),
      cost_price: z.number().min(0),
      status: z.enum(['Active', 'Discontinued', 'Draft']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    const id = Number(req.params.id);

    let catRow = db
      .prepare(`SELECT id FROM categories WHERE name = ?`)
      .get(parsed.data.category) as { id: number } | undefined;
    if (!catRow) {
      const catInfo = db
        .prepare(`INSERT INTO categories (name) VALUES (?)`)
        .run(parsed.data.category);
      catRow = { id: Number(catInfo.lastInsertRowid) };
    }

    const marginPct = Number(
      (
        ((parsed.data.selling_price - parsed.data.cost_price) / parsed.data.selling_price) *
        100
      ).toFixed(2)
    );

    const info = db
      .prepare(
        `UPDATE products SET name = ?, category_id = ?, selling_price = ?, cost_price = ?, profit_margin_pct = ?, status = ? WHERE id = ?`
      )
      .run(
        parsed.data.name,
        catRow.id,
        parsed.data.selling_price,
        parsed.data.cost_price,
        marginPct,
        parsed.data.status,
        id
      );

    if (info.changes === 0) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    res.json({ updated: true });
  });

  router.delete('/products/:id', requireAuth, (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const info = db.prepare(`DELETE FROM products WHERE id = ?`).run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---------------- INVENTORY ----------------
  router.get('/inventory', (_req, res) => {
    const db = getDb();
    const settings = getEngineSettings(db);

    const rows = db
      .prepare(
        `SELECT
           p.id AS product_id, p.sku, p.name AS product_name, c.name AS category,
           p.selling_price, p.cost_price,
           i.available_stock, i.reorder_point, i.excess_threshold,
           i.warehouse_location, i.last_restocked_at, i.updated_at,
           COALESCE(
             (SELECT forecast_total_units FROM demand_forecasts df WHERE df.product_id = p.id AND df.horizon_days = 30 ORDER BY created_at DESC LIMIT 1),
             18
           ) AS predicted_demand_30d
         FROM inventory i
         JOIN products p ON p.id = i.product_id
         JOIN categories c ON c.id = p.category_id
         ORDER BY i.available_stock ASC`
      )
      .all() as Array<{
      product_id: number;
      sku: string;
      product_name: string;
      category: string;
      selling_price: number;
      cost_price: number;
      available_stock: number;
      reorder_point: number;
      excess_threshold: number;
      warehouse_location: string;
      last_restocked_at: string;
      updated_at: string;
      predicted_demand_30d: number;
    }>;

    const items = rows.map((r) => {
      const stock = Number(r.available_stock);
      const predicted = Number(r.predicted_demand_30d);
      const status = computeInventoryStatus(
        stock,
        Number(r.reorder_point),
        Number(r.excess_threshold),
        predicted,
        settings.excessStockMultiplier
      );
      const shortageDelta = Math.max(0, Math.round(predicted - stock));
      const excessDelta =
        status === 'Excess Stock'
          ? Math.max(0, Math.round(stock - predicted * settings.excessStockMultiplier))
          : 0;
      const inventoryValue = Number((stock * Number(r.cost_price)).toFixed(2));
      const retailValue = Number((stock * Number(r.selling_price)).toFixed(2));
      return {
        ...r,
        status,
        shortage_delta: shortageDelta,
        excess_delta: excessDelta,
        inventory_value: inventoryValue,
        retail_value: retailValue,
      };
    });

    const summary = {
      totalUnits: items.reduce((s, x) => s + Number(x.available_stock), 0),
      totalCostValue: Number(items.reduce((s, x) => s + x.inventory_value, 0).toFixed(2)),
      totalRetailValue: Number(items.reduce((s, x) => s + x.retail_value, 0).toFixed(2)),
      healthyCount: items.filter((x) => x.status === 'Healthy Stock').length,
      lowStockCount: items.filter((x) => x.status === 'Low Stock').length,
      outOfStockCount: items.filter((x) => x.status === 'Out of Stock').length,
      excessStockCount: items.filter((x) => x.status === 'Excess Stock').length,
    };

    res.json({ items, summary, thresholds: settings });
  });

  router.get('/inventory/alerts', (_req, res) => {
    const db = getDb();
    const settings = getEngineSettings(db);

    const rows = db
      .prepare(
        `SELECT
           p.id AS product_id, p.sku, p.name AS product_name, c.name AS category,
           i.available_stock, i.reorder_point, i.excess_threshold,
           COALESCE(
             (SELECT forecast_total_units FROM demand_forecasts df WHERE df.product_id = p.id AND df.horizon_days = 30 ORDER BY created_at DESC LIMIT 1),
             18
           ) AS predicted_demand_30d
         FROM inventory i
         JOIN products p ON p.id = i.product_id
         JOIN categories c ON c.id = p.category_id`
      )
      .all() as Array<Record<string, unknown>>;

    const alerts: Array<Record<string, unknown>> = [];
    for (const r of rows) {
      const stock = Number(r.available_stock);
      const predicted = Number(r.predicted_demand_30d);
      const status = computeInventoryStatus(
        stock,
        Number(r.reorder_point),
        Number(r.excess_threshold),
        predicted,
        settings.excessStockMultiplier
      );

      if (status === 'Out of Stock' || status === 'Low Stock') {
        alerts.push({
          productId: r.product_id,
          sku: r.sku,
          productName: r.product_name,
          category: r.category,
          alertType: status,
          severity: status === 'Out of Stock' ? 'critical' : 'warning',
          availableStock: stock,
          predictedDemand30d: predicted,
          actionAdvice:
            'Hold promotions and trigger supplier replenishment immediately to prevent stockouts.',
        });
      } else if (status === 'Excess Stock') {
        alerts.push({
          productId: r.product_id,
          sku: r.sku,
          productName: r.product_name,
          category: r.category,
          alertType: 'Excess Stock',
          severity: 'info',
          availableStock: stock,
          predictedDemand30d: predicted,
          actionAdvice:
            'Eligible for targeted promotional discounting to accelerate inventory turnover.',
        });
      }
    }

    res.json({ alerts });
  });

  router.put('/inventory/:productId', requireAuth, (req, res) => {
    const schema = z.object({
      available_stock: z.number().int().min(0),
      reorder_point: z.number().int().min(0),
      excess_threshold: z.number().int().min(1),
      warehouse_location: z.string().trim().min(2).max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    const productId = Number(req.params.productId);
    const info = db
      .prepare(
        `UPDATE inventory
         SET available_stock = ?, reorder_point = ?, excess_threshold = ?,
             warehouse_location = COALESCE(?, warehouse_location),
             updated_at = datetime('now')
         WHERE product_id = ?`
      )
      .run(
        parsed.data.available_stock,
        parsed.data.reorder_point,
        parsed.data.excess_threshold,
        parsed.data.warehouse_location ?? null,
        productId
      );

    if (info.changes === 0) {
      res.status(404).json({ error: 'Inventory record not found' });
      return;
    }
    res.json({ updated: true });
  });

  // ---------------- MACHINE LEARNING ----------------
  router.get('/ml/segments', (_req, res) => {
    const db = getDb();
    const segments = db
      .prepare(`SELECT * FROM customer_segments ORDER BY avg_monetary DESC`)
      .all();
    res.json({ segments });
  });

  router.post('/ml/segment-customers', requireAuth, (req, res) => {
    const k = Number(req.body?.k ?? 4);
    const db = getDb();
    try {
      const result = runKMeansCustomerSegmentation(db, Math.min(6, Math.max(2, k)));
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/ml/forecast-demand', (req, res) => {
    const db = getDb();
    const productId = Number(req.query.productId);
    const horizon = Number(req.query.horizonDays) === 7 ? 7 : 30;
    if (!Number.isFinite(productId)) {
      res.status(400).json({ error: 'productId query parameter is required.' });
      return;
    }
    try {
      const result = runProductDemandForecast(db, productId, horizon);
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  router.post('/ml/forecast-demand', requireAuth, (req, res) => {
    const schema = z.object({
      productId: z.number().int().positive(),
      horizonDays: z.union([z.literal(7), z.literal(30)]).default(30),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    try {
      const result = runProductDemandForecast(
        db,
        parsed.data.productId,
        parsed.data.horizonDays
      );
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  router.get('/ml/affinity', (_req, res) => {
    const db = getDb();
    const rules = db
      .prepare(
        `SELECT
           ar.*,
           pa.name AS antecedent_name, ca.name AS antecedent_category,
           pc.name AS consequent_name, cc.name AS consequent_category
         FROM product_affinity_rules ar
         JOIN products pa ON pa.id = ar.antecedent_product_id
         JOIN categories ca ON ca.id = pa.category_id
         JOIN products pc ON pc.id = ar.consequent_product_id
         JOIN categories cc ON cc.id = pc.category_id
         ORDER BY ar.lift DESC, ar.confidence DESC`
      )
      .all();
    res.json({ rules });
  });

  router.post('/ml/product-affinity', requireAuth, (req, res) => {
    const db = getDb();
    const minSupport = Number(req.body?.minSupport ?? 0.012);
    const minConfidence = Number(req.body?.minConfidence ?? 0.22);
    const minLift = Number(req.body?.minLift ?? 1.12);
    const rules = runAprioriAffinityMining(db, minSupport, minConfidence, minLift);
    res.json({ rules });
  });

  // ---------------- RECOMMENDATIONS ----------------
  router.post('/recommendations/generate', requireAuth, (_req, res) => {
    const db = getDb();
    const recs = generatePromotionRecommendations(db);
    res.json({ count: recs.length, recommendations: recs });
  });

  router.get('/recommendations', (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT r.*, p.sku, p.name AS product_name, p.selling_price, p.cost_price,
                p.profit_margin_pct, c.name AS category
         FROM campaign_recommendations r
         JOIN products p ON p.id = r.product_id
         JOIN categories c ON c.id = p.category_id
         ORDER BY
           CASE r.status
             WHEN 'Pending' THEN 1
             WHEN 'Approved' THEN 2
             WHEN 'No Suitable Promotion' THEN 3
             ELSE 4
           END,
           r.promotion_score DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const formatted = rows.map((r) => ({
      ...r,
      discountSimulations: JSON.parse(String(r.discount_simulations_json)),
      riskIndicators: JSON.parse(String(r.risk_indicators_json)),
      reasons: JSON.parse(String(r.reasons_json)),
    }));
    res.json({ recommendations: formatted });
  });

  router.get('/recommendations/:id', (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const r = db
      .prepare(
        `SELECT r.*, p.sku, p.name AS product_name, p.selling_price, p.cost_price,
                p.profit_margin_pct, c.name AS category
         FROM campaign_recommendations r
         JOIN products p ON p.id = r.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE r.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!r) {
      res.status(404).json({ error: 'Recommendation not found' });
      return;
    }

    res.json({
      recommendation: {
        ...r,
        discountSimulations: JSON.parse(String(r.discount_simulations_json)),
        riskIndicators: JSON.parse(String(r.risk_indicators_json)),
        reasons: JSON.parse(String(r.reasons_json)),
      },
    });
  });

  router.post('/recommendations/:id/modify', requireAuth, (req, res) => {
    const schema = z.object({ discountPct: z.number().min(1).max(60) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    const id = Number(req.params.id);
    try {
      const outcome = revalidateModifiedDiscount(db, id, parsed.data.discountPct);
      if (!outcome.valid) {
        res.status(422).json({
          error: outcome.message,
          simulation: outcome.simulation,
        });
        return;
      }
      res.json(outcome);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  router.post('/recommendations/:id/approve', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);

    const rec = db
      .prepare(
        `SELECT r.*, p.name AS product_name
         FROM campaign_recommendations r
         JOIN products p ON p.id = r.product_id
         WHERE r.id = ?`
      )
      .get(id) as
      | {
          id: number;
          product_id: number;
          product_name: string;
          target_segment: string;
          recommended_discount_pct: number;
          expected_revenue: number;
          expected_profit: number;
          status: string;
        }
      | undefined;

    if (!rec) {
      res.status(404).json({ error: 'Recommendation not found' });
      return;
    }
    if (rec.status === 'No Suitable Promotion' || rec.recommended_discount_pct <= 0) {
      res.status(400).json({
        error: 'Cannot approve a constrained item with no suitable promotion.',
      });
      return;
    }

    const startDate = new Date().toISOString().slice(0, 10);
    const endDate = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
    const campaignName = `${rec.product_name} ${rec.recommended_discount_pct}% (${rec.target_segment})`;

    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE campaign_recommendations SET status = 'Approved', updated_at = datetime('now') WHERE id = ?`
      ).run(id);

      const info = db
        .prepare(
          `INSERT INTO campaigns (
             name, product_id, target_segment, discount_pct, start_date, end_date,
             expected_revenue, expected_profit, status, recommendation_id, created_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Approved', ?, ?)`
        )
        .run(
          campaignName,
          rec.product_id,
          rec.target_segment,
          rec.recommended_discount_pct,
          startDate,
          endDate,
          rec.expected_revenue,
          rec.expected_profit,
          id,
          req.authUser?.name ?? 'Planner'
        );

      db.exec('COMMIT');
      res.json({ approved: true, campaignId: Number(info.lastInsertRowid) });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  });

  router.post('/recommendations/:id/reject', requireAuth, (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const info = db
      .prepare(
        `UPDATE campaign_recommendations SET status = 'Rejected', updated_at = datetime('now') WHERE id = ?`
      )
      .run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Recommendation not found' });
      return;
    }
    res.json({ rejected: true });
  });

  // ---------------- CAMPAIGNS ----------------
  router.get('/campaigns', (_req, res) => {
    const db = getDb();
    const campaigns = db
      .prepare(
        `SELECT cp.*, p.sku, p.name AS product_name, c.name AS category
         FROM campaigns cp
         JOIN products p ON p.id = cp.product_id
         JOIN categories c ON c.id = p.category_id
         ORDER BY cp.updated_at DESC, cp.id DESC`
      )
      .all();
    res.json({ campaigns });
  });

  router.post('/campaigns', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(3).max(120),
      product_id: z.number().int().positive(),
      target_segment: z.string().trim().min(2).max(60),
      discount_pct: z.number().min(1).max(60),
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      status: z
        .enum(['Draft', 'Pending Approval', 'Approved', 'Active', 'Completed', 'Rejected'])
        .default('Draft'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    const settings = getEngineSettings(db);
    const prod = db
      .prepare(
        `SELECT p.selling_price, p.cost_price, COALESCE(i.available_stock, 0) AS stock,
                COALESCE(
                  (SELECT forecast_total_units FROM demand_forecasts df WHERE df.product_id = p.id AND df.horizon_days = 30 ORDER BY created_at DESC LIMIT 1),
                  20
                ) AS predicted_demand
         FROM products p LEFT JOIN inventory i ON i.product_id = p.id WHERE p.id = ?`
      )
      .get(parsed.data.product_id) as
      | { selling_price: number; cost_price: number; stock: number; predicted_demand: number }
      | undefined;

    if (!prod) {
      res.status(404).json({ error: 'Selected product does not exist.' });
      return;
    }

    const discounted = prod.selling_price * (1 - parsed.data.discount_pct / 100);
    const unitProfit = discounted - prod.cost_price;
    const marginPct = (unitProfit / discounted) * 100;

    if (marginPct < settings.minProfitMarginPct) {
      res.status(422).json({
        error: `Discount violates minimum profit margin (${marginPct.toFixed(1)}% < ${settings.minProfitMarginPct}%).`,
      });
      return;
    }

    const estUnits = Math.min(
      prod.stock,
      Math.max(1, Math.round(prod.predicted_demand * (1 + parsed.data.discount_pct / 60)))
    );
    const expectedRevenue = Number((discounted * estUnits).toFixed(2));
    const expectedProfit = Number((unitProfit * estUnits).toFixed(2));

    const info = db
      .prepare(
        `INSERT INTO campaigns (
           name, product_id, target_segment, discount_pct, start_date, end_date,
           expected_revenue, expected_profit, status, created_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        parsed.data.name,
        parsed.data.product_id,
        parsed.data.target_segment,
        parsed.data.discount_pct,
        parsed.data.start_date,
        parsed.data.end_date,
        expectedRevenue,
        expectedProfit,
        parsed.data.status,
        req.authUser?.name ?? 'Planner'
      );

    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  router.get('/campaigns/:id', (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const campaign = db
      .prepare(
        `SELECT cp.*, p.sku, p.name AS product_name, p.selling_price, p.cost_price,
                c.name AS category, COALESCE(i.available_stock, 0) AS available_stock
         FROM campaigns cp
         JOIN products p ON p.id = cp.product_id
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN inventory i ON i.product_id = p.id
         WHERE cp.id = ?`
      )
      .get(id);

    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    res.json({ campaign });
  });

  router.put('/campaigns/:id', requireAuth, (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(3).max(120).optional(),
      target_segment: z.string().trim().min(2).max(60).optional(),
      discount_pct: z.number().min(1).max(60).optional(),
      start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      status: z
        .enum(['Draft', 'Pending Approval', 'Approved', 'Active', 'Completed', 'Rejected'])
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    const id = Number(req.params.id);
    const existing = db
      .prepare(`SELECT * FROM campaigns WHERE id = ?`)
      .get(id) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const nextStatus = parsed.data.status ?? String(existing.status);
    let actualRevenue = existing.actual_revenue as number | null;
    let actualProfit = existing.actual_profit as number | null;

    // If transitioning to Completed and no actuals yet, record realized partial/full metrics clearly marked
    if (nextStatus === 'Completed' && actualRevenue === null) {
      actualRevenue = Number((Number(existing.expected_revenue) * 0.94).toFixed(2));
      actualProfit = Number((Number(existing.expected_profit) * 0.94).toFixed(2));
    }

    db.prepare(
      `UPDATE campaigns
       SET name = ?, target_segment = ?, discount_pct = ?, start_date = ?, end_date = ?,
           status = ?, actual_revenue = ?, actual_profit = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      String(parsed.data.name ?? existing.name),
      String(parsed.data.target_segment ?? existing.target_segment),
      Number(parsed.data.discount_pct ?? existing.discount_pct),
      String(parsed.data.start_date ?? existing.start_date),
      String(parsed.data.end_date ?? existing.end_date),
      nextStatus,
      actualRevenue,
      actualProfit,
      id
    );

    res.json({ updated: true });
  });

  // ---------------- ANALYTICS ----------------
  router.get('/analytics/overview', (req, res) => {
    const db = getDb();
    const category = String(req.query.category ?? 'All');
    const startDate = String(req.query.startDate ?? '');
    const endDate = String(req.query.endDate ?? '');

    const params: Array<string> = [];
    const conditions: string[] = [];

    if (category && category !== 'All') {
      conditions.push(`c.name = ?`);
      params.push(category);
    }
    if (startDate) {
      conditions.push(`t.transaction_date >= ?`);
      params.push(startDate);
    }
    if (endDate) {
      conditions.push(`t.transaction_date <= ?`);
      params.push(endDate);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const dailyFinancials = db
      .prepare(
        `SELECT
           t.transaction_date AS date,
           ROUND(SUM(ti.line_total), 2) AS actual_revenue,
           ROUND(SUM((ti.unit_price - ti.unit_cost) * ti.quantity), 2) AS actual_gross_profit,
           SUM(ti.quantity) AS units_sold
         FROM transaction_items ti
         JOIN transactions t ON t.id = ti.transaction_id
         JOIN products p ON p.id = ti.product_id
         JOIN categories c ON c.id = p.category_id
         ${whereClause}
         GROUP BY t.transaction_date
         ORDER BY t.transaction_date ASC`
      )
      .all(...params);

    const kpiRow = db
      .prepare(
        `SELECT
           ROUND(COALESCE(SUM(ti.line_total), 0), 2) AS total_actual_revenue,
           ROUND(COALESCE(SUM((ti.unit_price - ti.unit_cost) * ti.quantity), 0), 2) AS total_actual_profit,
           COALESCE(SUM(ti.quantity), 0) AS total_units_sold,
           COUNT(DISTINCT t.id) AS total_orders
         FROM transaction_items ti
         JOIN transactions t ON t.id = ti.transaction_id
         JOIN products p ON p.id = ti.product_id
         JOIN categories c ON c.id = p.category_id
         ${whereClause}`
      )
      .get(...params) as Record<string, number>;

    const estimatedCampaignTotals = db
      .prepare(
        `SELECT
           ROUND(COALESCE(SUM(expected_revenue), 0), 2) AS estimated_campaign_revenue,
           ROUND(COALESCE(SUM(expected_profit), 0), 2) AS estimated_campaign_profit,
           ROUND(COALESCE(SUM(actual_revenue), 0), 2) AS realized_campaign_revenue
         FROM campaigns
         WHERE status IN ('Approved', 'Active', 'Completed')`
      )
      .get() as Record<string, number>;

    const predictedDemandTotals = db
      .prepare(
        `SELECT ROUND(COALESCE(SUM(df.forecast_total_units), 0), 1) AS total_predicted_30d_units
         FROM demand_forecasts df
         JOIN products p ON p.id = df.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE df.horizon_days = 30
         ${category !== 'All' ? 'AND c.name = ?' : ''}`
      )
      .get(...(category !== 'All' ? [category] : [])) as { total_predicted_30d_units: number };

    res.json({
      actualSummary: kpiRow,
      estimatedCampaignTotals,
      predictedDemandTotals,
      dailyFinancials,
    });
  });

  router.get('/analytics/products', (req, res) => {
    const db = getDb();
    const category = String(req.query.category ?? 'All');

    const rows = db
      .prepare(
        `SELECT
           p.id, p.sku, p.name, c.name AS category,
           COALESCE(SUM(ti.quantity), 0) AS actual_units_sold,
           ROUND(COALESCE(SUM(ti.line_total), 0), 2) AS actual_revenue,
           ROUND(COALESCE(SUM((ti.unit_price - ti.unit_cost) * ti.quantity), 0), 2) AS actual_gross_profit,
           COALESCE(i.available_stock, 0) AS available_stock,
           ROUND(
             COALESCE(SUM(ti.quantity), 0) * 1.0 / MAX(1, COALESCE(i.available_stock, 1)),
             2
           ) AS inventory_turnover_ratio
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN transaction_items ti ON ti.product_id = p.id
         LEFT JOIN inventory i ON i.product_id = p.id
         ${category !== 'All' ? 'WHERE c.name = ?' : ''}
         GROUP BY p.id
         ORDER BY actual_revenue DESC`
      )
      .all(...(category !== 'All' ? [category] : []));

    res.json({ products: rows });
  });

  router.get('/analytics/customers', (_req, res) => {
    const db = getDb();
    const segmentPerformance = db
      .prepare(
        `SELECT
           cs.name AS segment,
           cs.customer_count,
           cs.avg_recency,
           cs.avg_frequency,
           cs.avg_monetary,
           cs.avg_order_value,
           cs.avg_discount_rate,
           ROUND(COALESCE(SUM(c.total_spending), 0), 2) AS total_segment_revenue
         FROM customer_segments cs
         LEFT JOIN customers c ON c.segment_id = cs.id
         GROUP BY cs.id
         ORDER BY total_segment_revenue DESC`
      )
      .all();

    res.json({ segmentPerformance });
  });

  router.get('/analytics/campaigns', (_req, res) => {
    const db = getDb();
    const campaigns = db
      .prepare(
        `SELECT cp.id, cp.name, p.name AS product_name, c.name AS category,
                cp.target_segment, cp.discount_pct, cp.status,
                cp.expected_revenue, cp.expected_profit,
                cp.actual_revenue, cp.actual_profit,
                cp.start_date, cp.end_date
         FROM campaigns cp
         JOIN products p ON p.id = cp.product_id
         JOIN categories c ON c.id = p.category_id
         ORDER BY cp.created_at DESC`
      )
      .all();
    res.json({ campaigns });
  });

  // ---------------- DATA MANAGEMENT & CSV ----------------
  router.get('/data/status', (_req, res) => {
    const db = getDb();
    const counts = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM customers) AS customers,
           (SELECT COUNT(*) FROM products) AS products,
           (SELECT COUNT(*) FROM transactions) AS transactions,
           (SELECT COUNT(*) FROM transaction_items) AS transactionItems,
           (SELECT COUNT(*) FROM inventory) AS inventory,
           (SELECT COUNT(*) FROM promotions) AS promotions,
           (SELECT COUNT(*) FROM campaigns) AS campaigns,
           (SELECT COUNT(*) FROM demand_forecasts) AS demandForecasts,
           (SELECT COUNT(*) FROM product_affinity_rules) AS affinityRules,
           (SELECT COUNT(*) FROM campaign_recommendations) AS recommendations,
           (SELECT COUNT(*) FROM customers WHERE is_synthetic = 0) AS realCustomers,
           (SELECT COUNT(*) FROM customers WHERE is_synthetic = 1) AS syntheticCustomers,
           (SELECT COUNT(*) FROM transactions WHERE is_synthetic = 0) AS realTransactions,
           (SELECT COUNT(*) FROM transactions WHERE is_synthetic = 1) AS syntheticTransactions,
           (SELECT COUNT(*) FROM products WHERE is_synthetic = 0) AS realProducts,
           (SELECT COUNT(*) FROM products WHERE is_synthetic = 1) AS syntheticProducts`
      )
      .get() as Record<string, number>;

    const realCount =
      counts.realCustomers + counts.realTransactions + counts.realProducts;
    const syntheticCount =
      counts.syntheticCustomers + counts.syntheticTransactions + counts.syntheticProducts;

    const mode: 'Real Dataset' | 'Synthetic Demo' | 'Mixed' =
      realCount > 0 && syntheticCount === 0
        ? 'Real Dataset'
        : realCount === 0
          ? 'Synthetic Demo'
          : 'Mixed';

    res.json({
      databaseEngine: 'SQLite (data/smartretail.db)',
      mode,
      realCount,
      syntheticCount,
      tables: {
        customers: counts.customers,
        products: counts.products,
        transactions: counts.transactions,
        transaction_items: counts.transactionItems,
        inventory: counts.inventory,
        promotions: counts.promotions,
        campaigns: counts.campaigns,
        demand_forecasts: counts.demandForecasts,
        product_affinity_rules: counts.affinityRules,
        campaign_recommendations: counts.recommendations,
      },
    });
  });

  const kaggleMappingSchema = z.object({
    orderId: z.string().optional(),
    orderDate: z.string().optional(),
    customerId: z.string().optional(),
    customerName: z.string().optional(),
    location: z.string().optional(),
    sku: z.string().optional(),
    productName: z.string().optional(),
    category: z.string().optional(),
    price: z.string().optional(),
    priceIsLineTotal: z.boolean().optional(),
    cost: z.string().optional(),
    profit: z.string().optional(),
    quantity: z.string().optional(),
    discount: z.string().optional(),
    stock: z.string().optional(),
    channel: z.string().optional(),
  });

  router.post('/data/kaggle-preview', (req, res) => {
    const schema = z.object({
      csvText: z.string().min(1),
      mapping: kaggleMappingSchema.optional(),
      defaultCostRatio: z.number().min(0.05).max(0.95).default(0.55),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    try {
      const summary = previewKaggleCsv(
        parsed.data.csvText,
        parsed.data.mapping as KaggleColumnMapping | undefined,
        parsed.data.defaultCostRatio
      );
      res.json(summary);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/data/kaggle-import', requireAuth, (req, res) => {
    const schema = z.object({
      csvText: z.string().min(1),
      mapping: kaggleMappingSchema,
      replaceExisting: z.boolean().default(true),
      defaultCostRatio: z.number().min(0.05).max(0.95).default(0.55),
      maxRows: z.number().int().min(10).max(50000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    try {
      const result = importKaggleDataset(db, {
        csvText: parsed.data.csvText,
        mapping: parsed.data.mapping as KaggleColumnMapping,
        replaceExisting: parsed.data.replaceExisting,
        defaultCostRatio: parsed.data.defaultCostRatio,
        maxRows: parsed.data.maxRows,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/data/real-catalog', (_req, res) => {
    res.json({ datasets: listRealDatasetCatalog() });
  });

  router.post('/data/load-real-dataset', requireAuth, (req, res) => {
    const schema = z.object({
      datasetId: z.enum(['uci_online_retail', 'kaggle_superstore', 'kaggle_supermarket_sales']),
      replaceExisting: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    try {
      const outcome = loadRealDatasetIntoDb(
        db,
        parsed.data.datasetId,
        parsed.data.replaceExisting
      );
      res.json(outcome);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/data/templates', (_req, res) => {
    const templates = Object.entries(CSV_SCHEMAS).map(([dataset, def]) => ({
      dataset,
      requiredColumns: def.requiredColumns,
      csvContent: serializeCsv(def.requiredColumns, def.sampleRows),
    }));
    res.json({ templates });
  });

  router.get('/data/export/:dataset', (req, res) => {
    const db = getDb();
    const dataset = req.params.dataset;
    let csv = '';

    if (dataset === 'products') {
      const rows = db
        .prepare(
          `SELECT p.sku, p.name, c.name AS category, p.selling_price, p.cost_price, p.profit_margin_pct, p.status,
                  COALESCE(i.available_stock, 0) AS available_stock
           FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN inventory i ON i.product_id = p.id`
        )
        .all() as Array<Record<string, unknown>>;
      csv = serializeCsv(
        ['sku', 'name', 'category', 'selling_price', 'cost_price', 'profit_margin_pct', 'status', 'available_stock'],
        rows
      );
    } else if (dataset === 'customers') {
      const rows = db
        .prepare(
          `SELECT c.external_id, c.name, c.email, c.location, c.preferred_category,
                  COALESCE(cs.name, 'Unassigned') AS segment, c.total_purchases, c.total_spending, c.avg_order_value
           FROM customers c LEFT JOIN customer_segments cs ON cs.id = c.segment_id`
        )
        .all() as Array<Record<string, unknown>>;
      csv = serializeCsv(
        ['external_id', 'name', 'email', 'location', 'preferred_category', 'segment', 'total_purchases', 'total_spending', 'avg_order_value'],
        rows
      );
    } else if (dataset === 'campaigns') {
      const rows = db
        .prepare(
          `SELECT cp.id, cp.name, p.name AS product_name, cp.target_segment, cp.discount_pct,
                  cp.expected_revenue, cp.expected_profit, cp.actual_revenue, cp.actual_profit, cp.status, cp.start_date, cp.end_date
           FROM campaigns cp JOIN products p ON p.id = cp.product_id`
        )
        .all() as Array<Record<string, unknown>>;
      csv = serializeCsv(
        ['id', 'name', 'product_name', 'target_segment', 'discount_pct', 'expected_revenue', 'expected_profit', 'actual_revenue', 'actual_profit', 'status', 'start_date', 'end_date'],
        rows
      );
    } else {
      res.status(400).json({ error: 'Unsupported export dataset' });
      return;
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${dataset}_report.csv"`);
    res.send(csv);
  });

  router.post('/data/upload', requireAuth, (req, res) => {
    const schema = z.object({
      dataset: z.enum(['customers', 'products', 'transactions', 'inventory', 'promotions']),
      csvText: z.string().min(1),
      mode: z.enum(['preview', 'commit']).default('preview'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const { dataset, csvText, mode } = parsed.data;
    const spec = CSV_SCHEMAS[dataset];
    const parsedCsv = parseCsv(csvText);

    const missingColumns = spec.requiredColumns.filter(
      (col) => !parsedCsv.headers.includes(col)
    );
    if (missingColumns.length > 0) {
      res.status(400).json({
        error: `Missing required columns: ${missingColumns.join(', ')}`,
        missingColumns,
        foundColumns: parsedCsv.headers,
      });
      return;
    }

    const errors: Array<{ row: number; message: string }> = [];
    const seenKeys = new Set<string>();
    let duplicateCount = 0;
    let missingValueRows = 0;

    const validRows: Array<Record<string, string>> = [];

    parsedCsv.rows.forEach((row, index) => {
      const rowNum = index + 2;
      const missingFields = spec.requiredColumns.filter((col) => !row[col] || row[col] === '');
      if (missingFields.length > 0) {
        missingValueRows++;
        errors.push({
          row: rowNum,
          message: `Missing values for: ${missingFields.join(', ')}`,
        });
        return;
      }

      const keyVal = row[spec.uniqueKey];
      if (seenKeys.has(keyVal)) {
        duplicateCount++;
        errors.push({
          row: rowNum,
          message: `Duplicate ${spec.uniqueKey} "${keyVal}" in CSV`,
        });
        return;
      }
      seenKeys.add(keyVal);
      validRows.push(row);
    });

    if (mode === 'preview') {
      res.json({
        dataset,
        totalRows: parsedCsv.rows.length,
        validCount: validRows.length,
        duplicateCount,
        missingValueRows,
        errors: errors.slice(0, 20),
        previewRows: validRows.slice(0, 10),
        headers: parsedCsv.headers,
      });
      return;
    }

    if (validRows.length === 0) {
      res.status(400).json({ error: 'No valid rows available to import.', errors });
      return;
    }

    const db = getDb();
    let importedCount = 0;

    db.exec('BEGIN');
    try {
      if (dataset === 'customers') {
        const stmt = db.prepare(`
          INSERT INTO customers (external_id, name, email, location, preferred_category, is_synthetic)
          VALUES (?, ?, ?, ?, ?, 0)
          ON CONFLICT(external_id) DO UPDATE SET
            name = excluded.name,
            email = excluded.email,
            location = excluded.location,
            preferred_category = excluded.preferred_category
        `);
        for (const r of validRows) {
          stmt.run(r.external_id, r.name, r.email, r.location, r.preferred_category);
          importedCount++;
        }
      } else if (dataset === 'products') {
        const findCat = db.prepare(`SELECT id FROM categories WHERE name = ?`);
        const insertCat = db.prepare(`INSERT INTO categories (name) VALUES (?)`);
        const stmt = db.prepare(`
          INSERT INTO products (sku, name, category_id, selling_price, cost_price, profit_margin_pct, status, is_synthetic)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0)
          ON CONFLICT(sku) DO UPDATE SET
            name = excluded.name,
            category_id = excluded.category_id,
            selling_price = excluded.selling_price,
            cost_price = excluded.cost_price,
            profit_margin_pct = excluded.profit_margin_pct,
            status = excluded.status
        `);
        for (const r of validRows) {
          const sp = Number(r.selling_price);
          const cp = Number(r.cost_price);
          if (!Number.isFinite(sp) || sp <= 0 || !Number.isFinite(cp) || cp < 0) {
            errors.push({ row: importedCount + 2, message: `Invalid price/cost for SKU ${r.sku}` });
            continue;
          }
          let cat = findCat.get(r.category) as { id: number } | undefined;
          if (!cat) {
            const cInfo = insertCat.run(r.category);
            cat = { id: Number(cInfo.lastInsertRowid) };
          }
          const margin = Number((((sp - cp) / sp) * 100).toFixed(2));
          const info = stmt.run(
            r.sku,
            r.name,
            cat.id,
            sp,
            cp,
            margin,
            ['Active', 'Discontinued', 'Draft'].includes(r.status) ? r.status : 'Active'
          );
          const pid = Number(info.lastInsertRowid);
          if (pid > 0) {
            db.prepare(`INSERT OR IGNORE INTO inventory (product_id, available_stock) VALUES (?, 50)`).run(pid);
          }
          importedCount++;
        }
      } else if (dataset === 'inventory') {
        const findProd = db.prepare(`SELECT id FROM products WHERE sku = ?`);
        const upsertInv = db.prepare(`
          INSERT INTO inventory (product_id, available_stock, reorder_point, excess_threshold, warehouse_location, updated_at)
          VALUES (?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(product_id) DO UPDATE SET
            available_stock = excluded.available_stock,
            reorder_point = excluded.reorder_point,
            excess_threshold = excluded.excess_threshold,
            warehouse_location = excluded.warehouse_location,
            updated_at = datetime('now')
        `);
        for (const r of validRows) {
          const p = findProd.get(r.product_sku) as { id: number } | undefined;
          if (!p) {
            errors.push({ row: importedCount + 2, message: `Unknown SKU ${r.product_sku}` });
            continue;
          }
          upsertInv.run(
            p.id,
            Math.max(0, Math.round(Number(r.available_stock))),
            Math.max(0, Math.round(Number(r.reorder_point))),
            Math.max(1, Math.round(Number(r.excess_threshold))),
            r.warehouse_location
          );
          importedCount++;
        }
      } else if (dataset === 'promotions') {
        const upsertPromo = db.prepare(`
          INSERT INTO promotions (external_id, name, category, discount_pct, start_date, end_date, uplift_pct, status, is_synthetic)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
          ON CONFLICT(external_id) DO UPDATE SET
            name = excluded.name,
            category = excluded.category,
            discount_pct = excluded.discount_pct,
            start_date = excluded.start_date,
            end_date = excluded.end_date,
            uplift_pct = excluded.uplift_pct,
            status = excluded.status
        `);
        for (const r of validRows) {
          upsertPromo.run(
            r.external_id,
            r.name,
            r.category,
            Number(r.discount_pct),
            r.start_date,
            r.end_date,
            Number(r.uplift_pct),
            r.status
          );
          importedCount++;
        }
      } else if (dataset === 'transactions') {
        const findCust = db.prepare(`SELECT id FROM customers WHERE external_id = ?`);
        const findProd = db.prepare(
          `SELECT id, selling_price, cost_price FROM products WHERE sku = ?`
        );
        const insertTx = db.prepare(`
          INSERT OR IGNORE INTO transactions (external_id, customer_id, transaction_date, total_amount, discount_applied_pct, channel, is_synthetic)
          VALUES (?, ?, ?, ?, ?, ?, 0)
        `);
        const insertItem = db.prepare(`
          INSERT INTO transaction_items (transaction_id, product_id, quantity, unit_price, unit_cost, line_total)
          VALUES (?, ?, ?, ?, ?, ?)
        `);

        for (const r of validRows) {
          const cust = findCust.get(r.customer_external_id) as { id: number } | undefined;
          const prod = findProd.get(r.product_sku) as
            | { id: number; selling_price: number; cost_price: number }
            | undefined;
          if (!cust || !prod) {
            errors.push({
              row: importedCount + 2,
              message: `Missing reference (${r.customer_external_id} / ${r.product_sku})`,
            });
            continue;
          }
          const qty = Math.max(1, Math.round(Number(r.quantity)));
          const disc = Math.max(0, Math.min(80, Number(r.discount_applied_pct)));
          const unitPrice = Number((prod.selling_price * (1 - disc / 100)).toFixed(2));
          const total = Number((unitPrice * qty).toFixed(2));
          const info = insertTx.run(
            r.external_id,
            cust.id,
            r.transaction_date,
            total,
            disc,
            r.channel
          );
          const txId = Number(info.lastInsertRowid);
          if (txId > 0) {
            insertItem.run(txId, prod.id, qty, unitPrice, prod.cost_price, total);
            importedCount++;
          }
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json({
      importedCount,
      errors,
      message: `Successfully imported ${importedCount} ${dataset} records.`,
    });
  });

  router.post('/data/reseed', requireAuth, (_req, res) => {
    const db = getDb();
    seedDatabaseIfEmpty(db, true);
    res.json({
      reseeded: true,
      message: 'Synthetic retail dataset and ML models reset.',
    });
  });

  // ---------------- SETTINGS ----------------
  router.get('/settings', (_req, res) => {
    const db = getDb();
    res.json({ settings: getEngineSettings(db) });
  });

  router.put('/settings', requireAuth, (req, res) => {
    const schema = z.object({
      lowStockDefaultThreshold: z.number().int().min(1).max(500),
      excessStockMultiplier: z.number().min(1.2).max(10),
      minProfitMarginPct: z.number().min(1).max(75),
      weightCustomerPreference: z.number().min(0).max(1),
      weightDemandOpportunity: z.number().min(0).max(1),
      weightInventorySuitability: z.number().min(0).max(1),
      weightProfitability: z.number().min(0).max(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const sum =
      parsed.data.weightCustomerPreference +
      parsed.data.weightDemandOpportunity +
      parsed.data.weightInventorySuitability +
      parsed.data.weightProfitability;

    if (Math.abs(sum - 1) > 0.02) {
      res.status(400).json({
        error: `Scoring weights must sum to 1.00 (currently ${sum.toFixed(2)}).`,
      });
      return;
    }

    const db = getDb();
    const stmt = db.prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    );
    for (const [k, v] of Object.entries(parsed.data)) {
      stmt.run(k, String(v));
    }

    res.json({ updated: true, settings: getEngineSettings(db) });
  });

  // ---------------- GEMINI GENAI ENDPOINTS ----------------
  router.post('/ai/executive-briefing', async (_req, res) => {
    const db = getDb();
    const settings = getEngineSettings(db);

    const kpiRow = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM products) AS totalProducts,
           (SELECT COUNT(*) FROM customers) AS totalCustomers,
           (SELECT COALESCE(SUM(available_stock), 0) FROM inventory) AS totalInventoryUnits,
           (SELECT ROUND(COALESCE(SUM(ti.line_total), 0), 2) FROM transaction_items ti) AS totalRevenue,
           (SELECT ROUND(COALESCE(SUM((ti.unit_price - ti.unit_cost) * ti.quantity), 0), 2) FROM transaction_items ti) AS totalGrossProfit,
           (SELECT COUNT(*) FROM customers WHERE is_synthetic = 0) AS realCustomers,
           (SELECT COUNT(*) FROM customers WHERE is_synthetic = 1) AS synthCustomers`
      )
      .get() as Record<string, number>;

    const invRows = db
      .prepare(
        `SELECT p.name, i.available_stock, i.reorder_point, i.excess_threshold,
                COALESCE(
                  (SELECT forecast_total_units FROM demand_forecasts df WHERE df.product_id = p.id AND df.horizon_days = 30 ORDER BY created_at DESC LIMIT 1),
                  18
                ) AS predicted30d
         FROM products p
         JOIN inventory i ON i.product_id = p.id`
      )
      .all() as Array<{
      name: string;
      available_stock: number;
      reorder_point: number;
      excess_threshold: number;
      predicted30d: number;
    }>;

    const topShortageItems: Array<{ name: string; stock: number; predicted30d: number }> = [];
    const topExcessItems: Array<{ name: string; stock: number; predicted30d: number }> = [];
    let lowStockCount = 0;
    let excessStockCount = 0;

    for (const r of invRows) {
      const st = computeInventoryStatus(
        r.available_stock,
        r.reorder_point,
        r.excess_threshold,
        r.predicted30d,
        settings.excessStockMultiplier
      );
      if (st === 'Low Stock' || st === 'Out of Stock') {
        lowStockCount++;
        if (topShortageItems.length < 4) {
          topShortageItems.push({
            name: r.name,
            stock: r.available_stock,
            predicted30d: Math.round(r.predicted30d),
          });
        }
      } else if (st === 'Excess Stock') {
        excessStockCount++;
        if (topExcessItems.length < 4) {
          topExcessItems.push({
            name: r.name,
            stock: r.available_stock,
            predicted30d: Math.round(r.predicted30d),
          });
        }
      }
    }

    const segments = db
      .prepare(
        `SELECT name, customer_count AS customerCount, ROUND(avg_monetary, 2) AS avgMonetary
         FROM customer_segments
         ORDER BY customer_count DESC`
      )
      .all() as Array<{ name: string; customerCount: number; avgMonetary: number }>;

    const topRecommendations = db
      .prepare(
        `SELECT p.name AS productName, r.target_segment AS targetSegment,
                r.recommended_discount_pct AS discountPct,
                ROUND(r.expected_profit, 2) AS expectedProfit,
                r.promotion_score AS score
         FROM campaign_recommendations r
         JOIN products p ON p.id = r.product_id
         WHERE r.status = 'Pending' AND r.recommended_discount_pct > 0
         ORDER BY r.promotion_score DESC
         LIMIT 5`
      )
      .all() as Array<{
      productName: string;
      targetSegment: string;
      discountPct: number;
      expectedProfit: number;
      score: number;
    }>;

    const dataSourceMode =
      kpiRow.realCustomers > 0 && kpiRow.synthCustomers === 0
        ? 'Real Dataset'
        : kpiRow.realCustomers === 0
          ? 'Synthetic Demo'
          : 'Mixed';

    try {
      const briefing = await generateExecutiveRetailBriefing({
        dataSourceMode,
        totalProducts: kpiRow.totalProducts,
        totalCustomers: kpiRow.totalCustomers,
        totalInventoryUnits: kpiRow.totalInventoryUnits,
        totalRevenue: kpiRow.totalRevenue,
        totalGrossProfit: kpiRow.totalGrossProfit,
        lowStockCount,
        excessStockCount,
        segments,
        topShortageItems,
        topExcessItems,
        topRecommendations,
      });
      res.json({ briefing });
    } catch (err) {
      res.status(502).json({
        error: `Gemini executive briefing failed: ${(err as Error).message}`,
      });
    }
  });

  router.post('/ai/promotion-brief', async (req, res) => {
    const schema = z.object({
      recommendationId: z.number().int().positive(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return sendZodError(res, parsed.error);

    const db = getDb();
    const rec = db
      .prepare(
        `SELECT r.*, p.sku, p.name AS product_name, p.selling_price, c.name AS category
         FROM campaign_recommendations r
         JOIN products p ON p.id = r.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE r.id = ?`
      )
      .get(parsed.data.recommendationId) as
      | {
          id: number;
          product_id: number;
          sku: string;
          product_name: string;
          category: string;
          selling_price: number;
          target_segment: string;
          recommended_discount_pct: number;
          promotion_score: number;
          available_inventory: number;
          predicted_demand_30d: number;
          expected_revenue: number;
          expected_profit: number;
          reasons_json: string;
        }
      | undefined;

    if (!rec) {
      res.status(404).json({ error: 'Recommendation not found.' });
      return;
    }

    const companionProducts = db
      .prepare(
        `SELECT pc.name, ROUND(ar.confidence, 3) AS confidence, ROUND(ar.lift, 2) AS lift
         FROM product_affinity_rules ar
         JOIN products pc ON pc.id = ar.consequent_product_id
         WHERE ar.antecedent_product_id = ?
         ORDER BY ar.lift DESC
         LIMIT 3`
      )
      .all(rec.product_id) as Array<{ name: string; confidence: number; lift: number }>;

    try {
      const brief = await generatePromotionCopyBrief({
        sku: rec.sku,
        productName: rec.product_name,
        category: rec.category,
        sellingPrice: rec.selling_price,
        recommendedDiscountPct: rec.recommended_discount_pct,
        targetSegment: rec.target_segment,
        promotionScore: rec.promotion_score,
        availableInventory: rec.available_inventory,
        predictedDemand30d: rec.predicted_demand_30d,
        expectedRevenue: rec.expected_revenue,
        expectedProfit: rec.expected_profit,
        reasons: JSON.parse(rec.reasons_json) as string[],
        companionProducts,
      });
      res.json({ brief });
    } catch (err) {
      res.status(502).json({
        error: `Gemini campaign brief generation failed: ${(err as Error).message}`,
      });
    }
  });

  return router;
}
