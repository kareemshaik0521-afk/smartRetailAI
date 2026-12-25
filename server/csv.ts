export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
}

export function parseCsv(content: string): ParsedCsv {
  const lines: string[][] = [];
  let currentField = '';
  let currentRow: string[] = [];
  let inQuotes = false;

  const clean = content.replace(/^\uFEFF/, '');

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentField.trim());
        currentField = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentField.trim());
        if (currentRow.some((cell) => cell !== '')) {
          lines.push(currentRow);
        }
        currentRow = [];
        currentField = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentField.trim());
        if (currentRow.some((cell) => cell !== '')) {
          lines.push(currentRow);
        }
        currentRow = [];
        currentField = '';
      } else {
        currentField += ch;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell !== '')) {
      lines.push(currentRow);
    }
  }

  if (lines.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = lines[0].map((h) => h.trim());
  const rows: Record<string, string>[] = [];

  for (let r = 1; r < lines.length; r++) {
    const rowArr = lines[r];
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = (rowArr[c] ?? '').trim();
    }
    rows.push(obj);
  }

  return { headers, rows };
}

export function serializeCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const escapeCell = (val: unknown): string => {
    const str = val === null || val === undefined ? '' : String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => headers.map((h) => escapeCell(row[h])).join(',')),
  ];
  return lines.join('\n');
}

export const CSV_SCHEMAS: Record<
  'customers' | 'products' | 'transactions' | 'inventory' | 'promotions',
  {
    requiredColumns: string[];
    uniqueKey: string;
    sampleRows: Array<Record<string, string | number>>;
  }
> = {
  customers: {
    requiredColumns: ['external_id', 'name', 'email', 'location', 'preferred_category'],
    uniqueKey: 'external_id',
    sampleRows: [
      {
        external_id: 'CUST-1001',
        name: 'Elena Rostova',
        email: 'elena.rostova@example.com',
        location: 'Seattle, WA',
        preferred_category: 'Electronics',
      },
      {
        external_id: 'CUST-1002',
        name: 'Marcus Vance',
        email: 'marcus.vance@example.com',
        location: 'Austin, TX',
        preferred_category: 'Footwear',
      },
    ],
  },
  products: {
    requiredColumns: ['sku', 'name', 'category', 'selling_price', 'cost_price', 'status'],
    uniqueKey: 'sku',
    sampleRows: [
      {
        sku: 'SKU-ELEC-901',
        name: 'Studio Monitor Headphones',
        category: 'Electronics',
        selling_price: 199.0,
        cost_price: 96.0,
        status: 'Active',
      },
      {
        sku: 'SKU-ACC-902',
        name: 'Minimalist Leather Tote',
        category: 'Accessories',
        selling_price: 145.0,
        cost_price: 62.0,
        status: 'Active',
      },
    ],
  },
  transactions: {
    requiredColumns: [
      'external_id',
      'customer_external_id',
      'product_sku',
      'quantity',
      'transaction_date',
      'discount_applied_pct',
      'channel',
    ],
    uniqueKey: 'external_id',
    sampleRows: [
      {
        external_id: 'TX-90001',
        customer_external_id: 'CUST-0001',
        product_sku: 'SKU-EL-001',
        quantity: 1,
        transaction_date: '2026-12-10',
        discount_applied_pct: 0,
        channel: 'Web',
      },
      {
        external_id: 'TX-90002',
        customer_external_id: 'CUST-0002',
        product_sku: 'SKU-FT-001',
        quantity: 2,
        transaction_date: '2026-12-11',
        discount_applied_pct: 10,
        channel: 'Mobile App',
      },
    ],
  },
  inventory: {
    requiredColumns: [
      'product_sku',
      'available_stock',
      'reorder_point',
      'excess_threshold',
      'warehouse_location',
    ],
    uniqueKey: 'product_sku',
    sampleRows: [
      {
        product_sku: 'SKU-EL-001',
        available_stock: 145,
        reorder_point: 30,
        excess_threshold: 180,
        warehouse_location: 'West Coast Hub',
      },
    ],
  },
  promotions: {
    requiredColumns: ['external_id', 'name', 'category', 'discount_pct', 'start_date', 'end_date', 'uplift_pct', 'status'],
    uniqueKey: 'external_id',
    sampleRows: [
      {
        external_id: 'PROMO-901',
        name: 'Winter Accessories Clearance',
        category: 'Accessories',
        discount_pct: 15,
        start_date: '2026-12-01',
        end_date: '2026-12-20',
        uplift_pct: 28,
        status: 'Active',
      },
    ],
  },
};
