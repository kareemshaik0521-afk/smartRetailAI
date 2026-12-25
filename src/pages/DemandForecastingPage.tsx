import { useEffect, useState } from 'react';
import { RefreshCw, AlertTriangle, GitBranch } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { api, getErrorMessage } from '../services/api';

interface ProductOption {
  id: number;
  sku: string;
  name: string;
  category: string;
}

interface ForecastResponse {
  productId: number;
  productName: string;
  sku: string;
  category: string;
  horizonDays: 7 | 30;
  modelType: string;
  mae: number;
  rmse: number;
  r2: number;
  forecastTotalUnits: number;
  availableStock: number;
  shortageRisk: boolean;
  shortageUnits: number;
  excessRisk: boolean;
  insufficientData: boolean;
  warningMessage: string;
  dailyPredictions: Array<{ date: string; predicted: number }>;
  historicalVsPredicted: Array<{ date: string; actual?: number; predicted: number }>;
  featureImportanceNote: string;
}

interface AffinityRuleRow {
  id: number;
  antecedent_name: string;
  antecedent_category: string;
  consequent_name: string;
  consequent_category: string;
  support: number;
  confidence: number;
  lift: number;
  co_occurrence_count: number;
  target_segment: string;
  explanation: string;
}

export function DemandForecastingPage() {
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [selectedId, setSelectedId] = useState<number>(1);
  const [horizon, setHorizon] = useState<7 | 30>(30);
  const [forecast, setForecast] = useState<ForecastResponse | null>(null);
  const [affinityRules, setAffinityRules] = useState<AffinityRuleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [retraining, setRetraining] = useState(false);
  const [mining, setMining] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<{ products: ProductOption[] }>('/products'),
      api.get<{ rules: AffinityRuleRow[] }>('/ml/affinity'),
    ])
      .then(([prodRes, affRes]) => {
        setProducts(prodRes.data.products);
        setAffinityRules(affRes.data.rules);
        if (prodRes.data.products.length > 0) {
          setSelectedId(prodRes.data.products[0].id);
        }
      })
      .catch((err) => setFeedback(getErrorMessage(err)));
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    setLoading(true);
    api
      .get<ForecastResponse>(
        `/ml/forecast-demand?productId=${selectedId}&horizonDays=${horizon}`
      )
      .then((res) => {
        if (active) setForecast(res.data);
      })
      .catch((err) => {
        if (active) setFeedback(getErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId, horizon]);

  const handleRetrain = async () => {
    setRetraining(true);
    setFeedback(null);
    try {
      const res = await api.post<ForecastResponse>('/ml/forecast-demand', {
        productId: selectedId,
        horizonDays: horizon,
      });
      setForecast(res.data);
    } catch (err) {
      setFeedback(getErrorMessage(err));
    } finally {
      setRetraining(false);
    }
  };

  const handleMineAffinity = async () => {
    setMining(true);
    setFeedback(null);
    try {
      await api.post('/ml/product-affinity', {});
      const res = await api.get<{ rules: AffinityRuleRow[] }>('/ml/affinity');
      setAffinityRules(res.data.rules);
    } catch (err) {
      setFeedback(getErrorMessage(err));
    } finally {
      setMining(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            AI Demand Forecasting &amp; Product Affinity
          </h1>
          <p className="text-sm text-slate-500">
            Random Forest Regression evaluated on a chronological 80/20 split plus Apriori basket association rules.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRetrain}
          disabled={retraining}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${retraining ? 'animate-spin' : ''}`} />
          {retraining ? 'Training Model...' : 'Retrain Forecast Model'}
        </button>
      </div>

      {feedback && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {feedback}
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Select Product</label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 min-w-[240px]"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Forecast Horizon</label>
            <div className="flex rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setHorizon(7)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  horizon === 7 ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Next 7 Days
              </button>
              <button
                type="button"
                onClick={() => setHorizon(30)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  horizon === 30 ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Next 30 Days
              </button>
            </div>
          </div>
        </div>

        {forecast && (
          <div className="text-xs text-slate-500 max-w-md">{forecast.featureImportanceNote}</div>
        )}
      </div>

      {loading || !forecast ? (
        <div className="h-64 rounded-xl border border-slate-200 bg-white p-6 animate-pulse" />
      ) : (
        <>
          {/* Warnings */}
          {(forecast.insufficientData || forecast.warningMessage || forecast.shortageRisk) && (
            <div className="space-y-2">
              {forecast.warningMessage && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <div>
                    <span className="font-semibold">Model Notice: </span>
                    {forecast.warningMessage}
                  </div>
                </div>
              )}
              {forecast.shortageRisk && (
                <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                  <div>
                    <span className="font-semibold">Inventory Shortage Warning: </span>
                    Predicted {forecast.horizonDays}-day demand ({forecast.forecastTotalUnits} units) exceeds available inventory ({forecast.availableStock} units) by ~{forecast.shortageUnits} units. Avoid running promotional discounts until stock is replenished.
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Evaluation KPIs */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Forecasted Units ({horizon}d)</div>
              <div className="mt-1 text-xl font-bold text-indigo-700 tabular-nums">
                {forecast.forecastTotalUnits}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Available Stock</div>
              <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {forecast.availableStock}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Model Used</div>
              <div className="mt-1 text-sm font-semibold text-slate-900 truncate">
                {forecast.modelType}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Test MAE</div>
              <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {forecast.mae}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Test RMSE</div>
              <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {forecast.rmse}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Test R²</div>
              <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {forecast.r2}
              </div>
            </div>
          </div>

          {/* Graphs */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">
                Chronological Validation: Actual vs. Predicted
              </h2>
              <p className="mb-4 text-xs text-slate-500">
                Held-out 20% future test window (no data leakage)
              </p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={forecast.historicalVsPredicted}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line type="monotone" dataKey="actual" name="Actual Daily Units" stroke="#0f172a" strokeWidth={2} />
                    <Line type="monotone" dataKey="predicted" name="Model Predicted" stroke="#4f46e5" strokeWidth={2} strokeDasharray="4 4" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">
                Future Predicted Demand (Next {horizon} Days)
              </h2>
              <p className="mb-4 text-xs text-slate-500">
                Daily forecasted units for {forecast.productName}
              </p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={forecast.dailyPredictions}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => String(v).slice(5)} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip />
                    <Area type="monotone" dataKey="predicted" name="Predicted Units" stroke="#16a34a" fill="#dcfce7" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Apriori Product Association Rules */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <GitBranch className="h-4 w-4 text-indigo-600" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Apriori Personalized Product Affinity Rules
              </h2>
              <p className="text-xs text-slate-500">
                Mined directly from multi-item transaction baskets using Support, Confidence, and Lift.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleMineAffinity}
            disabled={mining}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${mining ? 'animate-spin' : ''}`} />
            {mining ? 'Mining Baskets...' : 'Refresh Apriori Rules'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">If Customer Buys</th>
                <th className="px-4 py-3 font-semibold">Recommend Product</th>
                <th className="px-4 py-3 font-semibold">Target Segment</th>
                <th className="px-4 py-3 font-semibold text-right">Support</th>
                <th className="px-4 py-3 font-semibold text-right">Confidence</th>
                <th className="px-4 py-3 font-semibold text-right">Lift</th>
                <th className="px-4 py-3 font-semibold">Explanation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {affinityRules.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    No association rules met minimum support and lift thresholds.
                  </td>
                </tr>
              ) : (
                affinityRules.map((rule) => (
                  <tr key={rule.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {rule.antecedent_name}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-indigo-700">
                      {rule.consequent_name}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{rule.target_segment}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {(rule.support * 100).toFixed(2)}%
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {(rule.confidence * 100).toFixed(1)}%
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">
                      {rule.lift.toFixed(2)}x
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-md">{rule.explanation}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
