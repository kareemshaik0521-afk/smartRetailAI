import { useEffect, useState } from 'react';
import { Download, Info, Sparkles, RefreshCw } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { api, getErrorMessage } from '../services/api';
import { StatusText } from '../components/StatusText';

interface AnalyticsOverview {
  actualSummary: {
    total_actual_revenue: number;
    total_actual_profit: number;
    total_units_sold: number;
    total_orders: number;
  };
  estimatedCampaignTotals: {
    estimated_campaign_revenue: number;
    estimated_campaign_profit: number;
    realized_campaign_revenue: number;
  };
  predictedDemandTotals: {
    total_predicted_30d_units: number;
  };
  dailyFinancials: Array<{
    date: string;
    actual_revenue: number;
    actual_gross_profit: number;
    units_sold: number;
  }>;
}

interface ProductAnalyticsRow {
  id: number;
  sku: string;
  name: string;
  category: string;
  actual_units_sold: number;
  actual_revenue: number;
  actual_gross_profit: number;
  available_stock: number;
  inventory_turnover_ratio: number;
}

interface SegmentAnalyticsRow {
  segment: string;
  customer_count: number;
  avg_monetary: number;
  avg_order_value: number;
  total_segment_revenue: number;
}

interface CampaignAnalyticsRow {
  id: number;
  name: string;
  product_name: string;
  target_segment: string;
  discount_pct: number;
  status: string;
  expected_revenue: number;
  expected_profit: number;
  actual_revenue: number | null;
  actual_profit: number | null;
}

interface ExecutiveBriefing {
  headline: string;
  executiveSummary: string;
  priorityActions: Array<{
    title: string;
    rationale: string;
    impactArea: string;
  }>;
  riskWatch: string;
  generatedAt: string;
  model: string;
}

