import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { SlidersHorizontal, X, AlertTriangle, PackageCheck } from 'lucide-react';
import { api, getErrorMessage } from '../services/api';
import { StatusText } from '../components/StatusText';

interface InventoryRow {
  product_id: number;
  sku: string;
  product_name: string;
  category: string;
  available_stock: number;
  reorder_point: number;
  excess_threshold: number;
  warehouse_location: string;
  predicted_demand_30d: number;
  status: 'Healthy Stock' | 'Low Stock' | 'Out of Stock' | 'Excess Stock';
  shortage_delta: number;
  excess_delta: number;
  inventory_value: number;
  retail_value: number;
}

interface InventorySummary {
  totalUnits: number;
  totalCostValue: number;
  totalRetailValue: number;
  healthyCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  excessStockCount: number;
}

export function InventoryPage() {
  const [items, setItems] = useState<InventoryRow[]>([]);
  const [summary, setSummary] = useState<InventorySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('All');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [editing, setEditing] = useState<InventoryRow | null>(null);
  const [editForm, setEditForm] = useState({
    available_stock: '0',
    reorder_point: '25',
    excess_threshold: '160',
    warehouse_location: '',
  });

  const loadInventory = async () => {
    try {
      setLoading(true);
      const res = await api.get<{ items: InventoryRow[]; summary: InventorySummary }>(
        '/inventory'
      );
      setItems(res.data.items);
      setSummary(res.data.summary);
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInventory();
  }, []);

  const filtered = useMemo(() => {
    if (statusFilter === 'All') return items;
    return items.filter((i) => i.status === statusFilter);
  }, [items, statusFilter]);

  const openUpdate = (item: InventoryRow) => {
    setEditing(item);
    setEditForm({
      available_stock: String(item.available_stock),
      reorder_point: String(item.reorder_point),
      excess_threshold: String(item.excess_threshold),
      warehouse_location: item.warehouse_location,
    });
  };

  const handleSaveStock = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setFeedback(null);
    try {
      await api.put(`/inventory/${editing.product_id}`, {
        available_stock: Number(editForm.available_stock),
        reorder_point: Number(editForm.reorder_point),
        excess_threshold: Number(editForm.excess_threshold),
        warehouse_location: editForm.warehouse_location,
      });
      setFeedback({
        type: 'success',
        text: `Updated inventory thresholds & stock for ${editing.product_name}.`,
      });
      setEditing(null);
      await loadInventory();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Inventory Monitoring &amp; Risk Detection
          </h1>
          <p className="text-sm text-slate-500">
            Compares real-time warehouse stock against Random Forest 30-day predicted demand to detect shortages and excess stock.
          </p>
        </div>
        <Link
          to="/settings"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Configure Global Thresholds
        </Link>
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

      {summary && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Available Units</div>
            <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              {summary.totalUnits.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Inventory Cost Value</div>
            <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              ${summary.totalCostValue.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Healthy Stock</div>
            <div className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
              {summary.healthyCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Low Stock</div>
            <div className="mt-1 text-xl font-bold text-amber-700 tabular-nums">
              {summary.lowStockCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Out of Stock</div>
            <div className="mt-1 text-xl font-bold text-red-700 tabular-nums">
              {summary.outOfStockCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Excess Stock</div>
            <div className="mt-1 text-xl font-bold text-indigo-700 tabular-nums">
              {summary.excessStockCount}
            </div>
          </div>
        </div>
      )}

      {/* Segmented Status Filter */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {['All', 'Healthy Stock', 'Low Stock', 'Out of Stock', 'Excess Stock'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            Showing {filtered.length} SKUs
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">SKU</th>
                <th className="px-4 py-3 font-semibold">Product</th>
                <th className="px-4 py-3 font-semibold">Warehouse</th>
                <th className="px-4 py-3 font-semibold text-right">On Hand</th>
                <th className="px-4 py-3 font-semibold text-right">30d Forecast</th>
                <th className="px-4 py-3 font-semibold text-right">Reorder Pt</th>
                <th className="px-4 py-3 font-semibold text-right">Stock Value</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Dynamic Risk Assessment</th>
                <th className="px-4 py-3 font-semibold text-right">Adjust</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Loading inventory positions...
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.product_id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono text-slate-600">{item.sku}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      <Link to={`/products/${item.product_id}`} className="hover:text-indigo-600">
                        {item.product_name}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{item.warehouse_location}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      {item.available_stock}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {Math.round(item.predicted_demand_30d)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">
                      {item.reorder_point}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      ${item.inventory_value.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusText status={item.status} />
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {item.status === 'Out of Stock' || item.status === 'Low Stock' ? (
                        <span className="inline-flex items-center gap-1 text-red-700">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          Shortage risk ({item.shortage_delta > 0 ? `-${item.shortage_delta} units` : 'below safety buffer'}) · Hold promos
                        </span>
                      ) : item.status === 'Excess Stock' ? (
                        <span className="inline-flex items-center gap-1 text-indigo-700">
                          <PackageCheck className="h-3.5 w-3.5 shrink-0" />
                          Excess stock · Candidate for targeted promotion
                        </span>
                      ) : (
                        <span className="text-slate-500">Balanced with demand forecast</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => openUpdate(item)}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        Update
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjust Stock Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Adjust Stock · {editing.product_name}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveStock} className="space-y-4 p-5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Available Stock Units
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={editForm.available_stock}
                  onChange={(e) => setEditForm({ ...editForm, available_stock: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Reorder Point</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={editForm.reorder_point}
                    onChange={(e) => setEditForm({ ...editForm, reorder_point: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Excess Threshold
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={editForm.excess_threshold}
                    onChange={(e) => setEditForm({ ...editForm, excess_threshold: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Warehouse Location
                </label>
                <input
                  type="text"
                  required
                  value={editForm.warehouse_location}
                  onChange={(e) =>
                    setEditForm({ ...editForm, warehouse_location: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  Save Inventory
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
