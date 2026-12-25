import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Sparkles, ShoppingBag } from 'lucide-react';
import { api, getErrorMessage } from '../services/api';

interface CustomerDetailResponse {
  customer: {
    id: number;
    external_id: string;
    name: string;
    email: string;
    location: string;
    preferred_category: string;
    segment_name: string;
    segment_description: string | null;
    recency_days: number;
    purchase_frequency: number;
    total_spending: number;
    avg_order_value: number;
    discount_usage_rate: number;
    total_purchases: number;
    last_purchase_date: string | null;
  };
  purchaseHistory: Array<{
    id: number;
    external_id: string;
    transaction_date: string;
    total_amount: number;
    discount_applied_pct: number;
    channel: string;
    items_summary: string;
  }>;
  personalizedSuggestions: Array<{
    id: number;
    sku: string;
    name: string;
    category: string;
    selling_price: number;
    available_stock: number;
    suggestionReason: string;
    source: string;
  }>;
}

export function CustomerDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState<CustomerDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<CustomerDetailResponse>(`/customers/${id}`)
      .then((res) => setData(res.data))
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading customer profile...</div>;
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <Link to="/customers" className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Customers
        </Link>
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          {error ?? 'Customer not found'}
        </div>
      </div>
    );
  }

  const { customer, purchaseHistory, personalizedSuggestions } = data;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link
            to="/customers"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Customers
          </Link>
          <h1 className="text-xl font-bold text-slate-900">{customer.name}</h1>
          <p className="text-sm text-slate-500">
            {customer.external_id} · {customer.location} · {customer.email}
          </p>
        </div>
        <div className="text-right">
          <div className="text-xs text-slate-500">Assigned Segment</div>
          <div className="text-sm font-semibold text-indigo-700">{customer.segment_name}</div>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Spending</div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            ${customer.total_spending.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Orders</div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {customer.total_purchases}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Avg Order Value</div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            ${customer.avg_order_value.toFixed(2)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Recency</div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {customer.recency_days} days
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Discount Usage</div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {(customer.discount_usage_rate * 100).toFixed(0)}%
          </div>
        </div>
      </div>

      {/* Personalized Suggestions */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-semibold text-slate-900">
            Personalized Product Recommendations (Apriori &amp; Category Affinity)
          </h2>
        </div>
        {personalizedSuggestions.length === 0 ? (
          <p className="text-xs text-slate-500">No new product suggestions available right now.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {personalizedSuggestions.map((s) => (
              <Link
                key={s.id}
                to={`/products/${s.id}`}
                className="rounded-lg border border-slate-200 p-4 hover:border-indigo-300 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">{s.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {s.category} · {s.source}
                    </div>
                  </div>
                  <div className="text-xs font-bold text-slate-900 tabular-nums">
                    ${s.selling_price.toFixed(2)}
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-600">{s.suggestionReason}</p>
                <div className="mt-2 text-[11px] font-medium text-emerald-700 tabular-nums">
                  {s.available_stock} units in stock
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Purchase History Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4">
          <ShoppingBag className="h-4 w-4 text-slate-600" />
          <h2 className="text-sm font-semibold text-slate-900">Purchase History</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Order ID</th>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Items Purchased</th>
                <th className="px-4 py-3 font-semibold">Channel</th>
                <th className="px-4 py-3 font-semibold text-right">Discount</th>
                <th className="px-4 py-3 font-semibold text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchaseHistory.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono text-slate-600">{tx.external_id}</td>
                  <td className="px-4 py-2.5 tabular-nums text-slate-600">{tx.transaction_date}</td>
                  <td className="px-4 py-2.5 text-slate-900">{tx.items_summary}</td>
                  <td className="px-4 py-2.5 text-slate-600">{tx.channel}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {tx.discount_applied_pct > 0 ? `${tx.discount_applied_pct}%` : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                    ${tx.total_amount.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
