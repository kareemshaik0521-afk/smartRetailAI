import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Sparkles } from 'lucide-react';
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

interface ProductDetailData {
  product: {
    id: number;
    sku: string;
    name: string;
    category: string;
    selling_price: number;
    cost_price: number;
    profit_margin_pct: number;
    status: string;
    available_stock: number;
    reorder_point: number;
    excess_threshold: number;
    warehouse_location: string;
    stock_status: string;
  };
  salesHistory: Array<{ date: string; units: number; revenue: number }>;
  forecast: {
    modelType: string;
    mae: number;
    rmse: number;
    r2: number;
    forecastTotalUnits: number;
    dailyPredictions: Array<{ date: string; predicted: number }>;
    insufficientData: boolean;
    warningMessage: string;
  };
  recommendation: {
    id: number;
    target_segment: string;
    recommended_discount_pct: number;
    promotion_score: number;
    expected_revenue: number;
    expected_profit: number;
    constraint_status: string;
    status: string;
    reasons: string[];
  } | null;
}

export function ProductDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState<ProductDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<ProductDetailData>(`/products/${id}`)
      .then((res) => setData(res.data))
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="p-6 text-sm text-slate-500">Loading product analytics...</div>;

  if (error || !data) {
    return (
      <div className="space-y-4">
        <Link to="/products" className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Products
        </Link>
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          {error ?? 'Product not found'}
        </div>
      </div>
    );
  }

  const { product, salesHistory, forecast, recommendation } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            to="/products"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Products
          </Link>
          <h1 className="text-xl font-bold text-slate-900">{product.name}</h1>
          <p className="text-sm text-slate-500">
            {product.sku} · {product.category} · {product.warehouse_location}
          </p>
        </div>
        <StatusText status={product.stock_status} />
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Selling Price</div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            ${product.selling_price.toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Unit Cost / Margin</div>
          <div className="mt-1 text-lg font-bold text-emerald-700 tabular-nums">
            ${product.cost_price.toFixed(2)} · {product.profit_margin_pct.toFixed(1)}%
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Available Stock</div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {product.available_stock} units
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">30d Predicted Demand</div>
          <div className="mt-1 text-lg font-bold text-indigo-700 tabular-nums">
            {forecast.forecastTotalUnits} units
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Forecast Error (MAE)</div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {forecast.mae} · R² {forecast.r2}
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Historical Sales Volume</h2>
          <p className="mb-4 text-xs text-slate-500">Daily units sold from recorded transactions</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={salesHistory.slice(-30)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Bar dataKey="units" name="Units Sold" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            30-Day Demand Forecast ({forecast.modelType})
          </h2>
          <p className="mb-4 text-xs text-slate-500">
            {forecast.insufficientData
              ? forecast.warningMessage
              : `Autoregressive daily predictions · MAE ${forecast.mae}, RMSE ${forecast.rmse}`}
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={forecast.dailyPredictions}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="predicted" name="Predicted Daily Demand" stroke="#4f46e5" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Promotion Recommendation Summary */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">AI Promotion Alignment</h2>
          </div>
          <Link to="/recommendations" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
            Open Optimization Engine
          </Link>
        </div>

        {!recommendation ? (
          <p className="text-xs text-slate-500">No promotion analysis generated yet for this SKU.</p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  {recommendation.recommended_discount_pct > 0
                    ? `Recommended: ${recommendation.recommended_discount_pct}% Discount for ${recommendation.target_segment}`
                    : recommendation.constraint_status}
                </div>
                <div className="text-xs text-slate-500 tabular-nums">
                  Promotion Score: {recommendation.promotion_score}/100 · Expected Profit: $
                  {recommendation.expected_profit.toLocaleString()}
                </div>
              </div>
              <StatusText status={recommendation.status} />
            </div>
            <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-5">
              {recommendation.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
