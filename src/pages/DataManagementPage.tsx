import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import {
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Database,
  Sparkles,
  FileSpreadsheet,
  RefreshCw,
} from 'lucide-react';
import { api, getErrorMessage } from '../services/api';

type DatasetType = 'customers' | 'products' | 'transactions' | 'inventory' | 'promotions';

interface TemplateInfo {
  dataset: DatasetType;
  requiredColumns: string[];
  csvContent: string;
}

interface PreviewResult {
  dataset: DatasetType;
  totalRows: number;
  validCount: number;
  duplicateCount: number;
  missingValueRows: number;
  errors: Array<{ row: number; message: string }>;
  previewRows: Array<Record<string, string>>;
  headers: string[];
}

interface DataStatusResponse {
  databaseEngine: string;
  mode: 'Real Dataset' | 'Synthetic Demo' | 'Mixed';
  realCount: number;
  syntheticCount: number;
  tables: {
    customers: number;
    products: number;
    transactions: number;
    transaction_items: number;
    inventory: number;
    promotions: number;
    campaigns: number;
    demand_forecasts: number;
    product_affinity_rules: number;
    campaign_recommendations: number;
  };
}

interface KaggleColumnMapping {
  orderId?: string;
  orderDate?: string;
  customerId?: string;
  customerName?: string;
  location?: string;
  sku?: string;
  productName?: string;
  category?: string;
  price?: string;
  priceIsLineTotal?: boolean;
  cost?: string;
  profit?: string;
  quantity?: string;
  discount?: string;
  stock?: string;
  channel?: string;
}

interface KagglePreviewSummary {
  detectedPreset: string;
  headers: string[];
  suggestedMapping: KaggleColumnMapping;
  totalRows: number;
  validRows: number;
  skippedCancelledOrInvalid: number;
  uniqueOrders: number;
  uniqueCustomers: number;
  uniqueProducts: number;
  dateRange: { min: string | null; max: string | null };
  sampleParsedRows: Array<{
    orderId: string;
    orderDate: string;
    customerId: string;
    location: string;
    sku: string;
    productName: string;
    category: string;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    discountPct: number;
  }>;
}

interface KaggleImportResult {
  importedOrders: number;
  importedLineItems: number;
  importedCustomers: number;
  importedProducts: number;
  skippedRows: number;
  mlSummary: {
    segmentsCount: number;
    silhouetteScore: number | null;
    affinityRulesCount: number;
    forecastsTrained: number;
    recommendationsCount: number;
  };
}

interface RealCatalogDataset {
  id: 'uci_online_retail' | 'kaggle_superstore' | 'kaggle_supermarket_sales';
  title: string;
  sourceLabel: string;
  description: string;
  fileName: string;
  approximateRows: number;
  defaultCostRatio: number;
  highlights: string[];
  available: boolean;
}

const SAMPLE_UCI_ONLINE_RETAIL_CSV = `InvoiceNo,StockCode,Description,Quantity,InvoiceDate,UnitPrice,CustomerID,Country
536365,85123A,WHITE HANGING HEART T-LIGHT HOLDER,6,12/01/2025 08:26,2.55,17850,United Kingdom
536365,71053,WHITE METAL LANTERN,6,12/01/2025 08:26,3.39,17850,United Kingdom
536365,84406B,CREAM CUPID HEARTS COAT HANGER,8,12/01/2025 08:26,2.75,17850,United Kingdom
536367,84879,ASSORTED COLOUR BIRD ORNAMENT,32,12/02/2025 09:15,1.69,13047,United Kingdom
536367,22745,POPPY'S PLAYHOUSE BEDROOM,6,12/02/2025 09:15,2.10,13047,United Kingdom
536370,22728,ALARM CLOCK BAKELIKE PINK,24,12/03/2025 10:02,3.75,12583,France
536370,22727,ALARM CLOCK BAKELIKE RED,24,12/03/2025 10:02,3.75,12583,France
536370,21731,RED TOADSTOOL LED NIGHT LIGHT,24,12/03/2025 10:02,1.65,12583,France
C536379,D,Discount,-1,12/04/2025 09:41,27.50,14527,United Kingdom
536381,85123A,WHITE HANGING HEART T-LIGHT HOLDER,12,12/05/2025 11:20,2.55,15311,United Kingdom
536381,71053,WHITE METAL LANTERN,10,12/05/2025 11:20,3.39,15311,United Kingdom
536384,22728,ALARM CLOCK BAKELIKE PINK,12,12/06/2025 13:45,3.75,18074,United Kingdom
536384,22727,ALARM CLOCK BAKELIKE RED,12,12/06/2025 13:45,3.75,18074,United Kingdom
536389,22941,CHRISTMAS LIGHTS 10 REINDEER,6,12/08/2025 14:10,8.50,12431,Australia
536389,21731,RED TOADSTOOL LED NIGHT LIGHT,18,12/08/2025 14:10,1.65,12431,Australia
536395,85123A,WHITE HANGING HEART T-LIGHT HOLDER,18,12/10/2025 16:05,2.55,12583,France`;