export function AnalyticsPage() {
  const [category, setCategory] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [products, setProducts] = useState<ProductAnalyticsRow[]>([]);
  const [segments, setSegments] = useState<SegmentAnalyticsRow[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignAnalyticsRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [briefing, setBriefing] = useState<ExecutiveBriefing | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        setLoading(true);
        const params = new URLSearchParams();
        if (category !== 'All') params.set('category', category);
        if (startDate) params.set('startDate', startDate);
        if (endDate) params.set('endDate', endDate);
        const qs = params.toString() ? `?${params.toString()}` : '';

        const [ovRes, prodRes, segRes, cpRes] = await Promise.all([
          api.get<AnalyticsOverview>(`/analytics/overview${qs}`),
          api.get<{ products: ProductAnalyticsRow[] }>(
            `/analytics/products${category !== 'All' ? `?category=${encodeURIComponent(category)}` : ''}`
          ),
          api.get<{ segmentPerformance: SegmentAnalyticsRow[] }>('/analytics/customers'),
          api.get<{ campaigns: CampaignAnalyticsRow[] }>('/analytics/campaigns'),
        ]);
        if (!active) return;
        setOverview(ovRes.data);
        setProducts(prodRes.data.products);
        setSegments(segRes.data.segmentPerformance);
        setCampaigns(cpRes.data.campaigns);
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
  }, [category, startDate, endDate]);

  const downloadReport = (dataset: 'products' | 'customers' | 'campaigns') => {
    const apiBase = import.meta.env.VITE_API_BASE_URL || '/api';
    window.location.href = `${apiBase}/data/export/${dataset}`;
  };

  const handleGenerateBriefing = async () => {
    setBriefingLoading(true);
    setBriefingError(null);
    try {
      const res = await api.post<{ briefing: ExecutiveBriefing }>('/ai/executive-briefing', {});
      setBriefing(res.data.briefing);
    } catch (err) {
      setBriefingError(getErrorMessage(err));
    } finally {
      setBriefingLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Analytics &amp; Business Reports</h1>
          <p className="text-sm text-slate-500">
            Financial performance, inventory turnover, segment revenue, and campaign outcome tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadReport('products')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Products CSV
          </button>
          <button
            type="button"
            onClick={() => downloadReport('customers')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Customers CSV
          </button>
          <button
            type="button"
            onClick={() => downloadReport('campaigns')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Campaigns CSV
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Category</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            <option value="All">All Categories</option>
            <option>Electronics</option>
            <option>Footwear</option>
            <option>Apparel</option>
            <option>Accessories</option>
            <option>Home &amp; Living</option>
            <option>Fitness &amp; Sports</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Start Date</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">End Date</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
        </div>
        {(startDate || endDate || category !== 'All') && (
          <button
            type="button"
            onClick={() => {
              setCategory('All');
              setStartDate('');
              setEndDate('');
            }}
            className="mt-4 text-xs font-medium text-indigo-600 hover:text-indigo-800"
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* Explicit Metric Epistemic Clarity Banner */}
      <div className="flex items-start gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-900">
        <Info className="h-4 w-4 shrink-0 text-indigo-600 mt-0.5" />
        <div>
          <strong>Metric Definitions:</strong> <em>Actual Historical Results</em> come from recorded transaction ledger entries; <em>Predicted Metrics</em> come from Random Forest demand models; <em>Estimated Campaign Outcomes</em> reflect simulated promotional projections prior to campaign completion.
        </div>
      </div>

      {/* Executive Retail Briefing */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Executive Merchandising &amp; Inventory Briefing
              </h2>
              <p className="text-xs text-slate-500">
                Synthesizes live revenue, stock risks, customer segments, and top recommendations via Gemini.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleGenerateBriefing}
            disabled={briefingLoading}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${briefingLoading ? 'animate-spin' : ''}`} />
            {briefingLoading
              ? 'Generating Briefing...'
              : briefing
                ? 'Regenerate Briefing'
                : 'Generate Executive Briefing'}
          </button>
        </div>

        {briefingError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {briefingError}
          </div>
        )}

        {briefing && (
          <div className="space-y-4 border-t border-slate-100 pt-4">
            <div>
              <div className="text-xs font-semibold text-indigo-700">{briefing.headline}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                {briefing.executiveSummary}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
              {briefing.priorityActions.map((act, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1"
                >
                  <div className="text-[11px] font-medium text-indigo-700">{act.impactArea}</div>
                  <div className="text-xs font-semibold text-slate-900">{act.title}</div>
                  <p className="text-[11px] leading-relaxed text-slate-600">{act.rationale}</p>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <strong>Risk Watch:</strong> {briefing.riskWatch}
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading || !overview ? (
        <div className="h-64 rounded-xl border border-slate-200 bg-white animate-pulse" />
      ) : (
        <>
          {/* Clearly Distinguished KPI Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Actual Historical Revenue</div>
              <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                ${overview.actualSummary.total_actual_revenue.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                {overview.actualSummary.total_orders} recorded orders
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Actual Gross Profit</div>
              <div className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
                ${overview.actualSummary.total_actual_profit.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                {overview.actualSummary.total_units_sold} units sold
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Predicted 30d Demand</div>
              <div className="mt-1 text-xl font-bold text-indigo-700 tabular-nums">
                {overview.predictedDemandTotals.total_predicted_30d_units.toLocaleString()} units
              </div>
              <div className="mt-1 text-[11px] text-slate-400">ML forecast aggregate</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Est. Campaign Revenue</div>
              <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                ${overview.estimatedCampaignTotals.estimated_campaign_revenue.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">Projected approved/active</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Realized Campaign Revenue</div>
              <div className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
                ${overview.estimatedCampaignTotals.realized_campaign_revenue.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">Completed/live actuals</div>
            </div>
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">
                Actual Revenue &amp; Gross Profit Trend
              </h2>
              <p className="mb-4 text-xs text-slate-500">Daily realized historical ledger totals</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={overview.dailyFinancials.slice(-60)}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip formatter={(val) => `$${Number(val ?? 0).toLocaleString()}`} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line type="monotone" dataKey="actual_revenue" name="Actual Revenue" stroke="#4f46e5" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="actual_gross_profit" name="Actual Gross Profit" stroke="#16a34a" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">
                Customer Segment Revenue Contribution
              </h2>
              <p className="mb-4 text-xs text-slate-500">Actual total spending grouped by K-Means segment</p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={segments}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="segment" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip formatter={(val) => `$${Number(val ?? 0).toLocaleString()}`} />
                    <Bar dataKey="total_segment_revenue" name="Total Revenue ($)" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Product Turnover Table */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Product Performance &amp; Inventory Turnover
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">SKU</th>
                    <th className="px-4 py-3 font-semibold">Product</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold text-right">Actual Units</th>
                    <th className="px-4 py-3 font-semibold text-right">Actual Revenue</th>
                    <th className="px-4 py-3 font-semibold text-right">Actual Profit</th>
                    <th className="px-4 py-3 font-semibold text-right">Current Stock</th>
                    <th className="px-4 py-3 font-semibold text-right">Turnover Ratio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {products.slice(0, 15).map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-slate-500">{p.sku}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{p.name}</td>
                      <td className="px-4 py-2.5 text-slate-600">{p.category}</td>
                      <td className="px-4 py-2.5 text-right">{p.actual_units_sold}</td>
                      <td className="px-4 py-2.5 text-right">${p.actual_revenue.toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-emerald-700">
                        ${p.actual_gross_profit.toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right">{p.available_stock}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">
                        {p.inventory_turnover_ratio}x
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Campaign Performance Comparison */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Campaign Performance: Estimated vs. Realized
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Campaign</th>
                    <th className="px-4 py-3 font-semibold">Target Segment</th>
                    <th className="px-4 py-3 font-semibold text-right">Discount</th>
                    <th className="px-4 py-3 font-semibold text-right">Est. Revenue</th>
                    <th className="px-4 py-3 font-semibold text-right">Realized Revenue</th>
                    <th className="px-4 py-3 font-semibold text-right">Est. Profit</th>
                    <th className="px-4 py-3 font-semibold text-right">Realized Profit</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {campaigns.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-900">{c.name}</td>
                      <td className="px-4 py-2.5 text-slate-600">{c.target_segment}</td>
                      <td className="px-4 py-2.5 text-right">{c.discount_pct}%</td>
                      <td className="px-4 py-2.5 text-right">${c.expected_revenue.toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">
                        {c.actual_revenue !== null ? `$${c.actual_revenue.toLocaleString()}` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">${c.expected_profit.toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-emerald-700">
                        {c.actual_profit !== null ? `$${c.actual_profit.toLocaleString()}` : '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusText status={c.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
