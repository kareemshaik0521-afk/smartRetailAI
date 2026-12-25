import type { DatabaseSync } from 'node:sqlite';

export interface CustomerFeatureVector {
  customerId: number;
  recencyDays: number;
  purchaseFrequency: number;
  totalSpending: number;
  avgOrderValue: number;
  categoryAffinityShare: number;
  discountUsageRate: number;
}

export interface ClusterSummary {
  clusterIndex: number;
  name: string;
  description: string;
  customerCount: number;
  avgRecency: number;
  avgFrequency: number;
  avgMonetary: number;
  avgOrderValue: number;
  avgDiscountRate: number;
  silhouetteScore: number;
}

export interface SegmentationResult {
  k: number;
  silhouetteScore: number;
  totalCustomers: number;
  clusters: ClusterSummary[];
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function euclideanDistanceSq(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return sum;
}

function refreshCustomerMetricsFromTransactions(db: DatabaseSync): void {
  const customers = db.prepare(`SELECT id, preferred_category FROM customers`).all() as Array<{
    id: number;
    preferred_category: string;
  }>;

  const latestTxRow = db
    .prepare(`SELECT MAX(transaction_date) AS max_date FROM transactions`)
    .get() as { max_date: string | null };
  const refDateMs = latestTxRow?.max_date
    ? new Date(latestTxRow.max_date).getTime()
    : Date.now();

  const txStatsStmt = db.prepare(`
    SELECT
      COUNT(*) AS tx_count,
      COALESCE(SUM(total_amount), 0) AS total_spent,
      COALESCE(AVG(total_amount), 0) AS avg_order,
      COALESCE(AVG(CASE WHEN discount_applied_pct > 0 THEN 1.0 ELSE 0.0 END), 0) AS discount_rate,
      MAX(transaction_date) AS last_date,
      MIN(transaction_date) AS first_date
    FROM transactions
    WHERE customer_id = ?
  `);

  const topCatStmt = db.prepare(`
    SELECT c.name AS category_name, SUM(ti.quantity) AS units
    FROM transaction_items ti
    JOIN transactions t ON t.id = ti.transaction_id
    JOIN products p ON p.id = ti.product_id
    JOIN categories c ON c.id = p.category_id
    WHERE t.customer_id = ?
    GROUP BY c.name
    ORDER BY units DESC
    LIMIT 1
  `);

  const updateCustomerStmt = db.prepare(`
    UPDATE customers
    SET
      recency_days = ?,
      purchase_frequency = ?,
      total_spending = ?,
      avg_order_value = ?,
      discount_usage_rate = ?,
      total_purchases = ?,
      last_purchase_date = ?,
      preferred_category = ?
    WHERE id = ?
  `);

  db.exec('BEGIN');
  try {
    for (const c of customers) {
      const st = txStatsStmt.get(c.id) as {
        tx_count: number;
        total_spent: number;
        avg_order: number;
        discount_rate: number;
        last_date: string | null;
        first_date: string | null;
      };

      if (st.tx_count > 0 && st.last_date) {
        const lastMs = new Date(st.last_date).getTime();
        const firstMs = st.first_date ? new Date(st.first_date).getTime() : lastMs;
        const recencyDays = Math.max(
          0,
          Math.round((refDateMs - lastMs) / (1000 * 60 * 60 * 24))
        );
        const spanMonths = Math.max(1, (refDateMs - firstMs) / (1000 * 60 * 60 * 24 * 30));
        const freqPerMonth = Number((st.tx_count / spanMonths).toFixed(2));
        const topCat = topCatStmt.get(c.id) as { category_name: string } | undefined;

        updateCustomerStmt.run(
          recencyDays,
          freqPerMonth,
          Number(st.total_spent.toFixed(2)),
          Number(st.avg_order.toFixed(2)),
          Number(st.discount_rate.toFixed(3)),
          st.tx_count,
          st.last_date,
          topCat?.category_name ?? c.preferred_category,
          c.id
        );
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function runKMeansCustomerSegmentation(db: DatabaseSync, k = 4): SegmentationResult {
  refreshCustomerMetricsFromTransactions(db);

  const rawCustomers = db
    .prepare(
      `SELECT
        c.id,
        c.recency_days,
        c.purchase_frequency,
        c.total_spending,
        c.avg_order_value,
        c.discount_usage_rate,
        c.total_purchases
      FROM customers c
      ORDER BY c.id ASC`
    )
    .all() as Array<{
    id: number;
    recency_days: number;
    purchase_frequency: number;
    total_spending: number;
    avg_order_value: number;
    discount_usage_rate: number;
    total_purchases: number;
  }>;

  if (rawCustomers.length < k) {
    throw new Error(`At least ${k} customers are required for K-Means clustering.`);
  }

  const catShareStmt = db.prepare(`
    SELECT
      MAX(cat_units) * 1.0 / MAX(1, SUM(cat_units)) AS top_share
    FROM (
      SELECT SUM(ti.quantity) AS cat_units
      FROM transaction_items ti
      JOIN transactions t ON t.id = ti.transaction_id
      JOIN products p ON p.id = ti.product_id
      WHERE t.customer_id = ?
      GROUP BY p.category_id
    )
  `);

  const vectors: CustomerFeatureVector[] = rawCustomers.map((c) => {
    const shareRow = catShareStmt.get(c.id) as { top_share: number | null } | undefined;
    return {
      customerId: c.id,
      recencyDays: c.recency_days,
      purchaseFrequency: c.purchase_frequency,
      totalSpending: c.total_spending,
      avgOrderValue: c.avg_order_value,
      categoryAffinityShare: shareRow?.top_share ?? 0.5,
      discountUsageRate: c.discount_usage_rate,
    };
  });

  // Convert to 6D numeric matrix and apply z-score standardization
  const matrix = vectors.map((v) => [
    v.recencyDays,
    v.purchaseFrequency,
    v.totalSpending,
    v.avgOrderValue,
    v.categoryAffinityShare,
    v.discountUsageRate,
  ]);

  const dims = 6;
  const n = matrix.length;
  const means = new Array<number>(dims).fill(0);
  const stds = new Array<number>(dims).fill(0);

  for (let i = 0; i < n; i++) {
    for (let d = 0; d < dims; d++) {
      means[d] += matrix[i][d];
    }
  }
  for (let d = 0; d < dims; d++) {
    means[d] /= n;
  }
  for (let i = 0; i < n; i++) {
    for (let d = 0; d < dims; d++) {
      const diff = matrix[i][d] - means[d];
      stds[d] += diff * diff;
    }
  }
  for (let d = 0; d < dims; d++) {
    stds[d] = Math.sqrt(stds[d] / n) || 1;
  }

  const scaled = matrix.map((row) => row.map((val, d) => (val - means[d]) / stds[d]));

  // K-Means++ initialization
  const rand = seededRandom(42);
  const centroids: number[][] = [];
  const firstIdx = Math.floor(rand() * n);
  centroids.push([...scaled[firstIdx]]);

  while (centroids.length < k) {
    const dists = scaled.map((pt) => {
      let minD = Infinity;
      for (const c of centroids) {
        const d = euclideanDistanceSq(pt, c);
        if (d < minD) minD = d;
      }
      return minD;
    });
    const totalDist = dists.reduce((acc, v) => acc + v, 0);
    let r = rand() * totalDist;
    let chosen = 0;
    for (let i = 0; i < n; i++) {
      r -= dists[i];
      if (r <= 0) {
        chosen = i;
        break;
      }
    }
    centroids.push([...scaled[chosen]]);
  }

  const assignments = new Array<number>(n).fill(0);
  for (let iter = 0; iter < 100; iter++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      let bestCluster = 0;
      let bestDist = Infinity;
      for (let c = 0; c < k; c++) {
        const dist = euclideanDistanceSq(scaled[i], centroids[c]);
        if (dist < bestDist) {
          bestDist = dist;
          bestCluster = c;
        }
      }
      if (assignments[i] !== bestCluster) {
        assignments[i] = bestCluster;
        changed = true;
      }
    }

    const sums = Array.from({ length: k }, () => new Array<number>(dims).fill(0));
    const counts = new Array<number>(k).fill(0);
    for (let i = 0; i < n; i++) {
      const cl = assignments[i];
      counts[cl]++;
      for (let d = 0; d < dims; d++) {
        sums[cl][d] += scaled[i][d];
      }
    }

    for (let c = 0; c < k; c++) {
      if (counts[c] > 0) {
        for (let d = 0; d < dims; d++) {
          centroids[c][d] = sums[c][d] / counts[c];
        }
      }
    }

    if (!changed) break;
  }

  // Compute Silhouette Score (sampled up to 500 points for O(1) responsiveness on large Kaggle sets)
  const sampleStep = Math.max(1, Math.floor(n / 500));
  const sampleIndices: number[] = [];
  for (let i = 0; i < n; i += sampleStep) {
    sampleIndices.push(i);
  }

  let silhouetteSum = 0;
  for (const i of sampleIndices) {
    const ownCluster = assignments[i];
    let intraSum = 0;
    let intraCount = 0;
    const interSums = new Array<number>(k).fill(0);
    const interCounts = new Array<number>(k).fill(0);

    for (const j of sampleIndices) {
      if (i === j) continue;
      const dist = Math.sqrt(euclideanDistanceSq(scaled[i], scaled[j]));
      const clJ = assignments[j];
      if (clJ === ownCluster) {
        intraSum += dist;
        intraCount++;
      } else {
        interSums[clJ] += dist;
        interCounts[clJ]++;
      }
    }

    const a = intraCount > 0 ? intraSum / intraCount : 0;
    let b = Infinity;
    for (let c = 0; c < k; c++) {
      if (c !== ownCluster && interCounts[c] > 0) {
        const meanDist = interSums[c] / interCounts[c];
        if (meanDist < b) b = meanDist;
      }
    }
    if (!Number.isFinite(b)) b = 0;
    const s = Math.max(a, b) > 0 ? (b - a) / Math.max(a, b) : 0;
    silhouetteSum += s;
  }
  const silhouetteScore = Number((silhouetteSum / Math.max(1, sampleIndices.length)).toFixed(4));

  // Aggregate unscaled centroid characteristics for dynamic semantic labeling
  const rawStats = Array.from({ length: k }, (_, idx) => {
    const members = vectors.filter((_, i) => assignments[i] === idx);
    const count = members.length || 1;
    return {
      clusterIndex: idx,
      customerCount: members.length,
      avgRecency: members.reduce((s, m) => s + m.recencyDays, 0) / count,
      avgFrequency: members.reduce((s, m) => s + m.purchaseFrequency, 0) / count,
      avgMonetary: members.reduce((s, m) => s + m.totalSpending, 0) / count,
      avgOrderValue: members.reduce((s, m) => s + m.avgOrderValue, 0) / count,
      avgDiscountRate: members.reduce((s, m) => s + m.discountUsageRate, 0) / count,
    };
  });

  // Assign understandable business segment names dynamically from cluster centroids
  const assignedNames = new Map<number, { name: string; description: string }>();
  const remaining = new Set(rawStats.map((s) => s.clusterIndex));

  // 1. Inactive Customers: highest average recency (longest since last purchase)
  const inactive = [...rawStats]
    .filter((s) => remaining.has(s.clusterIndex))
    .sort((a, b) => b.avgRecency - a.avgRecency)[0];
  if (inactive) {
    remaining.delete(inactive.clusterIndex);
    assignedNames.set(inactive.clusterIndex, {
      name: 'Inactive Customers',
      description:
        'High recency and lapsed order cadence; responsive to targeted re-engagement discounts on preferred categories.',
    });
  }

  // 2. Premium Customers: highest monetary value & average order value among remaining
  const premium = [...rawStats]
    .filter((s) => remaining.has(s.clusterIndex))
    .sort((a, b) => b.avgMonetary + b.avgOrderValue * 2 - (a.avgMonetary + a.avgOrderValue * 2))[0];
  if (premium) {
    remaining.delete(premium.clusterIndex);
    assignedNames.set(premium.clusterIndex, {
      name: 'Premium Customers',
      description:
        'Highest lifetime spend and average order value with low discount reliance; prioritize bundle value over deep markdowns.',
    });
  }

  // 3. Budget Shoppers: highest discount usage rate among remaining
  const budget = [...rawStats]
    .filter((s) => remaining.has(s.clusterIndex))
    .sort((a, b) => b.avgDiscountRate - a.avgDiscountRate)[0];
  if (budget) {
    remaining.delete(budget.clusterIndex);
    assignedNames.set(budget.clusterIndex, {
      name: 'Budget Shoppers',
      description:
        'Price-sensitive buyers with high promotional elasticity; ideal target for clearing excess stock with 15%–25% offers.',
    });
  }

  // 4. Frequent Buyers: remaining high-frequency repeat buyers
  for (const idx of remaining) {
    assignedNames.set(idx, {
      name: 'Frequent Buyers',
      description:
        'Consistent repeat purchasers with low recency; respond well to cross-sell recommendations and modest loyalty incentives.',
    });
  }

  const summaries: ClusterSummary[] = rawStats.map((st) => {
    const meta = assignedNames.get(st.clusterIndex)!;
    return {
      clusterIndex: st.clusterIndex,
      name: meta.name,
      description: meta.description,
      customerCount: st.customerCount,
      avgRecency: Number(st.avgRecency.toFixed(1)),
      avgFrequency: Number(st.avgFrequency.toFixed(2)),
      avgMonetary: Number(st.avgMonetary.toFixed(2)),
      avgOrderValue: Number(st.avgOrderValue.toFixed(2)),
      avgDiscountRate: Number((st.avgDiscountRate * 100).toFixed(1)),
      silhouetteScore,
    };
  });

  // Persist discovered clusters and assign customers in SQLite
  db.exec('BEGIN');
  try {
    db.prepare(`UPDATE customers SET segment_id = NULL`).run();
    db.prepare(`DELETE FROM customer_segments`).run();

    const insertSeg = db.prepare(`
      INSERT INTO customer_segments (
        name, description, cluster_index, avg_recency, avg_frequency,
        avg_monetary, avg_order_value, avg_discount_rate, silhouette_score,
        customer_count, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `);

    const clusterToDbId = new Map<number, number>();
    for (const s of summaries) {
      const info = insertSeg.run(
        s.name,
        s.description,
        s.clusterIndex,
        s.avgRecency,
        s.avgFrequency,
        s.avgMonetary,
        s.avgOrderValue,
        s.avgDiscountRate,
        s.silhouetteScore,
        s.customerCount
      );
      clusterToDbId.set(s.clusterIndex, Number(info.lastInsertRowid));
    }

    const updateCustSeg = db.prepare(`UPDATE customers SET segment_id = ? WHERE id = ?`);
    for (let i = 0; i < n; i++) {
      const segId = clusterToDbId.get(assignments[i]) ?? null;
      updateCustSeg.run(segId, vectors[i].customerId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    k,
    silhouetteScore,
    totalCustomers: n,
    clusters: summaries.sort((a, b) => b.avgMonetary - a.avgMonetary),
  };
}
