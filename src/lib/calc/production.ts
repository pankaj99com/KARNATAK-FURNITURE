import { roundRupee } from "../money";

/** Rate snapshot stored when a stage starts: stage rate × product complexity. */
export const workerRateSnapshot = (stageRatePerSqFt: number, complexity: number) => stageRatePerSqFt * complexity;

export const earnedAmount = (sqFtCompleted: number, ratePerSqFtSnapshot: number) => roundRupee(sqFtCompleted * ratePerSqFtSnapshot);

export function workerBalance(earned: number[], payments: number[], advances: number[]) {
  const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
  return sum(earned) - sum(payments) - sum(advances);
}

/** Weighted-average cost after a purchase. Negative/zero stock resets to the purchase cost. */
export function weightedAverageCost(stockQty: number, avgCost: number, purchaseQty: number, unitCost: number) {
  if (stockQty <= 0) return unitCost;
  return (stockQty * avgCost + purchaseQty * unitCost) / (stockQty + purchaseQty);
}

export type BomLine = { materialId: string; basis: "perSqFt" | "perItem"; quantity: number };

/**
 * Quantities to issue when an order starts. Board and per-sq-ft lines use raw (actual) sq ft
 * plus the material's wastage %, so stock falls by what is really cut.
 */
export function issueQuantities(i: {
  boardMaterialId: string;
  rawSqFt: number;
  qty: number;
  bom: BomLine[];
  wastagePercent?: Record<string, number>;
}) {
  const out = new Map<string, number>();
  const w = (id: string) => 1 + (i.wastagePercent?.[id] ?? 0) / 100;
  const add = (id: string, q: number) => q > 0 && out.set(id, (out.get(id) ?? 0) + q);
  add(i.boardMaterialId, i.rawSqFt * w(i.boardMaterialId));
  for (const l of i.bom) add(l.materialId, l.basis === "perSqFt" ? i.rawSqFt * l.quantity * w(l.materialId) : i.qty * l.quantity);
  return [...out.entries()].map(([materialId, quantity]) => ({ materialId, quantity }));
}
