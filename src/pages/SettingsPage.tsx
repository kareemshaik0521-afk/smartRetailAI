import { useEffect, useState, type FormEvent } from 'react';
import { Save } from 'lucide-react';
import { api, getErrorMessage } from '../services/api';

interface EngineSettings {
  lowStockDefaultThreshold: number;
  excessStockMultiplier: number;
  minProfitMarginPct: number;
  weightCustomerPreference: number;
  weightDemandOpportunity: number;
  weightInventorySuitability: number;
  weightProfitability: number;
}

export function SettingsPage() {
  const [settings, setSettings] = useState<EngineSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api
      .get<{ settings: EngineSettings }>('/settings')
      .then((res) => setSettings(res.data.settings))
      .catch((err) => setFeedback({ type: 'error', text: getErrorMessage(err) }));
  }, []);

  if (!settings) {
    return <div className="p-6 text-sm text-slate-500">Loading engine configuration...</div>;
  }

  const weightSum =
    settings.weightCustomerPreference +
    settings.weightDemandOpportunity +
    settings.weightInventorySuitability +
    settings.weightProfitability;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await api.put<{ settings: EngineSettings }>('/settings', settings);
      setSettings(res.data.settings);
      setFeedback({
        type: 'success',
        text: 'Business rules and scoring weights saved. Re-run the Optimization Engine to apply updated guardrails.',
      });
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Engine Guardrails &amp; Threshold Settings
        </h1>
        <p className="text-sm text-slate-500">
          Configure inventory thresholds, minimum profit margin requirements, and Promotion Optimization scoring weights.
        </p>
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

      <form onSubmit={handleSave} className="space-y-6 rounded-xl border border-slate-200 bg-white p-6">
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Inventory &amp; Profitability Constraints
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Default Low Stock Threshold (units)
              </label>
              <input
                type="number"
                min="1"
                max="500"
                value={settings.lowStockDefaultThreshold}
                onChange={(e) =>
                  setSettings({ ...settings, lowStockDefaultThreshold: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Excess Stock Multiplier (× 30d demand)
              </label>
              <input
                type="number"
                step="0.1"
                min="1.2"
                max="10"
                value={settings.excessStockMultiplier}
                onChange={(e) =>
                  setSettings({ ...settings, excessStockMultiplier: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Minimum Profit Margin (%)
              </label>
              <input
                type="number"
                step="0.5"
                min="1"
                max="75"
                value={settings.minProfitMarginPct}
                onChange={(e) =>
                  setSettings({ ...settings, minProfitMarginPct: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="border-t border-slate-200 pt-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Promotion Score Weights (Must Sum to 1.00)
            </h2>
            <span
              className={`text-xs font-semibold tabular-nums ${
                Math.abs(weightSum - 1) <= 0.02 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              Sum: {weightSum.toFixed(2)}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Customer Preference Weight
              </label>
              <input
                type="number"
                step="0.05"
                min="0"
                max="1"
                value={settings.weightCustomerPreference}
                onChange={(e) =>
                  setSettings({ ...settings, weightCustomerPreference: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Demand Opportunity Weight
              </label>
              <input
                type="number"
                step="0.05"
                min="0"
                max="1"
                value={settings.weightDemandOpportunity}
                onChange={(e) =>
                  setSettings({ ...settings, weightDemandOpportunity: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Inventory Suitability Weight
              </label>
              <input
                type="number"
                step="0.05"
                min="0"
                max="1"
                value={settings.weightInventorySuitability}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    weightInventorySuitability: Number(e.target.value),
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Profitability Weight
              </label>
              <input
                type="number"
                step="0.05"
                min="0"
                max="1"
                value={settings.weightProfitability}
                onChange={(e) =>
                  setSettings({ ...settings, weightProfitability: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-slate-200 pt-4">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      </form>
    </div>
  );
}
