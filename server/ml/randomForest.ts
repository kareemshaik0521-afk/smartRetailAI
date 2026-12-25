import type { DatabaseSync } from 'node:sqlite';

interface DecisionNode {
  isLeaf: boolean;
  value?: number;
  featureIndex?: number;
  threshold?: number;
  left?: DecisionNode;
  right?: DecisionNode;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function mean(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function varianceSum(arr: number[]): number {
  if (arr.length <= 1) return 0;
  const m = mean(arr);
  let sum = 0;
  for (const v of arr) {
    const d = v - m;
    sum += d * d;
  }
  return sum;
}

function buildRegressionTree(
  X: number[][],
  y: number[],
  indices: number[],
  depth: number,
  maxDepth: number,
  minSamplesSplit: number,
  maxFeatures: number,
  rand: () => number
): DecisionNode {
  const targetValues = indices.map((i) => y[i]);
  const nodeMean = mean(targetValues);

  if (
    depth >= maxDepth ||
    indices.length < minSamplesSplit ||
    varianceSum(targetValues) < 1e-6
  ) {
    return { isLeaf: true, value: nodeMean };
  }

  const numFeatures = X[0].length;
  const featureOrder = Array.from({ length: numFeatures }, (_, i) => i);
  for (let i = featureOrder.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [featureOrder[i], featureOrder[j]] = [featureOrder[j], featureOrder[i]];
  }
  const candidateFeatures = featureOrder.slice(0, maxFeatures);

  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLoss = Infinity;
  let bestLeft: number[] = [];
  let bestRight: number[] = [];

  for (const f of candidateFeatures) {
    const vals = Array.from(new Set(indices.map((i) => X[i][f]))).sort((a, b) => a - b);
    if (vals.length <= 1) continue;

    // Sample up to 12 candidate thresholds for fast training
    const step = Math.max(1, Math.floor(vals.length / 12));
    for (let vIdx = 0; vIdx < vals.length - 1; vIdx += step) {
      const thresh = (vals[vIdx] + vals[vIdx + 1]) / 2;
      const leftIdx: number[] = [];
      const rightIdx: number[] = [];
      for (const idx of indices) {
        if (X[idx][f] <= thresh) leftIdx.push(idx);
        else rightIdx.push(idx);
      }
      if (leftIdx.length < 2 || rightIdx.length < 2) continue;

      const loss =
        varianceSum(leftIdx.map((i) => y[i])) + varianceSum(rightIdx.map((i) => y[i]));
      if (loss < bestLoss) {
        bestLoss = loss;
        bestFeature = f;
        bestThreshold = thresh;
        bestLeft = leftIdx;
        bestRight = rightIdx;
      }
    }
  }

  if (bestFeature === -1) {
    return { isLeaf: true, value: nodeMean };
  }

  return {
    isLeaf: false,
    featureIndex: bestFeature,
    threshold: bestThreshold,
    left: buildRegressionTree(
      X,
      y,
      bestLeft,
      depth + 1,
      maxDepth,
      minSamplesSplit,
      maxFeatures,
      rand
    ),
    right: buildRegressionTree(
      X,
      y,
      bestRight,
      depth + 1,
      maxDepth,
      minSamplesSplit,
      maxFeatures,
      rand
    ),
  };
}

function predictTree(node: DecisionNode, x: number[]): number {
  if (node.isLeaf || node.featureIndex === undefined || node.threshold === undefined) {
    return node.value ?? 0;
  }
  return x[node.featureIndex] <= node.threshold
    ? predictTree(node.left!, x)
    : predictTree(node.right!, x);
}

class RandomForestRegressor {
  private trees: DecisionNode[] = [];
  private numTrees: number;
  private maxDepth: number;
  private minSamplesSplit: number;

  constructor(numTrees = 24, maxDepth = 6, minSamplesSplit = 4) {
    this.numTrees = numTrees;
    this.maxDepth = maxDepth;
    this.minSamplesSplit = minSamplesSplit;
  }

  fit(X: number[][], y: number[], seed = 101): void {
    const rand = seededRandom(seed);
    const n = X.length;
    const maxFeatures = Math.max(2, Math.floor(Math.sqrt(X[0].length)));
    this.trees = [];

    for (let t = 0; t < this.numTrees; t++) {
      const bootstrap: number[] = [];
      for (let i = 0; i < n; i++) {
        bootstrap.push(Math.floor(rand() * n));
      }
      this.trees.push(
        buildRegressionTree(
          X,
          y,
          bootstrap,
          0,
          this.maxDepth,
          this.minSamplesSplit,
          maxFeatures,
          rand
        )
      );
    }
  }

  predictOne(x: number[]): number {
    if (this.trees.length === 0) return 0;
    const preds = this.trees.map((tree) => predictTree(tree, x));
    return Math.max(0, mean(preds));
  }
}

export interface ForecastPoint {
  date: string;
  actual?: number;
  predicted: number;
}

export interface DemandForecastResult {
  productId: number;
  productName: string;
  sku: string;
  category: string;
  horizonDays: 7 | 30;
  modelType: string;
  mae: number;
  rmse: number;
  r2: number;
  forecastTotalUnits: number;
  availableStock: number;
  shortageRisk: boolean;
  shortageUnits: number;
  excessRisk: boolean;
  insufficientData: boolean;
  warningMessage: string;
  dailyPredictions: ForecastPoint[];
  historicalVsPredicted: ForecastPoint[];
  featureImportanceNote: string;
}

function getSeasonIndex(month: number): number {
  if (month === 12 || month <= 2) return 0; // Winter
  if (month <= 5) return 1; // Spring
  if (month <= 8) return 2; // Summer
  return 3; // Autumn
}

export function runProductDemandForecast(
  db: DatabaseSync,
  productId: number,
  horizonDays: 7 | 30 = 30
): DemandForecastResult {
  const product = db
    .prepare(
      `SELECT p.id, p.sku, p.name, p.selling_price, c.name AS category,
              COALESCE(i.available_stock, 0) AS available_stock,
              COALESCE(i.excess_threshold, 160) AS excess_threshold
       FROM products p
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN inventory i ON i.product_id = p.id
       WHERE p.id = ?`
    )
    .get(productId) as
    | {
        id: number;
        sku: string;
        name: string;
        selling_price: number;
        category: string;
        available_stock: number;
        excess_threshold: number;
      }
    | undefined;

  if (!product) {
    throw new Error(`Product ${productId} not found.`);
  }

  const dailyRows = db
    .prepare(
      `SELECT
         t.transaction_date AS day,
         SUM(ti.quantity) AS units,
         AVG(t.discount_applied_pct) AS avg_discount
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       WHERE ti.product_id = ?
       GROUP BY t.transaction_date
       ORDER BY t.transaction_date ASC`
    )
    .all(productId) as Array<{ day: string; units: number; avg_discount: number }>;

  // Build continuous daily calendar from earliest transaction in DB (or 90 days ago) to latest
  const globalBounds = db
    .prepare(
      `SELECT MIN(transaction_date) AS min_d, MAX(transaction_date) AS max_d FROM transactions`
    )
    .get() as { min_d: string | null; max_d: string | null };

  const activeSaleDays = dailyRows.length;
  const maxDateStr = globalBounds?.max_d ?? new Date().toISOString().slice(0, 10);
  const minDateStr =
    dailyRows[0]?.day ??
    globalBounds?.min_d ??
    new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

  const dayMap = new Map(dailyRows.map((r) => [r.day, r]));
  const startMs = new Date(minDateStr).getTime();
  const endMs = new Date(maxDateStr).getTime();

  const timeline: Array<{ date: string; units: number; promoActive: number }> = [];
  for (let ms = startMs; ms <= endMs; ms += 86400000) {
    const iso = new Date(ms).toISOString().slice(0, 10);
    const rec = dayMap.get(iso);
    timeline.push({
      date: iso,
      units: rec ? rec.units : 0,
      promoActive: rec && rec.avg_discount > 0 ? 1 : 0,
    });
  }

  // Insufficient historical data guard -> explicitly labelled baseline forecast
  if (activeSaleDays < 10 || timeline.length < 21) {
    const totalSold = dailyRows.reduce((s, r) => s + r.units, 0);
    const spanDays = Math.max(1, timeline.length);
    const baselineDaily = Number((totalSold / spanDays).toFixed(2));
    const dailyPredictions: ForecastPoint[] = [];

    for (let d = 1; d <= horizonDays; d++) {
      const nextDate = new Date(endMs + d * 86400000).toISOString().slice(0, 10);
      dailyPredictions.push({
        date: nextDate,
        predicted: baselineDaily,
      });
    }

    const histPoints: ForecastPoint[] = timeline.slice(-30).map((pt) => ({
      date: pt.date,
      actual: pt.units,
      predicted: baselineDaily,
    }));

    const actualSlice = histPoints.map((p) => p.actual ?? 0);
    const absErr = actualSlice.map((a) => Math.abs(a - baselineDaily));
    const sqErr = actualSlice.map((a) => (a - baselineDaily) ** 2);
    const mae = Number(mean(absErr).toFixed(3));
    const rmse = Number(Math.sqrt(mean(sqErr)).toFixed(3));
    const forecastTotalUnits = Number((baselineDaily * horizonDays).toFixed(1));
    const shortageUnits = Math.max(0, Math.round(forecastTotalUnits - product.available_stock));

    const warningMessage = `Insufficient historical sales (${activeSaleDays} active sale days). Using explicitly labelled Moving-Average Baseline instead of Random Forest.`;

    persistForecast(db, {
      productId,
      horizonDays,
      modelType: 'BaselineMovingAverage',
      mae,
      rmse,
      r2: 0,
      forecastTotalUnits,
      dailyPredictions,
      historicalVsPredicted: histPoints,
      insufficientData: true,
      warningMessage,
    });

    return {
      productId,
      productName: product.name,
      sku: product.sku,
      category: product.category,
      horizonDays,
      modelType: 'BaselineMovingAverage',
      mae,
      rmse,
      r2: 0,
      forecastTotalUnits,
      availableStock: product.available_stock,
      shortageRisk: forecastTotalUnits > product.available_stock,
      shortageUnits,
      excessRisk: product.available_stock > Math.max(product.excess_threshold, forecastTotalUnits * 2.5),
      insufficientData: true,
      warningMessage,
      dailyPredictions,
      historicalVsPredicted: histPoints,
      featureImportanceNote: 'Fallback baseline used due to sparse product history (< 10 active days).',
    };
  }

  // Feature engineering from chronological timeline (starting at index 7 for lags)
  const samples: Array<{ date: string; features: number[]; target: number }> = [];
  for (let i = 7; i < timeline.length; i++) {
    const dt = new Date(timeline[i].date);
    const dow = dt.getUTCDay();
    const month = dt.getUTCMonth() + 1;
    const season = getSeasonIndex(month);
    const lag1 = timeline[i - 1].units;
    const lag7 = timeline[i - 7].units;
    const rolling7 =
      timeline.slice(i - 7, i).reduce((sum, r) => sum + r.units, 0) / 7;
    const rolling14 =
      i >= 14
        ? timeline.slice(i - 14, i).reduce((sum, r) => sum + r.units, 0) / 14
        : rolling7;

    samples.push({
      date: timeline[i].date,
      features: [
        product.selling_price,
        dow,
        month,
        season,
        timeline[i].promoActive,
        lag1,
        lag7,
        rolling7,
        rolling14,
      ],
      target: timeline[i].units,
    });
  }

  // Strict chronological 80/20 train/test split (no future leakage)
  const splitIdx = Math.max(10, Math.floor(samples.length * 0.8));
  const trainSamples = samples.slice(0, splitIdx);
  const testSamples = samples.slice(splitIdx);

  const rf = new RandomForestRegressor(28, 6, 3);
  rf.fit(
    trainSamples.map((s) => s.features),
    trainSamples.map((s) => s.target),
    productId * 31 + horizonDays
  );

  const testActuals = testSamples.map((s) => s.target);
  const testPreds = testSamples.map((s) => Number(rf.predictOne(s.features).toFixed(2)));

  const absErrors = testActuals.map((a, idx) => Math.abs(a - testPreds[idx]));
  const sqErrors = testActuals.map((a, idx) => (a - testPreds[idx]) ** 2);
  const mae = Number(mean(absErrors).toFixed(3));
  const rmse = Number(Math.sqrt(mean(sqErrors)).toFixed(3));

  const actualMean = mean(testActuals);
  const ssTot = testActuals.reduce((s, a) => s + (a - actualMean) ** 2, 0);
  const ssRes = sqErrors.reduce((s, e) => s + e, 0);
  const rawR2 = ssTot > 1e-6 ? 1 - ssRes / ssTot : 0;
  const r2 = Number(Math.max(-1, Math.min(0.99, rawR2)).toFixed(3));

  // Retrain on full chronological history before forecasting future horizon
  const fullRf = new RandomForestRegressor(28, 6, 3);
  fullRf.fit(
    samples.map((s) => s.features),
    samples.map((s) => s.target),
    productId * 37 + horizonDays
  );

  // Autoregressive future predictions
  const extendedUnits = timeline.map((t) => t.units);
  const dailyPredictions: ForecastPoint[] = [];

  for (let d = 1; d <= horizonDays; d++) {
    const nextMs = endMs + d * 86400000;
    const dt = new Date(nextMs);
    const iso = dt.toISOString().slice(0, 10);
    const dow = dt.getUTCDay();
    const month = dt.getUTCMonth() + 1;
    const season = getSeasonIndex(month);
    const len = extendedUnits.length;
    const lag1 = extendedUnits[len - 1];
    const lag7 = extendedUnits[len - 7];
    const rolling7 = extendedUnits.slice(len - 7).reduce((a, b) => a + b, 0) / 7;
    const rolling14 = extendedUnits.slice(Math.max(0, len - 14)).reduce((a, b) => a + b, 0) / Math.min(14, len);

    const pred = Number(
      fullRf
        .predictOne([
          product.selling_price,
          dow,
          month,
          season,
          0,
          lag1,
          lag7,
          rolling7,
          rolling14,
        ])
        .toFixed(2)
    );

    extendedUnits.push(pred);
    dailyPredictions.push({
      date: iso,
      predicted: pred,
    });
  }

  const historicalVsPredicted: ForecastPoint[] = testSamples.map((s, idx) => ({
    date: s.date,
    actual: s.target,
    predicted: testPreds[idx],
  }));

  const forecastTotalUnits = Number(
    dailyPredictions.reduce((sum, p) => sum + p.predicted, 0).toFixed(1)
  );
  const shortageUnits = Math.max(0, Math.round(forecastTotalUnits - product.available_stock));

  let warningMessage = '';
  if (r2 < 0.15) {
    warningMessage =
      'Demand exhibits high daily variance (low R² on held-out test window); interpret point estimates alongside confidence bounds.';
  }

  persistForecast(db, {
    productId,
    horizonDays,
    modelType: 'RandomForestRegressor',
    mae,
    rmse,
    r2,
    forecastTotalUnits,
    dailyPredictions,
    historicalVsPredicted,
    insufficientData: false,
    warningMessage,
  });

  return {
    productId,
    productName: product.name,
    sku: product.sku,
    category: product.category,
    horizonDays,
    modelType: 'RandomForestRegressor',
    mae,
    rmse,
    r2,
    forecastTotalUnits,
    availableStock: product.available_stock,
    shortageRisk: forecastTotalUnits > product.available_stock,
    shortageUnits,
    excessRisk: product.available_stock > Math.max(product.excess_threshold, forecastTotalUnits * 2.5),
    insufficientData: false,
    warningMessage,
    dailyPredictions,
    historicalVsPredicted,
    featureImportanceNote:
      'Trained on chronological 80/20 split using selling price, day of week, month, season, promo activity, 1-day/7-day lags, and 7-day/14-day rolling demand.',
  };
}

function persistForecast(
  db: DatabaseSync,
  data: {
    productId: number;
    horizonDays: 7 | 30;
    modelType: string;
    mae: number;
    rmse: number;
    r2: number;
    forecastTotalUnits: number;
    dailyPredictions: ForecastPoint[];
    historicalVsPredicted: ForecastPoint[];
    insufficientData: boolean;
    warningMessage: string;
  }
): void {
  db.prepare(
    `DELETE FROM demand_forecasts WHERE product_id = ? AND horizon_days = ?`
  ).run(data.productId, data.horizonDays);

  db.prepare(
    `INSERT INTO demand_forecasts (
      product_id, horizon_days, model_type, mae, rmse, r2,
      forecast_total_units, daily_predictions_json, historical_vs_predicted_json,
      insufficient_data, warning_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    data.productId,
    data.horizonDays,
    data.modelType,
    data.mae,
    data.rmse,
    data.r2,
    data.forecastTotalUnits,
    JSON.stringify(data.dailyPredictions),
    JSON.stringify(data.historicalVsPredicted),
    data.insufficientData ? 1 : 0,
    data.warningMessage
  );
}
