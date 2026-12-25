import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Package,
  Users,
  Warehouse,
  AlertTriangle,
  Megaphone,
  Sparkles,
  ArrowRight,
  Info,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { api, getErrorMessage } from '../services/api';
import { StatusText } from '../components/StatusText';

interface DashboardSummary {
  dataSource?: {
    mode: 'Real Dataset' | 'Synthetic Demo' | 'Mixed';
    realCustomers: number;
    syntheticCustomers: number;
    realTransactions: number;
    syntheticTransactions: number;
    realProducts: number;
    syntheticProducts: number;
  };
  kpis: {
    totalProducts: number;
    totalCustomers: number;
    totalInventoryUnits: number;
    lowStockProducts: number;
    outOfStockProducts: number;
    excessStockProducts: number;
    activeCampaigns: number;
    recommendedPromotions: number;
  };
  segments: Array<{
    name: string;
    customer_count: number;
    avg_monetary: number;
    avg_order_value: number;
    silhouette_score: number;
  }>;
  topSellingProducts: Array<{
    id: number;
    sku: string;
    name: string;
    category: string;
    units_sold: number;
    revenue: number;
    available_stock: number;
  }>;
  excessProducts: Array<{
    id: number;
    name: string;
    category: string;
    available_stock: number;
    predicted_demand_30d: number;
    status: string;
  }>;
  shortageProducts: Array<{
    id: number;
    name: string;
    category: string;
    available_stock: number;
    predicted_demand_30d: number;
    status: string;
  }>;
  recentCampaigns: Array<{
    id: number;
    name: string;
    product_name: string;
    target_segment: string;
    discount_pct: number;
    expected_revenue: number;
    status: string;
  }>;
  latestRecommendations: Array<{
    id: number;
    product_id: number;
    product_name: string;
    category: string;
    target_segment: string;
    recommended_discount_pct: number;
    promotion_score: number;
    expected_profit: number;
    status: string;
  }>;
  alerts: Array<{
    id: string;
    severity: string;
    title: string;
    message: string;
  }>;
}

interface SalesData {
  salesTrends: Array<{
    date: string;
    revenue: number;
    promo_revenue: number;
    organic_revenue: number;
  }>;
  categoryPerformance: Array<{
    category: string;
    revenue: number;
    gross_profit: number;
    units_sold: number;
  }>;
  promotionPerformance: Array<{
    name: string;
    discount_pct: number;
    uplift_pct: number;
    revenue: number;
  }>;
  demandComparison: {
    productName: string;
    mae: number;
    rmse: number;
    r2: number;
    series: Array<{ date: string; actual: number; predicted: number }>;
  } | null;
}

interface InventoryData {
  categoryInventory: Array<{
    category: string;
    total_units: number;
    inventory_cost_value: number;
  }>;
}

const SEGMENT_COLORS = ['#4f46e5', '#0ea5e9', '#16a34a', '#d97706'];

