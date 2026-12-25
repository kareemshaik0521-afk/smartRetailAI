import type { DatabaseSync } from 'node:sqlite';
import { getEngineSettings, type EngineSettings } from '../db.ts';
import { runProductDemandForecast } from './randomForest.ts';

export interface DiscountSimulation {
  discountPct: number;
  discountedPrice: number;
  profitPerUnit: number;
  marginPct: number;
  estimatedDemandUnits: number;
  expectedRevenue: number;
  expectedGrossProfit: number;
  requiredInventory: number;
  passesMarginConstraint: boolean;
  passesInventoryConstraint: boolean;
  isFeasible: boolean;
  rejectionReason: string | null;
}

export interface RiskIndicators {
  inventoryRisk: 'Low' | 'Medium' | 'High';
  demandRisk: 'Low' | 'Medium' | 'High';
  profitabilityRisk: 'Low' | 'Medium' | 'High';
  customerRelevance: 'Low' | 'Medium' | 'High';
}

export interface GeneratedRecommendation {
  id?: number;
  productId: number;
  productName: string;
  sku: string;
  category: string;
  targetSegment: string;
  recommendedDiscountPct: number;
  promotionScore: number;
  customerPreferenceScore: number;
  demandOpportunityScore: number;
  inventorySuitabilityScore: number;
  profitabilityScore: number;
  availableInventory: number;
  predictedDemand30d: number;
  expectedRevenue: number;
  expectedProfit: number;
  discountSimulations: DiscountSimulation[];
  riskIndicators: RiskIndicators;
  reasons: string[];
  constraintStatus: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'No Suitable Promotion';
  scoreBreakdownExplanation: string;
}

const DISCOUNT_TIERS = [5, 10, 15, 20, 25];

function clamp(val: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, val));
}

function getSegmentElasticity(segmentName: string): number {
  switch (segmentName) {
    case 'Budget Shoppers':
      return 2.1;
    case 'Inactive Customers':
      return 1.85;
    case 'Frequent Buyers':
      return 1.45;
    case 'Premium Customers':
      return 1.15;
    default:
      return 1.5;
  }
}

export function simulateDiscountTier(
  sellingPrice: number,
  costPrice: number,
  predictedDemand30d: number,
  availableStock: number,
  discountPct: number,
  targetSegment: string,
  minProfitMarginPct: number
): DiscountSimulation {
  const discountedPrice = Number((sellingPrice * (1 - discountPct / 100)).toFixed(2));
  const profitPerUnit = Number((discountedPrice - costPrice).toFixed(2));
  const marginPct =
    discountedPrice > 0 ? Number(((profitPerUnit / discountedPrice) * 100).toFixed(2)) : 0;

  const elasticity = getSegmentElasticity(targetSegment);
  const demandMultiplier = 1 + (discountPct / 100) * elasticity;
  const baseline = Math.max(4, predictedDemand30d);
  const estimatedDemandUnits = Math.max(1, Math.round(baseline * demandMultiplier));
  const requiredInventory = estimatedDemandUnits;

  const expectedRevenue = Number((discountedPrice * estimatedDemandUnits).toFixed(2));
  const expectedGrossProfit = Number((profitPerUnit * estimatedDemandUnits).toFixed(2));

  const passesMarginConstraint = marginPct >= minProfitMarginPct && profitPerUnit > 0;
  const passesInventoryConstraint =
    availableStock > 0 && requiredInventory <= availableStock;

  let rejectionReason: string | null = null;
  if (!passesMarginConstraint) {
    rejectionReason = `Margin ${marginPct.toFixed(1)}% falls below minimum ${minProfitMarginPct}% requirement`;
  } else if (!passesInventoryConstraint) {
    rejectionReason = `Required stock (${requiredInventory} units) exceeds available inventory (${availableStock} units)`;
  }

  return {
    discountPct,
    discountedPrice,
    profitPerUnit,
    marginPct,
    estimatedDemandUnits,
    expectedRevenue,
    expectedGrossProfit,
    requiredInventory,
    passesMarginConstraint,
    passesInventoryConstraint,
    isFeasible: passesMarginConstraint && passesInventoryConstraint,
    rejectionReason,
  };
}

