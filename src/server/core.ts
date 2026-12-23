import "server-only";
import { seriesKey } from "./series";
import { and, eq, gte, inArray, isNotNull, lte, ne, sql } from "drizzle-orm";
import { getDb, schema as s, type DB } from "@/db";
import { loadConfig } from "@/lib/config";
import { toPaise, toRupees } from "@/lib/money";
import type { PricingSettings } from "@/lib/calc/pricing";
import { labourPerSqFt, materialPerSqFt, perItemCost, priceQuote } from "@/lib/calc/pricing";
import { addMonths, monthEnd, monthlyDepreciation, monthStart, overheadRate, proRatedSalary } from "@/lib/calc/finance";
import { weightedAverageCost } from "@/lib/calc/production";
import { postMaterialPurchase, postSupplierPayment } from "./ledger";

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Q = DB | Tx;

export type PricingRow = ReturnType<typeof loadConfig>["pricing"];
export type TaxRow = ReturnType<typeof loadConfig>["tax"];
export type AlertsRow = ReturnType<typeof loadConfig>["alerts"];
export type FloorsRow = ReturnType<typeof loadConfig>["salaryFloors"];

export async function getSetting<T>(db: Q, key: "pricing" | "tax" | "salaryFloors" | "alerts"): Promise<T> {
  const [row] = await db.select().from(s.settings).where(eq(s.settings.key, key));
  if (row) return row.value as T;
  return loadConfig()[key] as T;
}

export async function getPricingSettings(db: Q) {
  const p = await getSetting<PricingRow>(db, "pricing");
  const t = await getSetting<TaxRow>(db, "tax");
  const settings: PricingSettings = {
    method: p.method,
    markupPercent: p.markupPercent,
    targetMarginPercent: p.targetMarginPercent,
    minMarginPercent: p.minMarginPercent,
    roundTo: p.roundTo,
    advancePercent: p.advancePercent,
    advanceBase: p.advanceBase,
    gstEnabled: t.gstEnabled,
    gstRatePercent: t.gstRatePercent,
    priceIncludesGst: t.priceIncludesGst,
  };
  return { pricing: p, tax: t, settings };
}

export async function nextCounter(db: Q, key: string) {
  const [row] = await db
    .insert(s.counters)
    .values({ key: seriesKey(key), value: 1 })
    .onConflictDoUpdate({ target: s.counters.key, set: { value: sql`${s.counters.value} + 1` } })
    .returning({ value: s.counters.value });
  return row.value;
}

export { seriesKey, seriesPrefix, withDummySeries } from "./series";

