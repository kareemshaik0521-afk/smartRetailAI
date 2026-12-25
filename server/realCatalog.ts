import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { parseCsv } from './csv.ts';
import {
  detectKagglePresetAndMapping,
  importKaggleDataset,
  type KaggleImportResult,
} from './kaggleImporter.ts';

export interface RealDatasetCatalogItem {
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

const REAL_DATASETS_DIR = path.resolve(process.cwd(), 'datasets', 'real');

export const REAL_DATASET_CATALOG: Array<Omit<RealDatasetCatalogItem, 'available'>> = [
  {
    id: 'uci_online_retail',
    title: 'UCI / Kaggle Online Retail (UK Giftware)',
    sourceLabel: 'UCI Machine Learning Repository · 15,000 Real Transactions',
    description:
      'Authentic multi-item UK & European e-commerce invoices with InvoiceNo, StockCode, Description, Quantity, InvoiceDate, UnitPrice, CustomerID, and Country (including real cancellations cleaned automatically).',
    fileName: 'uci_online_retail.csv',
    approximateRows: 15000,
    defaultCostRatio: 0.55,
    highlights: [
      'Ideal for Apriori Basket Affinity',
      'Real CustomerID RFM Clustering',
      'Multi-country Retail Orders',
    ],
  },
  {
    id: 'kaggle_superstore',
    title: 'Kaggle Sample Superstore (US Retail)',
    sourceLabel: 'Kaggle Superstore Benchmark · 9,994 Real Order Lines',
    description:
      'Complete US retail order ledger with real Order ID, Order Date, Customer, Product Name, Category/Sub-Category, City/Region, Sales, Quantity, Discount, and exact line Profit for true margin optimization.',
    fileName: 'kaggle_superstore.csv',
    approximateRows: 9994,
    defaultCostRatio: 0.62,
    highlights: [
      'Exact Line Profit & Margin Data',
      '790+ Real Repeat Customers',
      'Historical Discount Rates Included',
    ],
  },
  {
    id: 'kaggle_supermarket_sales',
    title: 'Kaggle Supermarket Sales (POS Branches)',
    sourceLabel: 'Kaggle Supermarket POS · 1,000 Real Receipts',
    description:
      'Branch-level POS receipts across Yangon, Mandalay, and Naypyitaw covering 6 retail product lines, payment channels, unit prices, quantities, and customer ratings.',
    fileName: 'kaggle_supermarket_sales.csv',
    approximateRows: 1000,
    defaultCostRatio: 0.72,
    highlights: [
      '6 Supermarket Product Lines',
      'Payment Channel Attribution',
      'Fast 1-Second Full Retraining',
    ],
  },
];

export function listRealDatasetCatalog(): RealDatasetCatalogItem[] {
  return REAL_DATASET_CATALOG.map((item) => {
    const filePath = path.join(REAL_DATASETS_DIR, item.fileName);
    return {
      ...item,
      available: fs.existsSync(filePath),
    };
  });
}

export function loadRealDatasetIntoDb(
  db: DatabaseSync,
  datasetId: string,
  replaceExisting = true
): { dataset: RealDatasetCatalogItem; result: KaggleImportResult } {
  const item = REAL_DATASET_CATALOG.find((d) => d.id === datasetId);
  if (!item) {
    throw new Error(`Unknown real dataset ID: ${datasetId}`);
  }
  const filePath = path.join(REAL_DATASETS_DIR, item.fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Dataset file not found on server: ${item.fileName}`);
  }

  const csvText = fs.readFileSync(filePath, 'utf8');
  const parsed = parseCsv(csvText);
  const { mapping } = detectKagglePresetAndMapping(parsed.headers);

  const result = importKaggleDataset(db, {
    csvText,
    mapping,
    replaceExisting,
    defaultCostRatio: item.defaultCostRatio,
    maxRows: 25000,
  });

  return {
    dataset: { ...item, available: true },
    result,
  };
}
