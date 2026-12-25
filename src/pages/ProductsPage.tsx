import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  ChevronRight,
  X,
} from 'lucide-react';
import { api, getErrorMessage } from '../services/api';
import { StatusText } from '../components/StatusText';

interface ProductRow {
  id: number;
  sku: string;
  name: string;
  category: string;
  selling_price: number;
  cost_price: number;
  profit_margin_pct: number;
  status: 'Active' | 'Discontinued' | 'Draft';
  available_stock: number;
  historical_sales: number;
  predicted_demand: number;
  stock_status: string;
}

export function ProductsPage() {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [stockFilter, setStockFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [form, setForm] = useState({
    sku: '',
    name: '',
    category: 'Electronics',
    selling_price: '99',
    cost_price: '45',
    available_stock: '60',
    reorder_point: '25',
    excess_threshold: '160',
    status: 'Active' as 'Active' | 'Discontinued' | 'Draft',
  });

  const loadProducts = async () => {
    try {
      setLoading(true);
      const res = await api.get<{
        products: ProductRow[];
        categories: Array<{ id: number; name: string }>;
      }>('/products');
      setProducts(res.data.products);
      setCategories(res.data.categories);
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) {
        return false;
      }
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (stockFilter !== 'All' && p.stock_status !== stockFilter) return false;
      return true;
    });
  }, [products, search, categoryFilter, stockFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      sku: `SKU-NEW-${Math.floor(100 + Math.random() * 899)}`,
      name: '',
      category: categories[0]?.name ?? 'Electronics',
      selling_price: '99',
      cost_price: '45',
      available_stock: '60',
      reorder_point: '25',
      excess_threshold: '160',
      status: 'Active',
    });
    setModalOpen(true);
  };

  const openEdit = (p: ProductRow) => {
    setEditing(p);
    setForm({
      sku: p.sku,
      name: p.name,
      category: p.category,
      selling_price: String(p.selling_price),
      cost_price: String(p.cost_price),
      available_stock: String(p.available_stock),
      reorder_point: '25',
      excess_threshold: '160',
      status: p.status,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editing) {
        await api.put(`/products/${editing.id}`, {
          name: form.name,
          category: form.category,
          selling_price: Number(form.selling_price),
          cost_price: Number(form.cost_price),
          status: form.status,
        });
        setFeedback({ type: 'success', text: `Updated ${form.name}.` });
      } else {
        await api.post('/products', {
          sku: form.sku,
          name: form.name,
          category: form.category,
          selling_price: Number(form.selling_price),
          cost_price: Number(form.cost_price),
          available_stock: Number(form.available_stock),
          reorder_point: Number(form.reorder_point),
          excess_threshold: Number(form.excess_threshold),
          status: form.status,
        });
        setFeedback({ type: 'success', text: `Added product ${form.name}.` });
      }
      setModalOpen(false);
      await loadProducts();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    }
  };

  const handleDelete = async (p: ProductRow) => {
    setFeedback(null);
    try {
      await api.delete(`/products/${p.id}`);
      setFeedback({ type: 'success', text: `Deleted ${p.name}.` });
      await loadProducts();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Product Catalog Management</h1>
          <p className="text-sm text-slate-500">
            Pricing, profit margins, available inventory, historical sales, and Random Forest demand estimates.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Product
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
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 md:flex-row md:items-center md:justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product name or SKU..."
              className="w-full rounded-lg border border-slate-200 py-1.5 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="All">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="All">All Stock Statuses</option>
              <option value="Healthy Stock">Healthy Stock</option>
              <option value="Excess Stock">Excess Stock</option>
              <option value="Low Stock">Low Stock</option>
              <option value="Out of Stock">Out of Stock</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">SKU</th>
                <th className="px-4 py-3 font-semibold">Product Name</th>
                <th className="px-4 py-3 font-semibold">Category</th>
                <th className="px-4 py-3 font-semibold text-right">Price</th>
                <th className="px-4 py-3 font-semibold text-right">Cost</th>
                <th className="px-4 py-3 font-semibold text-right">Margin</th>
                <th className="px-4 py-3 font-semibold text-right">Stock</th>
                <th className="px-4 py-3 font-semibold text-right">Hist. Sales</th>
                <th className="px-4 py-3 font-semibold text-right">30d Forecast</th>
                <th className="px-4 py-3 font-semibold">Stock Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                    Loading products...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                    No products match the active filters.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono text-slate-600">{p.sku}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      <Link to={`/products/${p.id}`} className="hover:text-indigo-600">
                        {p.name}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{p.category}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      ${p.selling_price.toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">
                      ${p.cost_price.toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-emerald-700">
                      {p.profit_margin_pct.toFixed(1)}%
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      {p.available_stock}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{p.historical_sales}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {Math.round(p.predicted_demand)}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusText status={p.stock_status} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          to={`/products/${p.id}`}
                          className="rounded p-1 text-indigo-600 hover:bg-indigo-50"
                          title="View Details"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="Edit Product"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(p)}
                          className="rounded p-1 text-red-500 hover:bg-red-50"
                          title="Delete Product"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                {editing ? `Edit ${editing.name}` : 'Add New Product'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3.5 p-5">
              {!editing && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">SKU</label>
                  <input
                    type="text"
                    required
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Product Name</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        status: e.target.value as 'Active' | 'Discontinued' | 'Draft',
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Active">Active</option>
                    <option value="Draft">Draft</option>
                    <option value="Discontinued">Discontinued</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Selling Price ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={form.selling_price}
                    onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Cost Price ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.cost_price}
                    onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
              {!editing && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Initial Stock</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={form.available_stock}
                      onChange={(e) => setForm({ ...form, available_stock: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">Reorder Point</label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={form.reorder_point}
                      onChange={(e) => setForm({ ...form, reorder_point: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                    />
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  {editing ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
