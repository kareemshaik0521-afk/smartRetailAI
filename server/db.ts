import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'smartretail.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = new DatabaseSync(DB_PATH);
    dbInstance.exec('PRAGMA foreign_keys = ON;');
    dbInstance.exec('PRAGMA journal_mode = WAL;');
    initializeSchema(dbInstance);
  }
  return dbInstance;
}

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'analyst',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_segments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      cluster_index INTEGER NOT NULL,
      avg_recency REAL NOT NULL DEFAULT 0,
      avg_frequency REAL NOT NULL DEFAULT 0,
      avg_monetary REAL NOT NULL DEFAULT 0,
      avg_order_value REAL NOT NULL DEFAULT 0,
      avg_discount_rate REAL NOT NULL DEFAULT 0,
      silhouette_score REAL NOT NULL DEFAULT 0,
      customer_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      location TEXT NOT NULL,
      segment_id INTEGER REFERENCES customer_segments(id) ON DELETE SET NULL,
      preferred_category TEXT NOT NULL DEFAULT 'Electronics',
      recency_days REAL NOT NULL DEFAULT 30,
      purchase_frequency REAL NOT NULL DEFAULT 1,
      total_spending REAL NOT NULL DEFAULT 0,
      avg_order_value REAL NOT NULL DEFAULT 0,
      discount_usage_rate REAL NOT NULL DEFAULT 0,
      total_purchases INTEGER NOT NULL DEFAULT 0,
      last_purchase_date TEXT,
      is_synthetic INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
      selling_price REAL NOT NULL CHECK (selling_price > 0),
      cost_price REAL NOT NULL CHECK (cost_price >= 0),
      profit_margin_pct REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Discontinued', 'Draft')),
      is_synthetic INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL UNIQUE REFERENCES products(id) ON DELETE CASCADE,
      available_stock INTEGER NOT NULL DEFAULT 0 CHECK (available_stock >= 0),
      reorder_point INTEGER NOT NULL DEFAULT 25 CHECK (reorder_point >= 0),
      excess_threshold INTEGER NOT NULL DEFAULT 160 CHECK (excess_threshold >= 0),
      warehouse_location TEXT NOT NULL DEFAULT 'Central Fulfillment Hub',
      last_restocked_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS promotions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_id TEXT UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      discount_pct REAL NOT NULL CHECK (discount_pct >= 0 AND discount_pct <= 90),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      uplift_pct REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Completed',
      is_synthetic INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_id TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      transaction_date TEXT NOT NULL,
      total_amount REAL NOT NULL CHECK (total_amount >= 0),
      discount_applied_pct REAL NOT NULL DEFAULT 0 CHECK (discount_applied_pct >= 0 AND discount_applied_pct <= 90),
      promotion_id INTEGER REFERENCES promotions(id) ON DELETE SET NULL,
      channel TEXT NOT NULL DEFAULT 'Web',
      is_synthetic INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transaction_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_price REAL NOT NULL CHECK (unit_price >= 0),
      unit_cost REAL NOT NULL CHECK (unit_cost >= 0),
      line_total REAL NOT NULL CHECK (line_total >= 0)
    );

    CREATE TABLE IF NOT EXISTS demand_forecasts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      horizon_days INTEGER NOT NULL CHECK (horizon_days IN (7, 30)),
      model_type TEXT NOT NULL DEFAULT 'RandomForestRegressor',
      mae REAL NOT NULL DEFAULT 0,
      rmse REAL NOT NULL DEFAULT 0,
      r2 REAL NOT NULL DEFAULT 0,
      forecast_total_units REAL NOT NULL DEFAULT 0,
      daily_predictions_json TEXT NOT NULL,
      historical_vs_predicted_json TEXT NOT NULL,
      insufficient_data INTEGER NOT NULL DEFAULT 0,
      warning_message TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS campaign_recommendations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      target_segment TEXT NOT NULL,
      recommended_discount_pct REAL NOT NULL,
      promotion_score REAL NOT NULL,
      customer_preference_score REAL NOT NULL,
      demand_opportunity_score REAL NOT NULL,
      inventory_suitability_score REAL NOT NULL,
      profitability_score REAL NOT NULL,
      available_inventory INTEGER NOT NULL,
      predicted_demand_30d REAL NOT NULL,
      expected_revenue REAL NOT NULL,
      expected_profit REAL NOT NULL,
      discount_simulations_json TEXT NOT NULL,
      risk_indicators_json TEXT NOT NULL,
      reasons_json TEXT NOT NULL,
      constraint_status TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected', 'No Suitable Promotion')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      target_segment TEXT NOT NULL,
      discount_pct REAL NOT NULL CHECK (discount_pct >= 0 AND discount_pct <= 80),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      expected_revenue REAL NOT NULL DEFAULT 0,
      expected_profit REAL NOT NULL DEFAULT 0,
      actual_revenue REAL DEFAULT NULL,
      actual_profit REAL DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Pending Approval', 'Approved', 'Active', 'Completed', 'Rejected')),
      recommendation_id INTEGER REFERENCES campaign_recommendations(id) ON DELETE SET NULL,
      created_by TEXT DEFAULT 'System Planner',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS product_affinity_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      antecedent_product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      consequent_product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      support REAL NOT NULL,
      confidence REAL NOT NULL,
      lift REAL NOT NULL,
      co_occurrence_count INTEGER NOT NULL,
      target_segment TEXT NOT NULL,
      explanation TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_customers_segment ON customers(segment_id);
    CREATE INDEX IF NOT EXISTS idx_customers_category ON customers(preferred_category);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_customer ON transactions(customer_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_date);
    CREATE INDEX IF NOT EXISTS idx_tx_items_tx ON transaction_items(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_tx_items_product ON transaction_items(product_id);
    CREATE INDEX IF NOT EXISTS idx_forecasts_product ON demand_forecasts(product_id, horizon_days);
    CREATE INDEX IF NOT EXISTS idx_recs_product ON campaign_recommendations(product_id);
    CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);
  `);

  const defaultSettings: Record<string, string> = {
    lowStockDefaultThreshold: '25',
    excessStockMultiplier: '2.5',
    minProfitMarginPct: '18',
    weightCustomerPreference: '0.30',
    weightDemandOpportunity: '0.25',
    weightInventorySuitability: '0.25',
    weightProfitability: '0.20',
  };

  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)`
  );
  for (const [k, v] of Object.entries(defaultSettings)) {
    insertSetting.run(k, v);
  }
}

export interface EngineSettings {
  lowStockDefaultThreshold: number;
  excessStockMultiplier: number;
  minProfitMarginPct: number;
  weightCustomerPreference: number;
  weightDemandOpportunity: number;
  weightInventorySuitability: number;
  weightProfitability: number;
}

export function getEngineSettings(db: DatabaseSync): EngineSettings {
  const rows = db.prepare(`SELECT key, value FROM app_settings`).all() as Array<{
    key: string;
    value: string;
  }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    lowStockDefaultThreshold: Number(map.get('lowStockDefaultThreshold') ?? 25),
    excessStockMultiplier: Number(map.get('excessStockMultiplier') ?? 2.5),
    minProfitMarginPct: Number(map.get('minProfitMarginPct') ?? 18),
    weightCustomerPreference: Number(map.get('weightCustomerPreference') ?? 0.3),
    weightDemandOpportunity: Number(map.get('weightDemandOpportunity') ?? 0.25),
    weightInventorySuitability: Number(map.get('weightInventorySuitability') ?? 0.25),
    weightProfitability: Number(map.get('weightProfitability') ?? 0.2),
  };
}
