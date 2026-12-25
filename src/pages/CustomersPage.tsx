import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  RefreshCw,
  UserPlus,
  ArrowUpDown,
  ChevronRight,
  X,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { api, getErrorMessage } from '../services/api';

interface CustomerRow {
  id: number;
  external_id: string;
  name: string;
  email: string;
  location: string;
  preferred_category: string;
  recency_days: number;
  purchase_frequency: number;
  total_spending: number;
  avg_order_value: number;
  discount_usage_rate: number;
  total_purchases: number;
  segment_name: string;
}

interface SegmentInfo {
  id: number;
  name: string;
  description: string;
  avg_recency: number;
  avg_frequency: number;
  avg_monetary: number;
  avg_order_value: number;
  avg_discount_rate: number;
  silhouette_score: number;
  customer_count: number;
}

export function CustomersPage() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [segments, setSegments] = useState<SegmentInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [clustering, setClustering] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [search, setSearch] = useState('');
  const [segmentFilter, setSegmentFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [sortKey, setSortKey] = useState<'total_spending' | 'total_purchases' | 'avg_order_value'>(
    'total_spending'
  );
  const [sortDesc, setSortDesc] = useState(true);

  const [showAddModal, setShowAddModal] = useState(false);
  const [newCustomer, setNewCustomer] = useState({
    name: '',
    email: '',
    location: 'New York, NY',
    preferred_category: 'Electronics',
  });

  const loadCustomers = async () => {
    try {
      setLoading(true);
      const res = await api.get<{ customers: CustomerRow[]; segments: SegmentInfo[] }>(
        '/customers'
      );
      setCustomers(res.data.customers);
      setSegments(res.data.segments);
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const handleRunKMeans = async () => {
    setClustering(true);
    setFeedback(null);
    try {
      const res = await api.post<{ silhouetteScore: number; totalCustomers: number }>(
        '/ml/segment-customers',
        { k: 4 }
      );
      setFeedback({
        type: 'success',
        text: `K-Means clustering updated ${res.data.totalCustomers} customers across 4 clusters (Silhouette Score: ${res.data.silhouetteScore}).`,
      });
      await loadCustomers();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setClustering(false);
    }
  };

  const handleCreateCustomer = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await api.post('/customers', newCustomer);
      setShowAddModal(false);
      setNewCustomer({
        name: '',
        email: '',
        location: 'New York, NY',
        preferred_category: 'Electronics',
      });
      setFeedback({ type: 'success', text: 'Customer created successfully.' });
      await loadCustomers();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    }
  };

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(customers.map((c) => c.preferred_category))).sort()],
    [customers]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (
          q &&
          !c.name.toLowerCase().includes(q) &&
          !c.external_id.toLowerCase().includes(q) &&
          !c.location.toLowerCase().includes(q)
        ) {
          return false;
        }
        if (segmentFilter !== 'All' && c.segment_name !== segmentFilter) return false;
        if (categoryFilter !== 'All' && c.preferred_category !== categoryFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const diff = a[sortKey] - b[sortKey];
        return sortDesc ? -diff : diff;
      });
  }, [customers, search, segmentFilter, categoryFilter, sortKey, sortDesc]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Customers &amp; K-Means Segmentation
          </h1>
          <p className="text-sm text-slate-500">
            Clustered dynamically using scaled Recency, Frequency, Monetary Value, AOV, Category Affinity, and Discount Usage.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleRunKMeans}
            disabled={clustering}
            className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${clustering ? 'animate-spin' : ''}`} />
            {clustering ? 'Running K-Means...' : 'Re-Run K-Means Clustering'}
          </button>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700 whitespace-nowrap"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add Customer
          </button>
        </div>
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

      {/* Discovered K-Means Segment Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {segments.map((seg) => (
          <div
            key={seg.id}
            className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">{seg.name}</h2>
                <span className="text-xs font-semibold text-indigo-700 tabular-nums">
                  {seg.customer_count} buyers
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{seg.description}</p>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs tabular-nums">
              <div>
                <div className="text-slate-400">Avg Spend</div>
                <div className="font-semibold text-slate-900">${seg.avg_monetary.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-slate-400">Avg Order</div>
                <div className="font-semibold text-slate-900">${seg.avg_order_value.toFixed(0)}</div>
              </div>
              <div>
                <div className="text-slate-400">Recency</div>
                <div className="font-semibold text-slate-900">{seg.avg_recency} days</div>
              </div>
              <div>
                <div className="text-slate-400">Discount Rate</div>
                <div className="font-semibold text-slate-900">{seg.avg_discount_rate}%</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Segment Spending Chart */}
      {segments.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Segment Purchasing Behavior Comparison
              </h2>
              <p className="text-xs text-slate-500 tabular-nums">
                Model Silhouette Score: {segments[0]?.silhouette_score?.toFixed(4)} · Standardized RFM + Category + Discount features
              </p>
            </div>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={segments}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(val) => `$${Number(val ?? 0).toLocaleString()}`} />
                <Bar dataKey="avg_monetary" name="Avg Total Spending ($)" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                <Bar dataKey="avg_order_value" name="Avg Order Value ($)" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, or city..."
              className="w-full rounded-lg border border-slate-200 py-1.5 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="All">All Segments</option>
              {segments.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All Categories' : cat}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                if (sortKey === 'total_spending') setSortDesc((v) => !v);
                else {
                  setSortKey('total_spending');
                  setSortDesc(true);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              Sort: Spend
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Customer ID</th>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-4 py-3 font-semibold">Location</th>
                <th className="px-4 py-3 font-semibold text-right">Purchases</th>
                <th className="px-4 py-3 font-semibold text-right">Total Spend</th>
                <th className="px-4 py-3 font-semibold text-right">Avg Order</th>
                <th className="px-4 py-3 font-semibold text-right">Freq / mo</th>
                <th className="px-4 py-3 font-semibold">Preferred Category</th>
                <th className="px-4 py-3 font-semibold">ML Segment</th>
                <th className="px-4 py-3 font-semibold text-right">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Loading customer records...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    No customers match the selected filters.
                  </td>
                </tr>
              ) : (
                filtered.slice(0, 60).map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono text-slate-600">{c.external_id}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{c.name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{c.location}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{c.total_purchases}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                      ${c.total_spending.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      ${c.avg_order_value.toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{c.purchase_frequency}</td>
                    <td className="px-4 py-2.5 text-slate-700">{c.preferred_category}</td>
                    <td className="px-4 py-2.5 font-medium text-indigo-700">{c.segment_name}</td>
                    <td className="px-4 py-2.5 text-right">
                      <Link
                        to={`/customers/${c.id}`}
                        className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:text-indigo-800"
                      >
                        View <ChevronRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > 60 && (
          <div className="border-t border-slate-200 px-4 py-2.5 text-xs text-slate-500">
            Showing top 60 of {filtered.length} matching customers. Use search or filters to narrow results.
          </div>
        )}
      </div>

      {/* Add Customer Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">Add New Customer</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCustomer} className="space-y-4 p-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Full Name</label>
                <input
                  type="text"
                  required
                  value={newCustomer.name}
                  onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
                <input
                  type="email"
                  required
                  value={newCustomer.email}
                  onChange={(e) => setNewCustomer({ ...newCustomer, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Location</label>
                <input
                  type="text"
                  required
                  value={newCustomer.location}
                  onChange={(e) => setNewCustomer({ ...newCustomer, location: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Preferred Category</label>
                <select
                  value={newCustomer.preferred_category}
                  onChange={(e) =>
                    setNewCustomer({ ...newCustomer, preferred_category: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option>Electronics</option>
                  <option>Footwear</option>
                  <option>Apparel</option>
                  <option>Accessories</option>
                  <option>Home &amp; Living</option>
                  <option>Fitness &amp; Sports</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  Save Customer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