export function generatePromotionRecommendations(
  db: DatabaseSync
): GeneratedRecommendation[] {
  const settings: EngineSettings = getEngineSettings(db);

  const products = db
    .prepare(
      `SELECT
         p.id, p.sku, p.name, p.selling_price, p.cost_price, p.profit_margin_pct,
         p.status, c.name AS category,
         COALESCE(i.available_stock, 0) AS available_stock,
         COALESCE(i.reorder_point, ?) AS reorder_point,
         COALESCE(i.excess_threshold, 160) AS excess_threshold
       FROM products p
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN inventory i ON i.product_id = p.id
       WHERE p.status = 'Active'
       ORDER BY (
         COALESCE((SELECT SUM(ti.quantity) FROM transaction_items ti WHERE ti.product_id = p.id), 0)
         + COALESCE(i.available_stock, 0)
       ) DESC
       LIMIT 100`
    )
    .all(settings.lowStockDefaultThreshold) as Array<{
    id: number;
    sku: string;
    name: string;
    selling_price: number;
    cost_price: number;
    profit_margin_pct: number;
    status: string;
    category: string;
    available_stock: number;
    reorder_point: number;
    excess_threshold: number;
  }>;

  // Segment-by-category preference matrix from real transaction_items
  const segCatRows = db
    .prepare(
      `SELECT
         cs.name AS segment_name,
         c.name AS category,
         SUM(ti.quantity) AS units,
         COUNT(DISTINCT t.customer_id) AS buyers,
         AVG(t.discount_applied_pct) AS avg_disc
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       JOIN customers cu ON cu.id = t.customer_id
       JOIN customer_segments cs ON cs.id = cu.segment_id
       JOIN products p ON p.id = ti.product_id
       JOIN categories c ON c.id = p.category_id
       GROUP BY cs.name, c.name`
    )
    .all() as Array<{
    segment_name: string;
    category: string;
    units: number;
    buyers: number;
    avg_disc: number;
  }>;

  const affinityRows = db
    .prepare(
      `SELECT antecedent_product_id, consequent_product_id, lift
       FROM product_affinity_rules`
    )
    .all() as Array<{
    antecedent_product_id: number;
    consequent_product_id: number;
    lift: number;
  }>;

  const promoRows = db
    .prepare(
      `SELECT category, AVG(uplift_pct) AS avg_uplift
       FROM promotions
       GROUP BY category`
    )
    .all() as Array<{ category: string; avg_uplift: number }>;
  const promoUpliftByCategory = new Map(promoRows.map((p) => [p.category, p.avg_uplift]));

  const forecastStmt = db.prepare(
    `SELECT forecast_total_units
     FROM demand_forecasts
     WHERE product_id = ? AND horizon_days = 30
     ORDER BY created_at DESC
     LIMIT 1`
  );

  const histSales30Stmt = db.prepare(
    `SELECT COALESCE(SUM(ti.quantity), 0) AS units
     FROM transaction_items ti
     JOIN transactions t ON t.id = ti.transaction_id
     WHERE ti.product_id = ?
       AND t.transaction_date >= date((SELECT MAX(transaction_date) FROM transactions), '-30 days')`
  );

  const results: GeneratedRecommendation[] = [];

  for (const prod of products) {
    let forecastRow = forecastStmt.get(prod.id) as
      | { forecast_total_units: number }
      | undefined;
    if (!forecastRow) {
      const fc = runProductDemandForecast(db, prod.id, 30);
      forecastRow = { forecast_total_units: fc.forecastTotalUnits };
    }

    const predictedDemand30d = Math.max(1, Number(forecastRow.forecast_total_units.toFixed(1)));
    const hist30Row = histSales30Stmt.get(prod.id) as { units: number };
    const hist30Units = hist30Row?.units ?? 0;

    // 1. Identify best target segment for this product's category & stock situation
    const catSegCandidates = segCatRows.filter((r) => r.category === prod.category);
    const excessRatio = prod.available_stock / Math.max(1, predictedDemand30d);

    let targetSegment = 'Frequent Buyers';
    let segmentAffinityUnits = 0;

    if (catSegCandidates.length > 0) {
      // Score each segment by category engagement + fit for inventory clearance if excess
      const scoredSegs = catSegCandidates.map((cand) => {
        const isExcess =
          prod.available_stock > prod.excess_threshold ||
          excessRatio >= settings.excessStockMultiplier;
        const clearanceBonus =
          isExcess &&
          (cand.segment_name === 'Inactive Customers' || cand.segment_name === 'Budget Shoppers')
            ? 1.45
            : 1.0;
        return {
          segment: cand.segment_name,
          score: cand.units * clearanceBonus + cand.buyers * 1.5,
          units: cand.units,
        };
      });
      scoredSegs.sort((a, b) => b.score - a.score);
      targetSegment = scoredSegs[0].segment;
      segmentAffinityUnits = scoredSegs[0].units;
    }

    // 2. Compute the 4 normalized (0..100) component scores
    const maxCatUnits = Math.max(
      1,
      ...catSegCandidates.map((c) => c.units)
    );
    const hasAffinityLink = affinityRows.some(
      (a) => a.antecedent_product_id === prod.id || a.consequent_product_id === prod.id
    );
    const customerPreferenceScore = Number(
      clamp(
        45 +
          (segmentAffinityUnits / maxCatUnits) * 40 +
          (hasAffinityLink ? 12 : 0)
      ).toFixed(1)
    );

    // Demand Opportunity Score: rewards products where promotions can lift lagging/moderate demand,
    // while penalizing items already selling hot relative to stock (avoiding unnecessary discounts!)
    const stockCoverageDays =
      predictedDemand30d > 0 ? (prod.available_stock / predictedDemand30d) * 30 : 999;
    const promoUpliftBonus = clamp((promoUpliftByCategory.get(prod.category) ?? 20) * 0.6, 0, 20);
    const isStrongOrganicDemand =
      hist30Units >= prod.available_stock * 0.75 || predictedDemand30d >= prod.available_stock * 0.8;

    let demandOpportunityScore = 50;
    if (prod.available_stock === 0 || prod.available_stock < predictedDemand30d) {
      // Insufficient stock: low opportunity for promotion
      demandOpportunityScore = 15;
    } else if (isStrongOrganicDemand && excessRatio < 1.35) {
      // Already selling well with tight stock: avoid unnecessary discount
      demandOpportunityScore = 24;
    } else if (excessRatio >= settings.excessStockMultiplier) {
      // Excess stock & softer demand: strong promotion opportunity
      demandOpportunityScore = clamp(74 + promoUpliftBonus, 0, 98);
    } else {
      demandOpportunityScore = clamp(48 + Math.min(28, (excessRatio - 1) * 18) + promoUpliftBonus * 0.5);
    }
    demandOpportunityScore = Number(demandOpportunityScore.toFixed(1));

    // Inventory Suitability Score: penalizes out-of-stock/low-stock, rewards healthy-to-excess stock
    let inventorySuitabilityScore = 0;
    if (prod.available_stock === 0) {
      inventorySuitabilityScore = 0;
    } else if (prod.available_stock <= prod.reorder_point || prod.available_stock < predictedDemand30d) {
      inventorySuitabilityScore = Number(
        clamp((prod.available_stock / Math.max(1, predictedDemand30d)) * 35, 5, 35).toFixed(1)
      );
    } else if (prod.available_stock >= prod.excess_threshold || excessRatio >= settings.excessStockMultiplier) {
      inventorySuitabilityScore = Number(clamp(82 + Math.min(18, (excessRatio - 2) * 8)).toFixed(1));
    } else {
      inventorySuitabilityScore = Number(clamp(55 + (excessRatio - 1) * 20, 45, 82).toFixed(1));
    }

    // 3. Simulate all 5 discount tiers (5%, 10%, 15%, 20%, 25%)
    const simulations = DISCOUNT_TIERS.map((d) =>
      simulateDiscountTier(
        prod.selling_price,
        prod.cost_price,
        predictedDemand30d,
        prod.available_stock,
        d,
        targetSegment,
        settings.minProfitMarginPct
      )
    );

    const feasibleSims = simulations.filter((s) => s.isFeasible);

    // Business Gate: avoid unnecessary discounts when strong demand already matches/exceeds stock
    const blockedByStrongOrganicDemand =
      isStrongOrganicDemand &&
      prod.available_stock < prod.excess_threshold &&
      excessRatio < 1.4;

    const blockedByInsufficientStock =
      prod.available_stock === 0 ||
      prod.available_stock <= prod.reorder_point ||
      prod.available_stock < predictedDemand30d;

    let chosenSim: DiscountSimulation | null = null;
    if (!blockedByInsufficientStock && !blockedByStrongOrganicDemand && feasibleSims.length > 0) {
      // Pick the feasible discount maximizing expected gross profit (with slight tie-break toward clearing excess stock)
      const isExcess =
        prod.available_stock >= prod.excess_threshold ||
        excessRatio >= settings.excessStockMultiplier;
      chosenSim = [...feasibleSims].sort((a, b) => {
        const scoreA = a.expectedGrossProfit * (isExcess ? 1 + a.discountPct / 200 : 1);
        const scoreB = b.expectedGrossProfit * (isExcess ? 1 + b.discountPct / 200 : 1);
        return scoreB - scoreA;
      })[0];
    }

    const activeMargin = chosenSim ? chosenSim.marginPct : prod.profit_margin_pct;
    const profitabilityScore = Number(
      clamp(((activeMargin - settings.minProfitMarginPct) / 40) * 65 + (chosenSim ? 35 : 10), 0, 100).toFixed(1)
    );

    const promotionScore = Number(
      (
        settings.weightCustomerPreference * customerPreferenceScore +
        settings.weightDemandOpportunity * demandOpportunityScore +
        settings.weightInventorySuitability * inventorySuitabilityScore +
        settings.weightProfitability * profitabilityScore
      ).toFixed(1)
    );

    // Risk indicators
    const riskIndicators: RiskIndicators = {
      inventoryRisk:
        prod.available_stock === 0 || prod.available_stock < predictedDemand30d
          ? 'High'
          : prod.available_stock <= prod.reorder_point * 1.4
          ? 'Medium'
          : 'Low',
      demandRisk:
        predictedDemand30d < 8
          ? 'Medium'
          : blockedByStrongOrganicDemand
          ? 'High'
          : 'Low',
      profitabilityRisk:
        activeMargin < settings.minProfitMarginPct
          ? 'High'
          : activeMargin < settings.minProfitMarginPct + 7
          ? 'Medium'
          : 'Low',
      customerRelevance:
        customerPreferenceScore >= 72
          ? 'High'
          : customerPreferenceScore >= 52
          ? 'Medium'
          : 'Low',
    };

    const reasons: string[] = [];
    let constraintStatus = 'All business constraints satisfied';
    let status: GeneratedRecommendation['status'] = 'Pending';

    if (chosenSim) {
      if (prod.available_stock >= prod.excess_threshold || excessRatio >= settings.excessStockMultiplier) {
        reasons.push(
          `Excess inventory detected (${prod.available_stock} units on hand vs. ${predictedDemand30d} predicted 30-day demand; ~${Math.round(stockCoverageDays)} days of cover).`
        );
      } else {
        reasons.push(
          `Healthy inventory headroom (${prod.available_stock} units available vs. ${chosenSim.requiredInventory} promotional units required).`
        );
      }
      reasons.push(
        `Target segment (${targetSegment}) demonstrates strong category affinity in historical orders.`
      );
      reasons.push(
        `At ${chosenSim.discountPct}% discount ($${chosenSim.discountedPrice.toFixed(2)}), post-discount margin is ${chosenSim.marginPct.toFixed(1)}%, exceeding the ${settings.minProfitMarginPct}% floor.`
      );
      if (hasAffinityLink) {
        reasons.push(`Apriori market-basket rules confirm cross-sell potential with companion SKUs.`);
      }
    } else {
      status = 'No Suitable Promotion';
      constraintStatus = 'No suitable promotion recommended under current business constraints.';
      if (prod.available_stock === 0) {
        reasons.push('Product is currently out of stock (0 units available).');
      } else if (blockedByInsufficientStock) {
        reasons.push(
          `Insufficient stock (${prod.available_stock} units available vs. ${predictedDemand30d} units predicted 30-day demand). Running a discount risks immediate stockout.`
        );
      }
      if (blockedByStrongOrganicDemand) {
        reasons.push(
          `Product already shows strong organic demand (${hist30Units} units sold in last 30 days) relative to stock; discounting would unnecessarily erode margin.`
        );
      }
      if (feasibleSims.length === 0 && !blockedByInsufficientStock) {
        reasons.push(
          `All simulated discount tiers (5%–25%) either violate the ${settings.minProfitMarginPct}% minimum margin or exceed available inventory.`
        );
      }
    }

    const rec: GeneratedRecommendation = {
      productId: prod.id,
      productName: prod.name,
      sku: prod.sku,
      category: prod.category,
      targetSegment,
      recommendedDiscountPct: chosenSim ? chosenSim.discountPct : 0,
      promotionScore,
      customerPreferenceScore,
      demandOpportunityScore,
      inventorySuitabilityScore,
      profitabilityScore,
      availableInventory: prod.available_stock,
      predictedDemand30d,
      expectedRevenue: chosenSim ? chosenSim.expectedRevenue : 0,
      expectedProfit: chosenSim ? chosenSim.expectedGrossProfit : 0,
      discountSimulations: simulations,
      riskIndicators,
      reasons,
      constraintStatus,
      status,
      scoreBreakdownExplanation: `${settings.weightCustomerPreference}×Preference (${customerPreferenceScore}) + ${settings.weightDemandOpportunity}×Demand (${demandOpportunityScore}) + ${settings.weightInventorySuitability}×Inventory (${inventorySuitabilityScore}) + ${settings.weightProfitability}×Profitability (${profitabilityScore}) = ${promotionScore}`,
    };

    results.push(rec);
  }

  // Sort: feasible recommendations ranked by promotionScore desc, then constrained items
  results.sort((a, b) => {
    if (a.status === 'Pending' && b.status !== 'Pending') return -1;
    if (a.status !== 'Pending' && b.status === 'Pending') return 1;
    return b.promotionScore - a.promotionScore;
  });

  // Replace pending / constrained rows while keeping historical Approved/Rejected decisions intact?
  // Refresh unacted recommendations cleanly so user always sees latest AI recommendations
  db.exec('BEGIN');
  try {
    db.prepare(
      `DELETE FROM campaign_recommendations WHERE status IN ('Pending', 'No Suitable Promotion')`
    ).run();

    const insertRec = db.prepare(`
      INSERT INTO campaign_recommendations (
        product_id, target_segment, recommended_discount_pct, promotion_score,
        customer_preference_score, demand_opportunity_score,
        inventory_suitability_score, profitability_score,
        available_inventory, predicted_demand_30d, expected_revenue, expected_profit,
        discount_simulations_json, risk_indicators_json, reasons_json,
        constraint_status, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
    `);

    for (const r of results) {
      const info = insertRec.run(
        r.productId,
        r.targetSegment,
        r.recommendedDiscountPct,
        r.promotionScore,
        r.customerPreferenceScore,
        r.demandOpportunityScore,
        r.inventorySuitabilityScore,
        r.profitabilityScore,
        r.availableInventory,
        r.predictedDemand30d,
        r.expectedRevenue,
        r.expectedProfit,
        JSON.stringify(r.discountSimulations),
        JSON.stringify(r.riskIndicators),
        JSON.stringify(r.reasons),
        r.constraintStatus,
        r.status
      );
      r.id = Number(info.lastInsertRowid);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return results;
}

export function revalidateModifiedDiscount(
  db: DatabaseSync,
  recommendationId: number,
  newDiscountPct: number
): { valid: boolean; simulation: DiscountSimulation; message: string } {
  const settings = getEngineSettings(db);
  const rec = db
    .prepare(
      `SELECT r.*, p.selling_price, p.cost_price, COALESCE(i.available_stock, 0) AS current_stock
       FROM campaign_recommendations r
       JOIN products p ON p.id = r.product_id
       LEFT JOIN inventory i ON i.product_id = p.id
       WHERE r.id = ?`
    )
    .get(recommendationId) as
    | {
        id: number;
        target_segment: string;
        predicted_demand_30d: number;
        selling_price: number;
        cost_price: number;
        current_stock: number;
      }
    | undefined;

  if (!rec) {
    throw new Error('Recommendation not found.');
  }

  const sim = simulateDiscountTier(
    rec.selling_price,
    rec.cost_price,
    rec.predicted_demand_30d,
    rec.current_stock,
    newDiscountPct,
    rec.target_segment,
    settings.minProfitMarginPct
  );

  if (!sim.isFeasible) {
    return {
      valid: false,
      simulation: sim,
      message: sim.rejectionReason ?? 'Discount violates business constraints.',
    };
  }

  db.prepare(
    `UPDATE campaign_recommendations
     SET recommended_discount_pct = ?,
         expected_revenue = ?,
         expected_profit = ?,
         available_inventory = ?,
         constraint_status = 'Modified discount revalidated against inventory & margin constraints',
         status = 'Pending',
         updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    sim.discountPct,
    sim.expectedRevenue,
    sim.expectedGrossProfit,
    rec.current_stock,
    recommendationId
  );

  return {
    valid: true,
    simulation: sim,
    message: `Discount updated to ${sim.discountPct}% ($${sim.discountedPrice.toFixed(2)}, ${sim.marginPct.toFixed(1)}% margin).`,
  };
}
