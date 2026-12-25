import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Play, CheckCircle2, XCircle, Flag, Eye, X, Pencil } from 'lucide-react';
import { api, getErrorMessage } from '../services/api';
import { StatusText } from '../components/StatusText';

interface CampaignRow {
  id: number;
  name: string;
  product_id: number;
  product_name: string;
  sku: string;
  category: string;
  target_segment: string;
  discount_pct: number;
  start_date: string;
  end_date: string;
  expected_revenue: number;
  expected_profit: number;
  actual_revenue: number | null;
  actual_profit: number | null;
  status: 'Draft' | 'Pending Approval' | 'Approved' | 'Active' | 'Completed' | 'Rejected';
  created_by: string;
}

interface ProductOption {
  id: number;
  name: string;
  sku: string;
}

export function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('All');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CampaignRow | null>(null);
  const [detailCampaign, setDetailCampaign] = useState<CampaignRow | null>(null);

  const [form, setForm] = useState({
    name: '',
    product_id: '',
    target_segment: 'Budget Shoppers',
    discount_pct: '15',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10),
    status: 'Draft' as CampaignRow['status'],
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [cpRes, prodRes] = await Promise.all([
        api.get<{ campaigns: CampaignRow[] }>('/campaigns'),
        api.get<{ products: ProductOption[] }>('/products'),
      ]);
      setCampaigns(cpRes.data.campaigns);
      setProducts(prodRes.data.products);
      if (!form.product_id && prodRes.data.products.length > 0) {
        setForm((f) => ({ ...f, product_id: String(prodRes.data.products[0].id) }));
      }
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = useMemo(() => {
    if (statusFilter === 'All') return campaigns;
    return campaigns.filter((c) => c.status === statusFilter);
  }, [campaigns, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      product_id: products[0] ? String(products[0].id) : '',
      target_segment: 'Budget Shoppers',
      discount_pct: '15',
      start_date: new Date().toISOString().slice(0, 10),
      end_date: new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10),
      status: 'Draft',
    });
    setFormOpen(true);
  };

  const openEdit = (c: CampaignRow) => {
    setEditing(c);
    setForm({
      name: c.name,
      product_id: String(c.product_id),
      target_segment: c.target_segment,
      discount_pct: String(c.discount_pct),
      start_date: c.start_date,
      end_date: c.end_date,
      status: c.status,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editing) {
        await api.put(`/campaigns/${editing.id}`, {
          name: form.name,
          target_segment: form.target_segment,
          discount_pct: Number(form.discount_pct),
          start_date: form.start_date,
          end_date: form.end_date,
          status: form.status,
        });
        setFeedback({ type: 'success', text: `Updated campaign "${form.name}".` });
      } else {
        await api.post('/campaigns', {
          name: form.name,
          product_id: Number(form.product_id),
          target_segment: form.target_segment,
          discount_pct: Number(form.discount_pct),
          start_date: form.start_date,
          end_date: form.end_date,
          status: form.status,
        });
        setFeedback({ type: 'success', text: `Created campaign "${form.name}".` });
      }
      setFormOpen(false);
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    }
  };

  const transitionStatus = async (c: CampaignRow, nextStatus: CampaignRow['status']) => {
    setFeedback(null);
    try {
      await api.put(`/campaigns/${c.id}`, { status: nextStatus });
      setFeedback({ type: 'success', text: `Campaign "${c.name}" moved to ${nextStatus}.` });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Campaign Management</h1>
          <p className="text-sm text-slate-500">
            Internal promotional approval workflow tracking Draft, Pending Approval, Approved, Active, Completed, and Rejected campaigns.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Create Campaign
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

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {['All', 'Draft', 'Pending Approval', 'Approved', 'Active', 'Completed', 'Rejected'].map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              )
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">ID</th>
                <th className="px-4 py-3 font-semibold">Campaign Name</th>
                <th className="px-4 py-3 font-semibold">Product</th>
                <th className="px-4 py-3 font-semibold">Target Segment</th>
                <th className="px-4 py-3 font-semibold text-right">Discount</th>
                <th className="px-4 py-3 font-semibold">Schedule</th>
                <th className="px-4 py-3 font-semibold text-right">Est. Revenue</th>
                <th className="px-4 py-3 font-semibold text-right">Est. Profit</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Workflow Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Loading campaigns...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    No campaigns in this status.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono text-slate-500">CMP-{c.id}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{c.name}</td>
                    <td className="px-4 py-2.5 text-slate-700">{c.product_name}</td>
                    <td className="px-4 py-2.5 text-slate-700">{c.target_segment}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      {c.discount_pct}%
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-500 whitespace-nowrap">
                      {c.start_date} → {c.end_date}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      ${c.expected_revenue.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">
                      ${c.expected_profit.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusText status={c.status} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailCampaign(c)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100"
                          title="View Details"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100"
                          title="Edit Campaign"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {(c.status === 'Draft' || c.status === 'Pending Approval') && (
                          <>
                            <button
                              type="button"
                              onClick={() => transitionStatus(c, 'Approved')}
                              className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                              title="Approve Campaign"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => transitionStatus(c, 'Rejected')}
                              className="rounded p-1 text-red-600 hover:bg-red-50"
                              title="Reject Campaign"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        {c.status === 'Approved' && (
                          <button
                            type="button"
                            onClick={() => transitionStatus(c, 'Active')}
                            className="rounded p-1 text-indigo-600 hover:bg-indigo-50"
                            title="Activate Campaign"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {c.status === 'Active' && (
                          <button
                            type="button"
                            onClick={() => transitionStatus(c, 'Completed')}
                            className="rounded p-1 text-amber-600 hover:bg-amber-50"
                            title="End Campaign"
                          >
                            <Flag className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                {editing ? 'Edit Campaign' : 'Create Promotion Campaign'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3.5 p-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Campaign Name</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Winter Clearance 15%"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              {!editing && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Product</label>
                  <select
                    value={form.product_id}
                    onChange={(e) => setForm({ ...form, product_id: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sku})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Target Segment</label>
                  <select
                    value={form.target_segment}
                    onChange={(e) => setForm({ ...form, target_segment: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option>Budget Shoppers</option>
                    <option>Frequent Buyers</option>
                    <option>Premium Customers</option>
                    <option>Inactive Customers</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Discount (%)</label>
                  <input
                    type="number"
                    min="1"
                    max="60"
                    required
                    value={form.discount_pct}
                    onChange={(e) => setForm({ ...form, discount_pct: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Start Date</label>
                  <input
                    type="date"
                    required
                    value={form.start_date}
                    onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">End Date</label>
                  <input
                    type="date"
                    required
                    value={form.end_date}
                    onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  {editing ? 'Save Changes' : 'Create Campaign'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Campaign Detail Modal */}
      {detailCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Campaign CMP-{detailCampaign.id} Details
              </h3>
              <button
                type="button"
                onClick={() => setDetailCampaign(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Campaign Name</span>
                <span className="font-semibold text-slate-900">{detailCampaign.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Product</span>
                <span className="font-medium text-slate-900">
                  {detailCampaign.product_name} ({detailCampaign.sku})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Target Segment</span>
                <span className="font-medium text-indigo-700">{detailCampaign.target_segment}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Discount Offered</span>
                <span className="font-semibold tabular-nums">{detailCampaign.discount_pct}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Status</span>
                <StatusText status={detailCampaign.status} />
              </div>
              <div className="border-t border-slate-100 pt-3 grid grid-cols-2 gap-3 tabular-nums">
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-slate-500">Estimated Revenue</div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    ${detailCampaign.expected_revenue.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-slate-500">Estimated Profit</div>
                  <div className="mt-1 text-sm font-bold text-emerald-700">
                    ${detailCampaign.expected_profit.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-slate-500">Realized Actual Revenue</div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {detailCampaign.actual_revenue !== null
                      ? `$${detailCampaign.actual_revenue.toLocaleString()}`
                      : 'Pending completion'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-slate-500">Realized Actual Profit</div>
                  <div className="mt-1 text-sm font-bold text-slate-900">
                    {detailCampaign.actual_profit !== null
                      ? `$${detailCampaign.actual_profit.toLocaleString()}`
                      : 'Pending completion'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