export function OverviewPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [sales, setSales] = useState<SalesData | null>(null);
  const [inventory, setInventory] = useState<InventoryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        setLoading(true);
        const [sumRes, salesRes, invRes] = await Promise.all([
          api.get<DashboardSummary>('/dashboard/summary'),
          api.get<SalesData>('/dashboard/sales'),
          api.get<InventoryData>('/dashboard/inventory'),
        ]);
        if (!active) return;
        setSummary(sumRes.data);
        setSales(salesRes.data);
        setInventory(invRes.data);
      } catch (err) {
        if (active) setError(getErrorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-xl border border-slate-200 bg-white p-4 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-80 rounded-xl border border-slate-200 bg-white p-5 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  if (
    error ||
    !summary?.kpis ||
    !Array.isArray(summary.segments) ||
    !Array.isArray(sales?.salesTrends) ||
    !Array.isArray(inventory?.categoryInventory)
  ) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error ?? 'Failed to load dashboard overview.'}
      </div>
    );
  }

  const kpiCards = [
    {
      label: 'Total Products',
      value: summary.kpis.totalProducts,
      note: 'Active retail catalog SKUs',
      icon: Package,
      accent: 'text-indigo-600 bg-indigo-50',
    },
    {
      label: 'Total Customers',
      value: summary.kpis.totalCustomers,
      note: 'Clustered via K-Means',
      icon: Users,
      accent: 'text-sky-600 bg-sky-50',
    },
    {
      label: 'Inventory Units',
      value: summary.kpis.totalInventoryUnits.toLocaleString(),
      note: `${summary.kpis.excessStockProducts} excess stock items`,
      icon: Warehouse,
      accent: 'text-emerald-600 bg-emerald-50',
    },
    {
      label: 'Low Stock Risks',
      value: summary.kpis.lowStockProducts,
      note: `${summary.kpis.outOfStockProducts} currently out of stock`,
      icon: AlertTriangle,
      accent: 'text-amber-600 bg-amber-50',
    },
    {
      label: 'Active Campaigns',
      value: summary.kpis.activeCampaigns,
      note: 'Approved & running offers',
      icon: Megaphone,
      accent: 'text-indigo-600 bg-indigo-50',
    },
    {
      label: 'AI Recommendations',
      value: summary.kpis.recommendedPromotions,
      note: 'Ready for planner review',
      icon: Sparkles,
      accent: 'text-emerald-600 bg-emerald-50',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Synthetic Data Disclosure */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Retail Decision-Support Overview
          </h1>
          <p className="text-sm text-slate-500">
            Live alignment across customer segments, demand forecasts, warehouse stock, and margin-safe promotions.
          </p>
        </div>
        <Link
          to="/data"
          className="flex items-center gap-2 text-xs text-slate-600 hover:text-indigo-700 transition-colors"
        >
          <Info className="h-4 w-4 text-indigo-600 shrink-0" />
          <span className="tabular-nums">
            {summary.dataSource?.mode === 'Real Dataset'
              ? `Active Database: Real Dataset · ${summary.dataSource.realTransactions.toLocaleString()} orders · ${summary.dataSource.realCustomers.toLocaleString()} customers`
              : summary.dataSource?.mode === 'Mixed'
                ? `Active Database: Mixed (${summary.dataSource.realTransactions.toLocaleString()} real + ${summary.dataSource.syntheticTransactions.toLocaleString()} demo orders)`
                : 'Active Database: Synthetic Demo · Import Kaggle CSVs in Data Management'}
          </span>
        </Link>
      </div>

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{card.label}</span>
                <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {card.value}
              </div>
              <div className="mt-1 text-xs text-slate-500 truncate">{card.note}</div>
            </div>
          );
        })}
      </div>

      {/* 6 Analytical Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. Sales Trends */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Sales Trends (Last 45 Days)</h2>
              <p className="text-xs text-slate-500">Total revenue vs. promotional revenue</p>
            </div>
            <Link to="/analytics" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              Full Analytics
            </Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sales.salesTrends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(val) => `$${Number(val ?? 0).toLocaleString()}`} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="revenue" name="Total Revenue" stroke="#4f46e5" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="promo_revenue" name="Promo Revenue" stroke="#16a34a" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 2. Inventory Distribution */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Inventory Distribution by Category</h2>
              <p className="text-xs text-slate-500">Available units across warehouse hubs</p>
            </div>
            <Link to="/inventory" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              Monitor Stock
            </Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={inventory.categoryInventory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Bar dataKey="total_units" name="Available Units" fill="#4f46e5" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 3. Customer Segments Donut */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Customer Segments (K-Means)</h2>
              <p className="text-xs text-slate-500">
                Silhouette Score: {summary.segments[0]?.silhouette_score?.toFixed(3) ?? 'N/A'}
              </p>
            </div>
            <Link to="/customers" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              View Segments
            </Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={summary.segments}
                  dataKey="customer_count"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={88}
                  paddingAngle={3}
                >
                  {summary.segments.map((_, idx) => (
                    <Cell key={idx} fill={SEGMENT_COLORS[idx % SEGMENT_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(val) => `${Number(val ?? 0)} customers`} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 4. Product Category Performance */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Product Category Performance</h2>
              <p className="text-xs text-slate-500">Actual revenue vs. realized gross profit</p>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sales.categoryPerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(val) => `$${Number(val ?? 0).toLocaleString()}`} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenue" name="Revenue" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                <Bar dataKey="gross_profit" name="Gross Profit" fill="#16a34a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 5. Promotion Performance */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Historical Promotion Uplift</h2>
              <p className="text-xs text-slate-500">Demand uplift % and attributed revenue</p>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sales.promotionPerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={(v) => String(v).split(' ').slice(0, 2).join(' ')} />
                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line yAxisId="left" type="monotone" dataKey="uplift_pct" name="Uplift %" stroke="#d97706" strokeWidth={2} />
                <Line yAxisId="right" type="monotone" dataKey="revenue" name="Promo Revenue ($)" stroke="#4f46e5" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 6. Demand Forecast: Actual vs Predicted */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Demand Forecast Validation {sales.demandComparison ? `· ${sales.demandComparison.productName}` : ''}
              </h2>
              <p className="text-xs text-slate-500 tabular-nums">
                {sales.demandComparison
                  ? `Held-out test window · MAE ${sales.demandComparison.mae} · RMSE ${sales.demandComparison.rmse} · R² ${sales.demandComparison.r2}`
                  : 'Random Forest chronological holdout evaluation'}
              </p>
            </div>
            <Link to="/forecasting" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              Forecast Lab
            </Link>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sales.demandComparison?.series ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="actual" name="Actual Units" stroke="#0f172a" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="predicted" name="RF Predicted" stroke="#4f46e5" strokeWidth={2} strokeDasharray="4 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Operational Decision Sections (3 columns) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Top-Selling Products */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Top-Selling Products</h2>
            <Link to="/products" className="text-xs font-medium text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1">
              Catalog <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {summary.topSellingProducts.map((p) => (
              <Link
                key={p.id}
                to={`/products/${p.id}`}
                className="flex items-center justify-between py-2.5 hover:bg-slate-50 -mx-2 px-2 rounded-lg"
              >
                <div className="min-w-0 pr-3">
                  <div className="text-xs font-medium text-slate-900 truncate">{p.name}</div>
                  <div className="text-[11px] text-slate-500">{p.category} · Stock {p.available_stock}</div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-xs font-semibold text-slate-900">{p.units_sold} units</div>
                  <div className="text-[11px] text-slate-500">${p.revenue.toLocaleString()}</div>
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* Excess Inventory Opportunities */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Excess Inventory Candidates</h2>
            <Link to="/recommendations" className="text-xs font-medium text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1">
              Optimize <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {summary.excessProducts.map((p) => (
              <Link
                key={p.id}
                to={`/products/${p.id}`}
                className="flex items-center justify-between py-2.5 hover:bg-slate-50 -mx-2 px-2 rounded-lg"
              >
                <div className="min-w-0 pr-3">
                  <div className="text-xs font-medium text-slate-900 truncate">{p.name}</div>
                  <div className="text-[11px] text-slate-500">{p.category}</div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-xs font-semibold text-indigo-700">{p.available_stock} stock</div>
                  <div className="text-[11px] text-slate-500">Fcst {Math.round(p.predicted_demand_30d)}</div>
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* Stock Shortage Risks */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Stock Shortage Risks</h2>
            <Link to="/inventory" className="text-xs font-medium text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1">
              Replenish <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {summary.shortageProducts.map((p) => (
              <Link
                key={p.id}
                to={`/products/${p.id}`}
                className="flex items-center justify-between py-2.5 hover:bg-slate-50 -mx-2 px-2 rounded-lg"
              >
                <div className="min-w-0 pr-3">
                  <div className="text-xs font-medium text-slate-900 truncate">{p.name}</div>
                  <StatusText status={p.status} />
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-xs font-semibold text-red-700">{p.available_stock} left</div>
                  <div className="text-[11px] text-slate-500">Fcst {Math.round(p.predicted_demand_30d)}</div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Latest AI Recommendations, Recent Campaigns, Important Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Latest AI Recommendations</h2>
            <Link to="/recommendations" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              Review All
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {summary.latestRecommendations.length === 0 ? (
              <div className="py-4 text-xs text-slate-500">
                No pending recommendations right now. Generate new recommendations after importing data.
              </div>
            ) : (
              summary.latestRecommendations.map((r) => (
                <div key={r.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0 pr-3">
                    <div className="text-xs font-medium text-slate-900 truncate">
                      {r.recommended_discount_pct}% off {r.product_name}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {r.target_segment} · Score {r.promotion_score}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-xs font-semibold text-emerald-700">
                      +${r.expected_profit.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-500">Est. profit</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Recent Campaigns</h2>
            <Link to="/campaigns" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              Manage
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {summary.recentCampaigns.length === 0 ? (
              <div className="py-4 text-xs text-slate-500">
                No campaigns created yet for this dataset. Approve a recommendation to launch one.
              </div>
            ) : (
              summary.recentCampaigns.map((c) => (
                <div key={c.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0 pr-3">
                    <div className="text-xs font-medium text-slate-900 truncate">{c.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {c.target_segment} · {c.discount_pct}% off
                    </div>
                  </div>
                  <StatusText status={c.status} />
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Important System Alerts</h2>
            <Link to="/inventory" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              Alerts Center
            </Link>
          </div>
          <div className="space-y-3">
            {summary.alerts.length === 0 ? (
              <div className="py-4 text-xs text-slate-500">
                No critical stock shortage or excess alerts detected.
              </div>
            ) : (
              summary.alerts.slice(0, 5).map((a) => (
                <div key={a.id} className="border-b border-slate-100 pb-2.5 last:border-b-0 last:pb-0">
                  <StatusText status={a.title} />
                  <p className="mt-1 text-xs text-slate-600">{a.message}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
