# SmartRetail AI – Personalized Promotion & Inventory Alignment Planner

An enterprise-grade retail decision-support platform that aligns **customer segmentation**, **demand forecasting**, **market-basket affinity**, **warehouse inventory thresholds**, and **margin-constrained promotion optimization** into one interactive workflow.

---

## Core Capabilities

1. **Overview Analytics Dashboard**: Live KPIs, 45-day sales trends, category revenue & gross profit, inventory distribution, K-Means segment breakdown, promotion uplift, and chronological Random Forest validation charts.
2. **Customer Segmentation (K-Means Clustering)**: Standardizes 6 behavioral features (Recency, Frequency, Monetary Value, Average Order Value, Category Affinity Share, and Discount Usage Rate) using z-score scaling, computes the **Silhouette Score**, and dynamically labels discovered clusters (*Premium Customers*, *Frequent Buyers*, *Budget Shoppers*, *Inactive Customers*).
3. **Demand Forecasting (Random Forest Regression)**: Trains an ensemble regression forest on lag-1, lag-7, rolling-7/14 averages, selling price, day of week, month, season, and promo indicators using a strict chronological 80/20 train/test split (no data leakage), reporting **MAE**, **RMSE**, and **R²** for 7-day and 30-day horizons—with an explicitly labelled baseline fallback if history is sparse.
4. **Personalized Product Affinity (Apriori Mining)**: Discovers frequent 2-itemsets and ranks association rules by Support, Confidence, and Lift directly from multi-item order baskets.
5. **AI Promotion Optimization Engine**:
   - Computes weighted scores: `0.30 × Customer Preference + 0.25 × Demand Opportunity + 0.25 × Inventory Suitability + 0.20 × Profitability`
   - Simulates `5%`, `10%`, `15%`, `20%`, and `25%` discount levels for unit profit, post-discount margin, promotional demand elasticity, expected revenue, and required stock.
   - Strictly enforces minimum profit margin and available inventory constraints, surfacing `"No suitable promotion recommended under current business constraints."` when an item is out of stock, low on stock, or already selling strongly without a discount.
6. **Campaign Management & CSV Data Ingestion**: Full campaign lifecycle (`Draft → Pending Approval → Approved → Active → Completed / Rejected`), plus CSV upload validation (column checks, null detection, duplicate detection, preview table) and downloadable sample templates.

---

## Architecture & Runtime

- **Frontend**: React 19, Vite, Tailwind CSS v4, React Router, Recharts, Axios, Lucide Icons
- **Backend**: Node.js + Express (`server.ts`, `server/routes.ts`) with Zod request validation and `scrypt` + HMAC Bearer authentication (`server/auth.ts`)
- **Database**: Embedded relational SQLite via Node built-in `node:sqlite` (`data/smartretail.db`) with normalized foreign-key tables (`users`, `categories`, `customer_segments`, `customers`, `products`, `inventory`, `promotions`, `transactions`, `transaction_items`, `demand_forecasts`, `campaign_recommendations`, `campaigns`, `product_affinity_rules`, `app_settings`)
- **Machine Learning**: Modular TypeScript ML modules (`server/ml/kmeans.ts`, `server/ml/randomForest.ts`, `server/ml/apriori.ts`, `server/ml/promotionEngine.ts`)
- **Synthetic Sample Data**: `server/seed.ts` generates 220 customers, 56 products, 1,250+ transactions, inventory records, and historical promotions on first startup (also exported to `/datasets/*.csv`).

---

## Local Setup & Commands

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables** (optional for local dev; `.env.example` documents `SESSION_SECRET`, `GEMINI_API_KEY`, `APP_URL`):
   ```bash
   cp .env.example .env
   ```

3. **Run development server** (runs Express API + Vite middleware on port `3000`):
   ```bash
   npm run dev
   ```

4. **Type-check & build for production**:
   ```bash
   npm run lint
   npm run build
   npm start
   ```

---

## First-Run Authentication

Read-only analytics, charts, and catalog browsing are immediately accessible. When creating, editing, approving campaigns, re-running ML models, or importing CSVs, click **Sign In** (or trigger any action) to register your workspace analyst account via `/api/auth/register`.
