import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Sparkles, Check, X, Sliders, Eye, RefreshCw, Copy } from 'lucide-react';
import { api, getErrorMessage } from '../services/api';
import { StatusText } from '../components/StatusText';

interface DiscountSimulation {
  discountPct: number;
  discountedPrice: number;
  profitPerUnit: number;
  marginPct: number;
  estimatedDemandUnits: number;
  expectedRevenue: number;
  expectedGrossProfit: number;
  requiredInventory: number;
  passesMarginConstraint: boolean;
  passesInventoryConstraint: boolean;
  isFeasible: boolean;
  rejectionReason: string | null;
}

interface RecommendationRow {
  id: number;
  product_id: number;
  sku: string;
  product_name: string;
  category: string;
  selling_price: number;
  cost_price: number;
  profit_margin_pct: number;
  target_segment: string;
  recommended_discount_pct: number;
  promotion_score: number;
  customer_preference_score: number;
  demand_opportunity_score: number;
  inventory_suitability_score: number;
  profitability_score: number;
  available_inventory: number;
  predicted_demand_30d: number;
  expected_revenue: number;
  expected_profit: number;
  discountSimulations: DiscountSimulation[];
  riskIndicators: {
    inventoryRisk: string;
    demandRisk: string;
    profitabilityRisk: string;
    customerRelevance: string;
  };
  reasons: string[];
  constraint_status: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'No Suitable Promotion';
}