/** Today's date (YYYY-MM-DD) in the client's timezone. */
export function today() {
  const tz = loadConfig().locale.timezone;
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export const thisMonth = () => today().slice(0, 7);

/* ---------- Stock ---------- */

export async function stockOnHand(db: Q, materialId: string) {
  const [r] = await db
    .select({ q: sql<number>`coalesce(sum(${s.stockMovements.quantity}),0)::float8` })
    .from(s.stockMovements)
    .where(eq(s.stockMovements.materialId, materialId));
  return Number(r.q);
}

export async function recordPurchase(
  tx: Tx,
  p: {
    materialId: string;
    supplierId: number | null;
    quantity: number;
    unitCost: number;
    gstPercent: number;
    date: string;
    dueDate?: string | null;
    invoiceRef?: string | null;
    paid: number;
    mode: string;
  },
) {
  const [m] = await tx.select().from(s.materials).where(eq(s.materials.id, p.materialId));
  if (!m) throw new Error("Unknown material");
  const onHand = await stockOnHand(tx, p.materialId);
  const newAvg = weightedAverageCost(onHand, toRupees(m.avgCostPaise), p.quantity, p.unitCost);
  const taxable = p.quantity * p.unitCost;
  const gst = (taxable * p.gstPercent) / 100;
  const [purchase] = await tx
    .insert(s.materialPurchases)
    .values({
      materialId: p.materialId,
      supplierId: p.supplierId,
      quantity: p.quantity,
      unitCostPaise: toPaise(p.unitCost),
      taxablePaise: toPaise(taxable),
      gstPaise: toPaise(gst),
      totalPaise: toPaise(taxable + gst),
      date: p.date,
      dueDate: p.dueDate ?? null,
      invoiceRef: p.invoiceRef ?? null,
    })
    .returning();
  await tx.insert(s.stockMovements).values({
    materialId: p.materialId,
    type: "purchase",
    quantity: p.quantity,
    unitCostPaise: toPaise(p.unitCost),
    valuePaise: toPaise(taxable),
    purchaseId: purchase.id,
    date: p.date,
  });
  await tx.update(s.materials).set({ avgCostPaise: toPaise(newAvg) }).where(eq(s.materials.id, p.materialId));
  await postMaterialPurchase(tx, purchase.id);
  if (p.paid > 0) {
    const [pay] = await tx.insert(s.supplierPayments).values({ purchaseId: purchase.id, amountPaise: toPaise(p.paid), mode: p.mode, date: p.date }).returning();
    await postSupplierPayment(tx, pay.id);
  }
  return purchase;
}

/* ---------- Overheads ---------- */

export async function monthlyOverheadsPaise(db: Q, month: string) {
  const from = monthStart(month);
  const to = monthEnd(month);
  const staffRows = await db.select().from(s.staff);
  const salaries = staffRows.reduce((sum, st) => sum + toPaise(proRatedSalary(toRupees(st.monthlySalaryPaise), month, st.joinDate, st.leaveDate)), 0);
  const [e] = await db
    .select({ v: sql<number>`coalesce(sum(${s.expenses.amountPaise}),0)::float8` })
    .from(s.expenses)
    .where(and(gte(s.expenses.date, from), lte(s.expenses.date, to)));
  const assets = await db.select().from(s.fixedAssets);
  const depreciation = assets.reduce(
    (sum, a) =>
      sum +
      Math.round(
        monthlyDepreciation(
          { cost: a.costPaise, salvageValue: a.salvagePaise, usefulLifeMonths: a.usefulLifeMonths, purchaseDate: a.purchaseDate, disposedDate: a.disposedDate },
          month,
        ),
      ),
    0,
  );
  const [g] = await db
    .select({ v: sql<number>`coalesce(sum(${s.customerPayments.gatewayFeePaise}),0)::float8` })
    .from(s.customerPayments)
    .where(and(gte(s.customerPayments.date, from), lte(s.customerPayments.date, to)));
  const expensesPaise = Number(e.v);
  const gatewayPaise = Number(g.v);
  return { salaries, expenses: expensesPaise, depreciation, gatewayFees: gatewayPaise, total: salaries + expensesPaise + depreciation + gatewayPaise };
}

export const monthRange = (month: string) => ({
  from: new Date(`${monthStart(month)}T00:00:00Z`),
  to: new Date(`${monthEnd(month)}T23:59:59.999Z`),
});

export async function sqFtDeliveredInMonth(db: Q, month: string) {
  const { from, to } = monthRange(month);
  const [r] = await db
    .select({ v: sql<number>`coalesce(sum(${s.orders.chargedSqFt}),0)::float8` })
    .from(s.orders)
    .where(and(isNotNull(s.orders.readyAt), ne(s.orders.status, "cancelled"), gte(s.orders.readyAt, from), lte(s.orders.readyAt, to)));
  return Number(r.v);
}

/** Overhead per sq ft (rupees) used for quotes in `month`, cached in overhead_rates. */
export async function getOverheadRate(db: Q, month: string, opts: { recompute?: boolean } = {}) {
  const p = await getSetting<PricingRow>(db, "pricing");
  if (p.overheadMode === "fixed") return { rate: p.defaultOverheadPerSqFt, source: "default" as const, month, overheads: 0, sqFt: 0 };
  if (!opts.recompute) {
    const [row] = await db.select().from(s.overheadRates).where(eq(s.overheadRates.month, month));
    if (row) return { rate: toRupees(row.ratePaise), source: row.source, month, overheads: toRupees(row.overheadsPaise), sqFt: row.sqFtDelivered };
  }
  let overheads = 0;
  let sqFt = 0;
  for (let i = 1; i <= p.overheadLookbackMonths; i++) {
    const m = addMonths(month, -i);
    overheads += (await monthlyOverheadsPaise(db, m)).total;
    sqFt += await sqFtDeliveredInMonth(db, m);
  }
  const r = overheadRate({ overheads: toRupees(overheads), sqFtDelivered: sqFt, defaultRate: p.defaultOverheadPerSqFt });
  const values = { month, overheadsPaise: overheads, sqFtDelivered: sqFt, ratePaise: toPaise(r.rate), source: r.source, computedAt: new Date() };
  await db.insert(s.overheadRates).values(values).onConflictDoUpdate({ target: s.overheadRates.month, set: values });
  return { rate: r.rate, source: r.source, month, overheads: toRupees(overheads), sqFt };
}

/* ---------- Quote pricing from DB rates ---------- */

export async function costInputs(db: Q, productTypeId: string, materialId: string) {
  const [pt] = await db.select().from(s.productTypes).where(eq(s.productTypes.id, productTypeId));
  const [mat] = await db.select().from(s.materials).where(eq(s.materials.id, materialId));
  if (!pt || !mat) throw new Error("Unknown product type or material");
  const stages = pt.stages.length ? await db.select().from(s.labourStages).where(inArray(s.labourStages.id, pt.stages)) : [];
  const bom = await db.select().from(s.bomLines).where(eq(s.bomLines.productTypeId, productTypeId));
  const bomMats = bom.length
    ? await db
        .select()
        .from(s.materials)
        .where(
          inArray(
            s.materials.id,
            bom.map((b) => b.materialId),
          ),
        )
    : [];
  const matById = new Map(bomMats.map((m) => [m.id, m]));
  const perSqFtLines = [
    { cost: toRupees(mat.avgCostPaise), wastagePercent: mat.wastagePercent, quantity: 1 },
    ...bom
      .filter((b) => b.basis === "perSqFt")
      .map((b) => ({
        cost: toRupees(matById.get(b.materialId)?.avgCostPaise ?? 0),
        wastagePercent: matById.get(b.materialId)?.wastagePercent ?? 0,
        quantity: b.quantity,
      })),
  ];
  const perItemLines = bom.filter((b) => b.basis === "perItem").map((b) => ({ cost: toRupees(matById.get(b.materialId)?.avgCostPaise ?? 0), quantity: b.quantity }));
  return {
    productType: pt,
    material: mat,
    bom,
    materialPerSqFt: materialPerSqFt(perSqFtLines),
    labourPerSqFt: labourPerSqFt(
      stages.map((st) => toRupees(st.ratePaise)),
      pt.complexity,
    ),
    hardwarePerItem: perItemCost(perItemLines),
  };
}

export type QuoteRequest = {
  productTypeId: string;
  materialId: string;
  width: number;
  height: number;
  sides: number;
  qty: number;
  discountPercent?: number;
  deliveryCharge?: number;
  installationCharge?: number;
  customerStateCode?: string | null;
};

export async function quoteFromDb(db: Q, q: QuoteRequest) {
  const ci = await costInputs(db, q.productTypeId, q.materialId);
  const oh = await getOverheadRate(db, thisMonth());
  const { settings, pricing } = await getPricingSettings(db);
  const businessState = loadConfig().business.stateCode;
  const breakdown = priceQuote({
    width: q.width,
    height: q.height,
    sides: q.sides,
    qty: q.qty,
    minSqFt: ci.productType.minSqFt,
    materialPerSqFt: ci.materialPerSqFt,
    labourPerSqFt: ci.labourPerSqFt,
    overheadPerSqFt: oh.rate,
    hardwarePerItem: ci.hardwarePerItem,
    discountPercent: q.discountPercent,
    deliveryCharge: q.deliveryCharge,
    installationCharge: q.installationCharge,
    interState: !!q.customerStateCode && q.customerStateCode !== businessState,
    settings,
  });
  return { breakdown, overhead: oh, productType: ci.productType, material: ci.material, pricing };
}

export { getDb };
