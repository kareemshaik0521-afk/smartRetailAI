import type { DatabaseSync } from 'node:sqlite';

export interface AffinityRule {
  id?: number;
  antecedentProductId: number;
  antecedentName: string;
  antecedentCategory: string;
  consequentProductId: number;
  consequentName: string;
  consequentCategory: string;
  support: number;
  confidence: number;
  lift: number;
  coOccurrenceCount: number;
  targetSegment: string;
  explanation: string;
}

export function runAprioriAffinityMining(
  db: DatabaseSync,
  minSupport = 0.015,
  minConfidence = 0.25,
  minLift = 1.15
): AffinityRule[] {
  const rows = db
    .prepare(
      `SELECT
         ti.transaction_id,
         ti.product_id,
         COALESCE(cs.name, 'All Segments') AS segment_name
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       JOIN customers c ON c.id = t.customer_id
       LEFT JOIN customer_segments cs ON cs.id = c.segment_id`
    )
    .all() as Array<{ transaction_id: number; product_id: number; segment_name: string }>;

  // Build baskets grouped by transaction_id
  const baskets = new Map<number, { items: Set<number>; segment: string }>();
  for (const r of rows) {
    let entry = baskets.get(r.transaction_id);
    if (!entry) {
      entry = { items: new Set<number>(), segment: r.segment_name };
      baskets.set(r.transaction_id, entry);
    }
    entry.items.add(r.product_id);
  }

  const totalBaskets = baskets.size;
  if (totalBaskets === 0) {
    return [];
  }

  // L1: Single item support counts
  const itemCounts = new Map<number, number>();
  for (const { items } of baskets.values()) {
    for (const pId of items) {
      itemCounts.set(pId, (itemCounts.get(pId) ?? 0) + 1);
    }
  }

  const frequentEntries = Array.from(itemCounts.entries())
    .filter(([, count]) => count / totalBaskets >= minSupport)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 150);
  const frequentItems = new Set<number>(frequentEntries.map(([id]) => id));

  // L2: Frequent 2-itemsets + segment counts per pair
  const pairCounts = new Map<string, number>();
  const pairSegments = new Map<string, Map<string, number>>();

  for (const { items, segment } of baskets.values()) {
    const freqInBasket = [...items].filter((id) => frequentItems.has(id)).sort((a, b) => a - b);
    for (let i = 0; i < freqInBasket.length; i++) {
      for (let j = i + 1; j < freqInBasket.length; j++) {
        const key = `${freqInBasket[i]}:${freqInBasket[j]}`;
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
        let segMap = pairSegments.get(key);
        if (!segMap) {
          segMap = new Map<string, number>();
          pairSegments.set(key, segMap);
        }
        segMap.set(segment, (segMap.get(segment) ?? 0) + 1);
      }
    }
  }

  const productRows = db
    .prepare(
      `SELECT p.id, p.name, c.name AS category
       FROM products p
       JOIN categories c ON c.id = p.category_id`
    )
    .all() as Array<{ id: number; name: string; category: string }>;
  const productMeta = new Map(productRows.map((p) => [p.id, p]));

  const rules: AffinityRule[] = [];

  for (const [key, coCount] of pairCounts.entries()) {
    const support = coCount / totalBaskets;
    if (support < minSupport) continue;

    const [aStr, bStr] = key.split(':');
    const idA = Number(aStr);
    const idB = Number(bStr);

    const countA = itemCounts.get(idA) ?? 0;
    const countB = itemCounts.get(idB) ?? 0;
    const supportA = countA / totalBaskets;
    const supportB = countB / totalBaskets;

    // Determine dominant customer segment driving this pair
    const segCounts = pairSegments.get(key);
    let dominantSegment = 'Frequent Buyers';
    let maxSegCount = -1;
    if (segCounts) {
      for (const [seg, cnt] of segCounts.entries()) {
        if (cnt > maxSegCount) {
          maxSegCount = cnt;
          dominantSegment = seg;
        }
      }
    }

    const metaA = productMeta.get(idA);
    const metaB = productMeta.get(idB);
    if (!metaA || !metaB) continue;

    // Rule A -> B
    const confAB = support / supportA;
    const liftAB = confAB / supportB;
    if (confAB >= minConfidence && liftAB >= minLift) {
      rules.push({
        antecedentProductId: idA,
        antecedentName: metaA.name,
        antecedentCategory: metaA.category,
        consequentProductId: idB,
        consequentName: metaB.name,
        consequentCategory: metaB.category,
        support: Number(support.toFixed(4)),
        confidence: Number(confAB.toFixed(4)),
        lift: Number(liftAB.toFixed(2)),
        coOccurrenceCount: coCount,
        targetSegment: dominantSegment,
        explanation: `${(confAB * 100).toFixed(1)}% of baskets containing ${metaA.name} also include ${metaB.name} (${liftAB.toFixed(2)}x lift across ${coCount} transactions, strongest in ${dominantSegment}).`,
      });
    }

    // Rule B -> A
    const confBA = support / supportB;
    const liftBA = confBA / supportA;
    if (confBA >= minConfidence && liftBA >= minLift) {
      rules.push({
        antecedentProductId: idB,
        antecedentName: metaB.name,
        antecedentCategory: metaB.category,
        consequentProductId: idA,
        consequentName: metaA.name,
        consequentCategory: metaA.category,
        support: Number(support.toFixed(4)),
        confidence: Number(confBA.toFixed(4)),
        lift: Number(liftBA.toFixed(2)),
        coOccurrenceCount: coCount,
        targetSegment: dominantSegment,
        explanation: `${(confBA * 100).toFixed(1)}% of baskets containing ${metaB.name} also include ${metaA.name} (${liftBA.toFixed(2)}x lift across ${coCount} transactions, strongest in ${dominantSegment}).`,
      });
    }
  }

  rules.sort((a, b) => b.lift - a.lift || b.confidence - a.confidence);
  const topRules = rules.slice(0, 30);

  db.exec('BEGIN');
  try {
    db.prepare(`DELETE FROM product_affinity_rules`).run();
    const insertRule = db.prepare(`
      INSERT INTO product_affinity_rules (
        antecedent_product_id, consequent_product_id, support, confidence,
        lift, co_occurrence_count, target_segment, explanation
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const rule of topRules) {
      const info = insertRule.run(
        rule.antecedentProductId,
        rule.consequentProductId,
        rule.support,
        rule.confidence,
        rule.lift,
        rule.coOccurrenceCount,
        rule.targetSegment,
        rule.explanation
      );
      rule.id = Number(info.lastInsertRowid);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return topRules;
}