const MAPPING_FIELDS: Array<{ key: keyof KaggleColumnMapping; label: string; required?: boolean }> = [
  { key: 'orderId', label: 'Order / Invoice ID' },
  { key: 'orderDate', label: 'Order / Invoice Date' },
  { key: 'customerId', label: 'Customer ID' },
  { key: 'customerName', label: 'Customer Name' },
  { key: 'location', label: 'Country / Region / City' },
  { key: 'sku', label: 'SKU / Stock Code' },
  { key: 'productName', label: 'Product Name / Description' },
  { key: 'category', label: 'Category' },
  { key: 'price', label: 'Unit Price or Line Sales', required: true },
  { key: 'quantity', label: 'Quantity / Units Sold', required: true },
  { key: 'cost', label: 'Unit Cost (optional)' },
  { key: 'profit', label: 'Line Profit (optional)' },
  { key: 'discount', label: 'Discount % / Rate (optional)' },
  { key: 'stock', label: 'Inventory / Stock (optional)' },
  { key: 'channel', label: 'Sales Channel (optional)' },
];

export function DataManagementPage() {
  const [activeTab, setActiveTab] = useState<'kaggle' | 'standard'>('kaggle');

  // Database Inspector state
  const [dbStatus, setDbStatus] = useState<DataStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  // Kaggle Importer state
  const [kaggleFileName, setKaggleFileName] = useState<string>('');
  const [kaggleCsvText, setKaggleCsvText] = useState<string>('');
  const [kagglePreview, setKagglePreview] = useState<KagglePreviewSummary | null>(null);
  const [kaggleMapping, setKaggleMapping] = useState<KaggleColumnMapping>({});
  const [defaultCostRatio, setDefaultCostRatio] = useState<number>(0.55);
  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);
  const [kaggleImportResult, setKaggleImportResult] = useState<KaggleImportResult | null>(null);

  // Standard Schema Upload state
  const [dataset, setDataset] = useState<DatasetType>('products');
  const [csvText, setCsvText] = useState('');
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [preview, setPreview] = useState<PreviewResult | null>(null);

  const [realCatalog, setRealCatalog] = useState<RealCatalogDataset[]>([]);
  const [loadingDatasetId, setLoadingDatasetId] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchDbStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await api.get<DataStatusResponse>('/data/status');
      setDbStatus(res.data);
    } catch {
      // keep silent if initial load fails
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDbStatus();
    api
      .get<{ datasets: RealCatalogDataset[] }>('/data/real-catalog')
      .then((res) => setRealCatalog(res.data.datasets))
      .catch(() => {});
    api
      .get<{ templates: TemplateInfo[] }>('/data/templates')
      .then((res) => setTemplates(res.data.templates))
      .catch(() => {});
  }, [fetchDbStatus]);

  const runKagglePreview = async (
    text: string,
    overrideMapping?: KaggleColumnMapping,
    costRatio = defaultCostRatio
  ) => {
    if (!text.trim()) return;
    setLoading(true);
    setFeedback(null);
    setKaggleImportResult(null);
    try {
      const res = await api.post<KagglePreviewSummary>('/data/kaggle-preview', {
        csvText: text,
        mapping: overrideMapping,
        defaultCostRatio: costRatio,
      });
      setKagglePreview(res.data);
      setKaggleMapping(res.data.suggestedMapping);
    } catch (err) {
      setKagglePreview(null);
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  const handleKaggleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setKaggleFileName(file.name);
    const text = await file.text();
    setKaggleCsvText(text);
    await runKagglePreview(text);
  };

  const handleLoadSampleKaggle = async () => {
    setKaggleFileName('uci_online_retail_sample.csv');
    setKaggleCsvText(SAMPLE_UCI_ONLINE_RETAIL_CSV);
    await runKagglePreview(SAMPLE_UCI_ONLINE_RETAIL_CSV);
  };

  const handleMappingChange = (key: keyof KaggleColumnMapping, value: string | boolean) => {
    setKaggleMapping((prev) => ({
      ...prev,
      [key]: typeof value === 'boolean' ? value : value || undefined,
    }));
  };

  const handleCommitKaggleImport = async () => {
    if (!kaggleCsvText.trim()) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await api.post<KaggleImportResult>('/data/kaggle-import', {
        csvText: kaggleCsvText,
        mapping: kaggleMapping,
        replaceExisting,
        defaultCostRatio,
      });
      setKaggleImportResult(res.data);
      setFeedback({
        type: 'success',
        text: `Imported ${res.data.importedOrders.toLocaleString()} orders (${res.data.importedLineItems.toLocaleString()} line items) across ${res.data.importedProducts.toLocaleString()} products and ${res.data.importedCustomers.toLocaleString()} customers, and retrained all ML models.`,
      });
      await fetchDbStatus();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  const handleLoadRealDataset = async (ds: RealCatalogDataset) => {
    setLoading(true);
    setLoadingDatasetId(ds.id);
    setFeedback(null);
    setKagglePreview(null);
    try {
      const res = await api.post<{
        dataset: RealCatalogDataset;
        result: KaggleImportResult;
      }>('/data/load-real-dataset', {
        datasetId: ds.id,
        replaceExisting: true,
      });
      setKaggleImportResult(res.data.result);
      setFeedback({
        type: 'success',
        text: `Loaded "${ds.title}": ${res.data.result.importedOrders.toLocaleString()} real orders (${res.data.result.importedLineItems.toLocaleString()} line items), ${res.data.result.importedCustomers.toLocaleString()} customers, and ${res.data.result.importedProducts.toLocaleString()} products into the database and retrained all ML models.`,
      });
      await fetchDbStatus();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
      setLoadingDatasetId(null);
    }
  };

  // Standard Schema Upload handlers
  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setPreview(null);
    setFeedback(null);
  };

  const handleValidatePreview = async () => {
    if (!csvText.trim()) {
      setFeedback({ type: 'error', text: 'Select a CSV file or paste CSV rows first.' });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const res = await api.post<PreviewResult>('/data/upload', {
        dataset,
        csvText,
        mode: 'preview',
      });
      setPreview(res.data);
    } catch (err) {
      setPreview(null);
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  const handleCommitImport = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await api.post<{ importedCount: number; message: string }>('/data/upload', {
        dataset,
        csvText,
        mode: 'commit',
      });
      setFeedback({ type: 'success', text: res.data.message });
      setPreview(null);
      setCsvText('');
      await fetchDbStatus();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadTemplate = (tpl: TemplateInfo) => {
    const blob = new Blob([tpl.csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tpl.dataset}_template.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReseedSynthetic = async () => {
    setLoading(true);
    setFeedback(null);
    setKaggleImportResult(null);
    try {
      const res = await api.post<{ message: string }>('/data/reseed', {});
      setFeedback({ type: 'success', text: res.data.message });
      await fetchDbStatus();
    } catch (err) {
      setFeedback({ type: 'error', text: getErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  const activeTemplate = templates.find((t) => t.dataset === dataset);

  const tableStats = dbStatus
    ? [
        { label: 'Customers', value: dbStatus.tables.customers },
        { label: 'Products', value: dbStatus.tables.products },
        { label: 'Inventory Rows', value: dbStatus.tables.inventory },
        { label: 'Orders', value: dbStatus.tables.transactions },
        { label: 'Line Items', value: dbStatus.tables.transaction_items },
        { label: 'Demand Forecasts', value: dbStatus.tables.demand_forecasts },
        { label: 'Affinity Rules', value: dbStatus.tables.product_affinity_rules },
        { label: 'Recommendations', value: dbStatus.tables.campaign_recommendations },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Data Management &amp; Kaggle Dataset Ingestion
          </h1>
          <p className="text-sm text-slate-500">
            Import real-world Kaggle retail CSVs directly into the relational database and retrain segmentation, demand forecasting, affinity, and promotion models.
          </p>
        </div>
        <button
          type="button"
          onClick={handleReseedSynthetic}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap disabled:opacity-60"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Synthetic Demo Dataset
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

      {/* Live Database Inspector & Provenance */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Live Relational Database Inspector
              </h2>
              <p className="text-xs text-slate-500">
                {dbStatus
                  ? `${dbStatus.databaseEngine} · Provenance: ${dbStatus.mode} (${dbStatus.realCount.toLocaleString()} real records · ${dbStatus.syntheticCount.toLocaleString()} synthetic records)`
                  : 'Checking database tables...'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchDbStatus}
            disabled={statusLoading}
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${statusLoading ? 'animate-spin' : ''}`} />
            Refresh Counts
          </button>
        </div>

        {dbStatus && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {tableStats.map((stat) => (
              <div key={stat.label} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
                <div className="text-[11px] text-slate-500 truncate">{stat.label}</div>
                <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {stat.value.toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Mode Selector */}
      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
        <button
          type="button"
          onClick={() => {
            setActiveTab('kaggle');
            setFeedback(null);
          }}
          className={`inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'kaggle'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          Kaggle Dataset Importer (Auto-Mapper)
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('standard');
            setFeedback(null);
          }}
          className={`inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
            activeTab === 'standard'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Upload className="h-3.5 w-3.5" />
          Standard Schema CSV Upload
        </button>
      </div>

      {activeTab === 'kaggle' ? (
        <div className="space-y-6">
          {/* Built-in Real Retail Datasets */}
          {realCatalog.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Built-In Real Retail Datasets (One-Click Database Switch)
                </h2>
                <p className="text-xs text-slate-500">
                  Load verified UCI &amp; Kaggle retail benchmarks directly into SQLite and retrain segmentation, demand forecasting, Apriori basket rules, and promotion optimization.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {realCatalog.map((ds) => (
                  <div
                    key={ds.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                  >
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-indigo-700">
                        {ds.sourceLabel}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{ds.title}</h3>
                      <p className="text-xs leading-relaxed text-slate-600">{ds.description}</p>
                      <div className="pt-1 text-[11px] text-slate-500">
                        {ds.highlights.join(' · ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!ds.available || loading}
                      onClick={() => handleLoadRealDataset(ds)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 whitespace-nowrap"
                    >
                      <Database className="h-3.5 w-3.5" />
                      {loadingDatasetId === ds.id
                        ? 'Loading & Retraining ML...'
                        : `Load ${ds.approximateRows.toLocaleString()} Rows & Retrain`}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Kaggle File Picker & Supported Formats */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Upload Real Kaggle Retail CSV
                </h2>
                <p className="text-xs text-slate-500">
                  Auto-detects UCI / Kaggle Online Retail, Sample Superstore, Retail Store Inventory, or custom order-line retail CSVs (up to 25,000 rows per import).
                </p>
              </div>
              <button
                type="button"
                onClick={handleLoadSampleKaggle}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Try Sample UCI Online Retail CSV
              </button>
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-8 text-center hover:border-indigo-400 hover:bg-indigo-50/30">
              <Upload className="h-6 w-6 text-indigo-600" />
              <span className="mt-2 text-xs font-semibold text-slate-800">
                {kaggleFileName
                  ? `Selected: ${kaggleFileName}`
                  : 'Choose a Kaggle .csv dataset file from your computer'}
              </span>
              <span className="mt-1 text-[11px] text-slate-500">
                Supports InvoiceNo / StockCode / UnitPrice, Order ID / Sales / Profit, or custom CSV headers
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleKaggleFileChange}
                className="hidden"
              />
            </label>
          </div>

          {/* Auto-Detected Schema, Column Mapping & Preview */}
          {kagglePreview && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
              <div className="flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-xs font-medium text-indigo-600">
                    Detected Schema · {kagglePreview.detectedPreset}
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Column Mapping &amp; Validation Summary
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => runKagglePreview(kaggleCsvText, kaggleMapping, defaultCostRatio)}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Re-Analyze Mapping
                </button>
              </div>

              {/* Parsed Stats */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 text-xs tabular-nums">
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-slate-500">Total Rows</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    {kagglePreview.totalRows.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg bg-emerald-50 p-3">
                  <div className="text-emerald-700">Valid Line Items</div>
                  <div className="mt-1 text-base font-bold text-emerald-800">
                    {kagglePreview.validRows.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg bg-amber-50 p-3">
                  <div className="text-amber-700">Skipped / Cancelled</div>
                  <div className="mt-1 text-base font-bold text-amber-800">
                    {kagglePreview.skippedCancelledOrInvalid.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-slate-500">Unique Orders</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    {kagglePreview.uniqueOrders.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-slate-500">Unique Customers</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    {kagglePreview.uniqueCustomers.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-slate-500">Unique Products</div>
                  <div className="mt-1 text-base font-bold text-slate-900">
                    {kagglePreview.uniqueProducts.toLocaleString()}
                  </div>
                </div>
              </div>

              {kagglePreview.dateRange.min && (
                <div className="text-xs text-slate-500 tabular-nums">
                  Parsed transaction window: <span className="font-medium text-slate-700">{kagglePreview.dateRange.min}</span> to{' '}
                  <span className="font-medium text-slate-700">{kagglePreview.dateRange.max}</span>
                </div>
              )}

              {/* Column Mapping Grid */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {MAPPING_FIELDS.map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label className="block text-[11px] font-medium text-slate-700">
                      {field.label} {field.required ? '*' : ''}
                    </label>
                    <select
                      value={String(kaggleMapping[field.key] ?? '')}
                      onChange={(e) => handleMappingChange(field.key, e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="">-- Not Mapped --</option>
                      {kagglePreview.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {/* Cost & Replacement Options */}
              <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-2.5">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800">
                    <input
                      type="checkbox"
                      checked={Boolean(kaggleMapping.priceIsLineTotal)}
                      onChange={(e) => handleMappingChange('priceIsLineTotal', e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Mapped price column represents total line sales (e.g., Superstore Sales = Unit Price × Quantity)
                  </label>

                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800">
                    <input
                      type="checkbox"
                      checked={replaceExisting}
                      onChange={(e) => setReplaceExisting(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Replace synthetic demo data with this Kaggle dataset (recommended for clean real analytics)
                  </label>
                </div>

                <div className="shrink-0 space-y-1">
                  <label className="block text-[11px] font-medium text-slate-700">
                    Fallback Cost Ratio (when Cost/Profit absent): {Math.round(defaultCostRatio * 100)}%
                  </label>
                  <input
                    type="range"
                    min={0.2}
                    max={0.85}
                    step={0.05}
                    value={defaultCostRatio}
                    onChange={(e) => setDefaultCostRatio(Number(e.target.value))}
                    className="w-48 accent-indigo-600"
                  />
                </div>
              </div>

              {/* Sample Parsed Rows */}
              {kagglePreview.sampleParsedRows.length > 0 && (
                <div>
                  <div className="mb-2 text-xs font-semibold text-slate-800">
                    Normalized Database Preview (First {kagglePreview.sampleParsedRows.length} Valid Items)
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Order</th>
                          <th className="px-3 py-2 font-semibold">Date</th>
                          <th className="px-3 py-2 font-semibold">Customer</th>
                          <th className="px-3 py-2 font-semibold">Location</th>
                          <th className="px-3 py-2 font-semibold">SKU</th>
                          <th className="px-3 py-2 font-semibold">Product</th>
                          <th className="px-3 py-2 font-semibold">Category</th>
                          <th className="px-3 py-2 font-semibold text-right">Qty</th>
                          <th className="px-3 py-2 font-semibold text-right">Price</th>
                          <th className="px-3 py-2 font-semibold text-right">Est. Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {kagglePreview.sampleParsedRows.map((row, idx) => (
                          <tr key={`${row.orderId}-${row.sku}-${idx}`}>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-700">{row.orderId}</td>
                            <td className="px-3 py-2 text-slate-600">{row.orderDate}</td>
                            <td className="px-3 py-2 text-slate-700">{row.customerId}</td>
                            <td className="px-3 py-2 text-slate-600">{row.location}</td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-700">{row.sku}</td>
                            <td className="px-3 py-2 text-slate-900 max-w-[200px] truncate">{row.productName}</td>
                            <td className="px-3 py-2 text-slate-600">{row.category}</td>
                            <td className="px-3 py-2 text-right text-slate-800">{row.quantity}</td>
                            <td className="px-3 py-2 text-right text-slate-800">${row.unitPrice.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right text-slate-600">${row.unitCost.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Import Action */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleCommitKaggleImport}
                  disabled={loading || kagglePreview.validRows === 0}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  <Database className="h-3.5 w-3.5" />
                  {loading
                    ? 'Importing & Retraining ML Models...'
                    : `Import ${kagglePreview.validRows.toLocaleString()} Items into Database & Retrain ML`}
                </button>
              </div>
            </div>
          )}

          {/* ML Retraining Result Summary */}
          {kaggleImportResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                Database Updated &amp; ML Pipelines Retrained
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs tabular-nums">
                <div className="rounded-lg bg-white/80 p-3">
                  <div className="text-slate-500">Customer Segments</div>
                  <div className="mt-0.5 text-base font-bold text-slate-900">
                    {kaggleImportResult.mlSummary.segmentsCount}
                  </div>
                </div>
                <div className="rounded-lg bg-white/80 p-3">
                  <div className="text-slate-500">Silhouette Score</div>
                  <div className="mt-0.5 text-base font-bold text-slate-900">
                    {kaggleImportResult.mlSummary.silhouetteScore !== null
                      ? kaggleImportResult.mlSummary.silhouetteScore.toFixed(3)
                      : 'N/A'}
                  </div>
                </div>
                <div className="rounded-lg bg-white/80 p-3">
                  <div className="text-slate-500">Apriori Rules</div>
                  <div className="mt-0.5 text-base font-bold text-slate-900">
                    {kaggleImportResult.mlSummary.affinityRulesCount}
                  </div>
                </div>
                <div className="rounded-lg bg-white/80 p-3">
                  <div className="text-slate-500">Forecasts Trained</div>
                  <div className="mt-0.5 text-base font-bold text-slate-900">
                    {kaggleImportResult.mlSummary.forecastsTrained}
                  </div>
                </div>
                <div className="rounded-lg bg-white/80 p-3">
                  <div className="text-slate-500">AI Recommendations</div>
                  <div className="mt-0.5 text-base font-bold text-slate-900">
                    {kaggleImportResult.mlSummary.recommendationsCount}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Standard Schema Templates */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">
              Standard Normalized CSV Templates
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Download schema-aligned CSV templates for individual entity tables (customers, products, transactions, inventory, or promotions).
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {templates.map((tpl) => (
                <div
                  key={tpl.dataset}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 p-3.5"
                >
                  <div>
                    <div className="text-xs font-semibold capitalize text-slate-900">
                      {tpl.dataset}.csv
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      Columns: {tpl.requiredColumns.join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadTemplate(tpl)}
                    className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Template
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Upload & Validation Workbench */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Upload &amp; Validate CSV</h2>
                {activeTemplate && (
                  <p className="text-xs text-slate-500">
                    Required columns:{' '}
                    <span className="font-mono">{activeTemplate.requiredColumns.join(', ')}</span>
                  </p>
                )}
              </div>

              <select
                value={dataset}
                onChange={(e) => {
                  setDataset(e.target.value as DatasetType);
                  setPreview(null);
                  setFeedback(null);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
              >
                <option value="customers">Customers CSV</option>
                <option value="products">Products CSV</option>
                <option value="transactions">Transactions CSV</option>
                <option value="inventory">Inventory CSV</option>
                <option value="promotions">Promotions CSV</option>
              </select>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  Select CSV File
                </label>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-indigo-400 hover:bg-indigo-50/30">
                  <Upload className="h-6 w-6 text-indigo-600" />
                  <span className="mt-2 text-xs font-medium text-slate-700">
                    Choose a .csv file to parse
                  </span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
                {activeTemplate && (
                  <button
                    type="button"
                    onClick={() => {
                      setCsvText(activeTemplate.csvContent);
                      setPreview(null);
                    }}
                    className="mt-2 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                  >
                    Load sample {dataset} CSV into editor
                  </button>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  CSV Content Preview / Editor
                </label>
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => {
                    setCsvText(e.target.value);
                    setPreview(null);
                  }}
                  placeholder="Paste CSV headers and rows here..."
                  className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={handleValidatePreview}
                disabled={loading}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
              >
                Validate &amp; Preview
              </button>
              {preview && preview.validCount > 0 && (
                <button
                  type="button"
                  onClick={handleCommitImport}
                  disabled={loading}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  Confirm Import ({preview.validCount} valid rows)
                </button>
              )}
            </div>
          </div>

          {/* Validation & Preview Report */}
          {preview && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs tabular-nums">
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="text-slate-500">Total Rows Parsed</div>
                  <div className="mt-1 text-lg font-bold text-slate-900">{preview.totalRows}</div>
                </div>
                <div className="rounded-lg bg-emerald-50 p-3">
                  <div className="text-emerald-700">Valid Rows Ready</div>
                  <div className="mt-1 text-lg font-bold text-emerald-800">{preview.validCount}</div>
                </div>
                <div className="rounded-lg bg-amber-50 p-3">
                  <div className="text-amber-700">Missing Value Rows</div>
                  <div className="mt-1 text-lg font-bold text-amber-800">
                    {preview.missingValueRows}
                  </div>
                </div>
                <div className="rounded-lg bg-red-50 p-3">
                  <div className="text-red-700">Duplicate Keys</div>
                  <div className="mt-1 text-lg font-bold text-red-800">{preview.duplicateCount}</div>
                </div>
              </div>

              {preview.errors.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Validation Warnings ({preview.errors.length})
                  </div>
                  {preview.errors.map((err, i) => (
                    <div key={i}>
                      Row {err.row}: {err.message}
                    </div>
                  ))}
                </div>
              )}

              {preview.previewRows.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        {preview.headers.map((h) => (
                          <th key={h} className="px-3 py-2 font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.previewRows.map((row, idx) => (
                        <tr key={idx}>
                          {preview.headers.map((h) => (
                            <td key={h} className="px-3 py-2 text-slate-700">
                              {row[h]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {preview.validCount > 0 && preview.errors.length === 0 && (
                <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
                  <CheckCircle2 className="h-4 w-4" />
                  All rows passed column, completeness, and uniqueness validation.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