export function RecommendationsPage() {
  const [recs, setRecs] = useState<RecommendationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [filter, setFilter] = useState<string>('Pending');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [detailRec, setDetailRec] = useState<RecommendationRow | null>(null);
  const [modifyRec, setModifyRec] = useState<RecommendationRow | null>(null);
  const [newDiscount, setNewDiscount] = useState<string>('10');

  const [campaignBrief, setCampaignBrief] = useState<{
    campaignHeadline: string;
    emailSubject: string;
    emailBody: string;
    smsCopy: string;
    bundleSuggestion: string;
    strategicRationale: string;
  } | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);

  const loadRecommendations = async () => {
    try {
      setLoading(true);
      const res = await api.get<{ recommendations: RecommendationRow[] }>('/recommendations');
      setRecs(res.data.recommendations);
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRecommendations();
  }, []);

  const handleGenerate = async () => {
    setGenerating(true);
    setFeedback(null);
    try {
      const res = await api.post<{ count: number }>('/recommendations/generate', {});
      setFeedback({
        type: 'success',
        text: `Optimization engine evaluated ${res.data.count} active products against customer, demand, stock, and margin constraints.`,
      });
      await loadRecommendations();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setGenerating(false);
    }
  };

  const handleApprove = async (rec: RecommendationRow) => {
    setFeedback(null);
    try {
      await api.post(`/recommendations/${rec.id}/approve`, {});
      setFeedback({
        type: 'success',
        text: `Approved ${rec.recommended_discount_pct}% promotion on ${rec.product_name} and created campaign in Campaign Management.`,
      });
      await loadRecommendations();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    }
  };

  const handleReject = async (rec: RecommendationRow) => {
    setFeedback(null);
    try {
      await api.post(`/recommendations/${rec.id}/reject`, {});
      setFeedback({
        type: 'success',
        text: `Rejected recommendation for ${rec.product_name}.`,
      });
      await loadRecommendations();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    }
  };

  const handleModifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!modifyRec) return;
    setFeedback(null);
    try {
      const res = await api.post<{ message: string }>(
        `/recommendations/${modifyRec.id}/modify`,
        { discountPct: Number(newDiscount) }
      );
      setFeedback({ type: 'success', text: res.data.message });
      setModifyRec(null);
      await loadRecommendations();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    }
  };

  const handleGenerateBrief = async (rec: RecommendationRow) => {
    setDetailRec(rec);
    setCampaignBrief(null);
    setBriefError(null);
    setBriefLoading(true);
    setCopiedMsg(false);
    try {
      const res = await api.post<{
        brief: {
          campaignHeadline: string;
          emailSubject: string;
          emailBody: string;
          smsCopy: string;
          bundleSuggestion: string;
          strategicRationale: string;
        };
      }>('/ai/promotion-brief', { recommendationId: rec.id });
      setCampaignBrief(res.data.brief);
    } catch (err) {
      setBriefError(getErrorMessage(err));
    } finally {
      setBriefLoading(false);
    }
  };

  const handleCopyBrief = async () => {
    if (!campaignBrief) return;
    const text = `Subject: ${campaignBrief.emailSubject}\n\n${campaignBrief.campaignHeadline}\n${campaignBrief.emailBody}\n\nSMS: ${campaignBrief.smsCopy}\nBundle Tip: ${campaignBrief.bundleSuggestion}`;
    await navigator.clipboard.writeText(text);
    setCopiedMsg(true);
    setTimeout(() => setCopiedMsg(false), 2000);
  };

  const filtered = useMemo(() => {
    if (filter === 'All') return recs;
    return recs.filter((r) => r.status === filter);
  }, [recs, filter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            AI Promotion Optimization Engine
          </h1>
          <p className="text-sm text-slate-500">
            Scores opportunities via 0.30×Preference + 0.25×Demand + 0.25×Inventory + 0.20×Profitability and enforces stock &amp; margin guardrails.
          </p>
        </div>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={generating}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${generating ? 'animate-spin' : ''}`} />
          {generating ? 'Optimizing...' : 'Run Optimization Engine'}
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {['Pending', 'Approved', 'Rejected', 'No Suitable Promotion', 'All'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab} ({tab === 'All' ? recs.length : recs.filter((r) => r.status === tab).length})
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-36 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          No recommendations in this status view. Click &ldquo;Run Optimization Engine&rdquo; to evaluate current catalog constraints.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((rec) => (
            <div
              key={rec.id}
              className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm"
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-2 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono">{rec.sku}</span>
                    <span>·</span>
                    <span>{rec.category}</span>
                    <span>·</span>
                    <StatusText status={rec.status} />
                  </div>

                  <div className="flex flex-wrap items-baseline gap-3">
                    <h2 className="text-base font-bold text-slate-900">
                      {rec.recommended_discount_pct > 0
                        ? `${rec.recommended_discount_pct}% Discount on ${rec.product_name}`
                        : rec.product_name}
                    </h2>
                    <span className="text-xs font-semibold text-indigo-700">
                      Target: {rec.target_segment}
                    </span>
                  </div>

                  {rec.status === 'No Suitable Promotion' ? (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800">
                      {rec.constraint_status}
                    </div>
                  ) : null}

                  <ul className="space-y-1 text-xs text-slate-700 list-disc pl-5">
                    {rec.reasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>

                  {/* Risk Indicators */}
                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-600">
                    <span>
                      Inventory Risk: <strong className="text-slate-900">{rec.riskIndicators.inventoryRisk}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Demand Risk: <strong className="text-slate-900">{rec.riskIndicators.demandRisk}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Profitability Risk: <strong className="text-slate-900">{rec.riskIndicators.profitabilityRisk}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Customer Relevance: <strong className="text-slate-900">{rec.riskIndicators.customerRelevance}</strong>
                    </span>
                  </div>
                </div>

                {/* Right Metrics & Actions */}
                <div className="flex flex-col justify-between gap-4 lg:items-end lg:min-w-[270px]">
                  <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs tabular-nums lg:text-right">
                    <div>
                      <div className="text-slate-400">Promo Score</div>
                      <div className="text-base font-bold text-indigo-700">
                        {rec.promotion_score}/100
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Stock / 30d Fcst</div>
                      <div className="text-sm font-semibold text-slate-900">
                        {rec.available_inventory} / {Math.round(rec.predicted_demand_30d)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Est. Revenue</div>
                      <div className="text-sm font-semibold text-slate-900">
                        ${rec.expected_revenue.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Est. Gross Profit</div>
                      <div className="text-sm font-semibold text-emerald-700">
                        ${rec.expected_profit.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDetailRec(rec);
                        setCampaignBrief(null);
                        setBriefError(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Details
                    </button>

                    {rec.recommended_discount_pct > 0 && (
                      <button
                        type="button"
                        onClick={() => handleGenerateBrief(rec)}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Campaign Brief
                      </button>
                    )}

                    {rec.status === 'Pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setModifyRec(rec);
                            setNewDiscount(String(rec.recommended_discount_pct));
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Sliders className="h-3.5 w-3.5" />
                          Modify
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReject(rec)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                        >
                          <X className="h-3.5 w-3.5" />
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApprove(rec)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Details Modal: Score Breakdown + 5%-25% Discount Simulation Table */}
      {detailRec && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Optimization Breakdown · {detailRec.product_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailRec(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 p-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs tabular-nums">
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="text-slate-500">Customer Pref (30%)</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    {detailRec.customer_preference_score}/100
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="text-slate-500">Demand Opp (25%)</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    {detailRec.demand_opportunity_score}/100
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="text-slate-500">Inventory Fit (25%)</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    {detailRec.inventory_suitability_score}/100
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="text-slate-500">Profitability (20%)</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    {detailRec.profitability_score}/100
                  </div>
                </div>
              </div>

              <div>
                <h4 className="mb-2 text-xs font-semibold text-slate-900">
                  Discount Tier Simulation (5% – 25%)
                </h4>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Discount</th>
                        <th className="px-3 py-2 font-semibold text-right">Promo Price</th>
                        <th className="px-3 py-2 font-semibold text-right">Unit Profit</th>
                        <th className="px-3 py-2 font-semibold text-right">Margin</th>
                        <th className="px-3 py-2 font-semibold text-right">Req. Stock</th>
                        <th className="px-3 py-2 font-semibold text-right">Est. Revenue</th>
                        <th className="px-3 py-2 font-semibold text-right">Est. Profit</th>
                        <th className="px-3 py-2 font-semibold">Constraint Check</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {detailRec.discountSimulations.map((sim) => (
                        <tr
                          key={sim.discountPct}
                          className={
                            sim.discountPct === detailRec.recommended_discount_pct
                              ? 'bg-indigo-50/70'
                              : ''
                          }
                        >
                          <td className="px-3 py-2 font-semibold">{sim.discountPct}%</td>
                          <td className="px-3 py-2 text-right">${sim.discountedPrice.toFixed(2)}</td>
                          <td className="px-3 py-2 text-right">${sim.profitPerUnit.toFixed(2)}</td>
                          <td className="px-3 py-2 text-right">{sim.marginPct.toFixed(1)}%</td>
                          <td className="px-3 py-2 text-right">{sim.requiredInventory}</td>
                          <td className="px-3 py-2 text-right">${sim.expectedRevenue.toLocaleString()}</td>
                          <td className="px-3 py-2 text-right font-semibold">
                            ${sim.expectedGrossProfit.toLocaleString()}
                          </td>
                          <td className="px-3 py-2">
                            {sim.isFeasible ? (
                              <span className="text-emerald-700 font-medium">Pass</span>
                            ) : (
                              <span className="text-red-700">{sim.rejectionReason}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Gemini Campaign Copy & Merchandising Brief */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900">
                      Personalized Campaign Copy &amp; Bundle Brief (Gemini)
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Tailored messaging for {detailRec.target_segment} grounded in stock, margin, and Apriori basket rules.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {campaignBrief && (
                      <button
                        type="button"
                        onClick={handleCopyBrief}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Copy className="h-3 w-3" />
                        {copiedMsg ? 'Copied' : 'Copy Brief'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleGenerateBrief(detailRec)}
                      disabled={briefLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {briefLoading
                        ? 'Drafting...'
                        : campaignBrief
                          ? 'Regenerate Copy'
                          : 'Generate Campaign Copy'}
                    </button>
                  </div>
                </div>

                {briefError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    {briefError}
                  </div>
                )}

                {campaignBrief && (
                  <div className="space-y-2.5 rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
                    <div>
                      <span className="font-semibold text-slate-700">Banner Headline: </span>
                      <span className="font-semibold text-indigo-700">{campaignBrief.campaignHeadline}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-700">Email Subject: </span>
                      <span className="text-slate-900">{campaignBrief.emailSubject}</span>
                    </div>
                    <p className="text-slate-700 leading-relaxed">{campaignBrief.emailBody}</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                      <div className="rounded-lg bg-slate-50 p-2.5">
                        <div className="text-[11px] font-semibold text-slate-600">SMS / Push Copy</div>
                        <div className="mt-0.5 text-slate-800">{campaignBrief.smsCopy}</div>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-2.5">
                        <div className="text-[11px] font-semibold text-slate-600">Apriori Bundle Tip</div>
                        <div className="mt-0.5 text-slate-800">{campaignBrief.bundleSuggestion}</div>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      <strong>Strategy Note:</strong> {campaignBrief.strategicRationale}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modify Discount Modal */}
      {modifyRec && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Modify Discount · {modifyRec.product_name}
              </h3>
              <button
                type="button"
                onClick={() => setModifyRec(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleModifySubmit} className="space-y-4 p-5">
              <p className="text-xs text-slate-600">
                Adjusted discounts are immediately revalidated against available warehouse stock ({modifyRec.available_inventory} units) and minimum profit margin guardrails.
              </p>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Discount Percentage (%)
                </label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  required
                  value={newDiscount}
                  onChange={(e) => setNewDiscount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModifyRec(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  Revalidate &amp; Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
