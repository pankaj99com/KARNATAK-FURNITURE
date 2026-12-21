import "server-only";
import { and, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import { toRupees } from "@/lib/money";
import { ageingBucket, breakEvenSqFt, gstSummary, monthEnd, monthStart, profitAndLoss, salaryFloor } from "@/lib/calc/finance";
import type { SkillLevel } from "@/lib/config";
import { getSetting, monthlyOverheadsPaise, stockOnHand, type AlertsRow, type FloorsRow } from "./core";
import { actualOrderCost, paidOnOrder } from "./orders";

const sum = (rows: { v: number }[]) => Number(rows[0]?.v ?? 0);

export async function monthlyPnl(db: DB, month: string) {
  const from = monthStart(month);
  const to = monthEnd(month);
  const inv = await db.select().from(s.invoices).where(and(gte(s.invoices.date, from), lte(s.invoices.date, to)));
  let revenue = 0;
  let material = 0;
  let labour = 0;
  let sqFt = 0;
  const perOrder: { orderId: number; invoice: string; revenue: number; material: number; labour: number; overhead: number; profit: number }[] = [];
  for (const i of inv) {
    const c = await actualOrderCost(db, i.orderId);
    const [o] = await db.select().from(s.orders).where(eq(s.orders.id, i.orderId));
    const [src] = o.sourceOrderId ? await db.select().from(s.orders).where(eq(s.orders.id, o.sourceOrderId)) : [o];
    const r = toRupees(i.taxablePaise);
    revenue += r;
    material += c.material;
    labour += c.labour;
    sqFt += src.chargedSqFt;
    perOrder.push({ orderId: o.id, invoice: i.number, revenue: r, material: c.material, labour: c.labour, overhead: c.overhead, profit: r - c.total });
  }
  const oh = await monthlyOverheadsPaise(db, month);
  const overheads = toRupees(oh.total);
  const pnl = profitAndLoss({ revenue, materialCost: material, labourCost: labour, overheads });
  const beSqFt = sqFt > 0 ? breakEvenSqFt({ overheads, ratePerSqFt: revenue / sqFt, materialPerSqFt: material / sqFt, labourPerSqFt: labour / sqFt }) : null;
  return {
    month,
    ...pnl,
    overheadDetail: { salaries: toRupees(oh.salaries), expenses: toRupees(oh.expenses), depreciation: toRupees(oh.depreciation), gatewayFees: toRupees(oh.gatewayFees) },
    sqFtInvoiced: sqFt,
    breakEvenSqFt: beSqFt,
    perOrder,
  };
}

export async function wipValue(db: DB) {
  const open = await db.select({ id: s.orders.id }).from(s.orders).where(eq(s.orders.status, "in_production"));
  if (!open.length) return 0;
  const ids = open.map((o) => o.id);
  const m = await db
    .select({ v: sql<number>`coalesce(sum(${s.stockMovements.valuePaise}),0)::float8` })
    .from(s.stockMovements)
    .where(inArray(s.stockMovements.orderId, ids));
  const l = await db
    .select({ v: sql<number>`coalesce(sum(${s.productionStages.earnedPaise}),0)::float8` })
    .from(s.productionStages)
    .where(inArray(s.productionStages.orderId, ids));
  return toRupees(-sum(m) + sum(l));
}

export async function cashFlow(db: DB, month: string) {
  const from = monthStart(month);
  const to = monthEnd(month);
  const inRows = await db
    .select({ v: sql<number>`coalesce(sum(case when ${s.customerPayments.type}='refund' then -${s.customerPayments.amountPaise} else ${s.customerPayments.amountPaise} end),0)::float8` })
    .from(s.customerPayments)
    .where(and(gte(s.customerPayments.date, from), lte(s.customerPayments.date, to)));
  const sup = await db
    .select({ v: sql<number>`coalesce(sum(${s.supplierPayments.amountPaise}),0)::float8` })
    .from(s.supplierPayments)
    .where(and(gte(s.supplierPayments.date, from), lte(s.supplierPayments.date, to)));
  const wk = await db
    .select({ v: sql<number>`coalesce(sum(${s.workerPayments.amountPaise}),0)::float8` })
    .from(s.workerPayments)
    .where(and(gte(s.workerPayments.date, from), lte(s.workerPayments.date, to)));
  const sal = await db
    .select({ v: sql<number>`coalesce(sum(${s.salaryPayments.amountPaise}),0)::float8` })
    .from(s.salaryPayments)
    .where(and(gte(s.salaryPayments.date, from), lte(s.salaryPayments.date, to)));
  const exp = await db
    .select({ v: sql<number>`coalesce(sum(${s.expenses.amountPaise} + ${s.expenses.gstPaise}),0)::float8` })
    .from(s.expenses)
    .where(and(gte(s.expenses.date, from), lte(s.expenses.date, to)));
  const cashIn = toRupees(sum(inRows));
  const out = { suppliers: toRupees(sum(sup)), workers: toRupees(sum(wk)), salaries: toRupees(sum(sal)), expenses: toRupees(sum(exp)) };
  const cashOut = out.suppliers + out.workers + out.salaries + out.expenses;
  return { cashIn, cashOut, net: cashIn - cashOut, out };
}

export async function monthlyGst(db: DB, month: string) {
  const from = monthStart(month);
  const to = monthEnd(month);
  const o = await db
    .select({ v: sql<number>`coalesce(sum(${s.invoices.cgstPaise} + ${s.invoices.sgstPaise} + ${s.invoices.igstPaise}),0)::float8` })
    .from(s.invoices)
    .where(and(gte(s.invoices.date, from), lte(s.invoices.date, to)));
  const p = await db
    .select({ v: sql<number>`coalesce(sum(${s.materialPurchases.gstPaise}),0)::float8` })
    .from(s.materialPurchases)
    .where(and(gte(s.materialPurchases.date, from), lte(s.materialPurchases.date, to)));
  const e = await db
    .select({ v: sql<number>`coalesce(sum(${s.expenses.gstPaise}),0)::float8` })
    .from(s.expenses)
    .where(and(gte(s.expenses.date, from), lte(s.expenses.date, to)));
  return gstSummary({ outputGst: toRupees(sum(o)), inputGst: toRupees(sum(p) + sum(e)) });
}

export async function receivables(db: DB) {
  const rows = await db
    .select({ o: s.orders, c: s.customers })
    .from(s.orders)
    .leftJoin(s.customers, eq(s.orders.customerId, s.customers.id))
    .where(and(ne(s.orders.status, "cancelled"), ne(s.orders.kind, "stock")));
  const out: { orderId: number; code: string; customer: string; total: number; paid: number; due: number; days: number; bucket: string; status: string }[] = [];
  for (const { o, c } of rows) {
    const paid = toRupees(await paidOnOrder(db, o.id));
    const total = toRupees(o.grandTotalPaise);
    const due = total - paid;
    if (due <= 0.5) continue;
    const since = o.dispatchedAt ?? o.createdAt;
    const days = Math.floor((Date.now() - since.getTime()) / 86_400_000);
    out.push({ orderId: o.id, code: o.code, customer: c?.name ?? "-", total, paid, due, days, bucket: o.dispatchedAt ? ageingBucket(days) : "not dispatched", status: o.status });
  }
  return out.sort((a, b) => b.days - a.days);
}

export async function payables(db: DB) {
  const purchases = await db
    .select({ p: s.materialPurchases, m: s.materials, sup: s.suppliers })
    .from(s.materialPurchases)
    .leftJoin(s.materials, eq(s.materialPurchases.materialId, s.materials.id))
    .leftJoin(s.suppliers, eq(s.materialPurchases.supplierId, s.suppliers.id));
  const pays = await db
    .select({ id: s.supplierPayments.purchaseId, v: sql<number>`sum(${s.supplierPayments.amountPaise})::float8` })
    .from(s.supplierPayments)
    .groupBy(s.supplierPayments.purchaseId);
  const paid = new Map(pays.map((p) => [p.id, Number(p.v)]));
  return purchases
    .map(({ p, m, sup }) => ({
      purchaseId: p.id,
      material: m?.name ?? p.materialId,
      supplier: sup?.name ?? "-",
      total: toRupees(p.totalPaise),
      paid: toRupees(paid.get(p.id) ?? 0),
      due: toRupees(p.totalPaise - (paid.get(p.id) ?? 0)),
      dueDate: p.dueDate,
      date: p.date,
    }))
    .filter((r) => r.due > 0.5);
}

export async function workerLedger(db: DB, workerId?: number) {
  const ws = workerId ? await db.select().from(s.workers).where(eq(s.workers.id, workerId)) : await db.select().from(s.workers);
  const earned = await db
    .select({ id: s.productionStages.workerId, v: sql<number>`coalesce(sum(${s.productionStages.earnedPaise}),0)::float8`, sq: sql<number>`coalesce(sum(${s.productionStages.sqFtCompleted}),0)::float8` })
    .from(s.productionStages)
    .groupBy(s.productionStages.workerId);
  const paid = await db
    .select({ id: s.workerPayments.workerId, type: s.workerPayments.type, v: sql<number>`coalesce(sum(${s.workerPayments.amountPaise}),0)::float8` })
    .from(s.workerPayments)
    .groupBy(s.workerPayments.workerId, s.workerPayments.type);
  return ws.map((w) => {
    const e = earned.find((x) => x.id === w.id);
    const p = toRupees(Number(paid.find((x) => x.id === w.id && x.type === "payment")?.v ?? 0));
    const a = toRupees(Number(paid.find((x) => x.id === w.id && x.type === "advance")?.v ?? 0));
    const earnedR = toRupees(Number(e?.v ?? 0));
    return { worker: w, sqFt: Number(e?.sq ?? 0), earned: earnedR, paid: p, advances: a, balance: earnedR - p - a };
  });
}

export async function salaryWarnings(db: DB) {
  const floors = await getSetting<FloorsRow>(db, "salaryFloors");
  const rows = await db.select().from(s.staff).where(eq(s.staff.active, true));
  return rows
    .map((st) => ({ staff: st, floor: salaryFloor(floors, st.skillLevel as SkillLevel), salary: toRupees(st.monthlySalaryPaise) }))
    .filter((r) => r.salary < r.floor);
}

export async function lowStock(db: DB) {
  const mats = await db.select().from(s.materials).where(eq(s.materials.active, true));
  const out = [];
  for (const m of mats) {
    const onHand = await stockOnHand(db, m.id);
    if (onHand < m.reorderLevel) out.push({ material: m, onHand });
  }
  return out;
}

export async function dashboardAlerts(db: DB) {
  const alerts = await getSetting<AlertsRow>(db, "alerts");
  const staleBefore = new Date(Date.now() - alerts.enquiryNoActionHours * 3_600_000);
  const staleEnquiries = await db
    .select()
    .from(s.enquiries)
    .where(and(inArray(s.enquiries.status, ["new", "contacted", "quoted"]), lte(s.enquiries.lastActionAt, staleBefore)));
  const late = await db
    .select()
    .from(s.orders)
    .where(and(inArray(s.orders.status, ["open", "in_production"]), lte(s.orders.dueDate, new Date().toISOString().slice(0, 10))));
  const ageingBefore = new Date(Date.now() - alerts.readyStockAgeingDays * 86_400_000);
  const ageing = await db
    .select()
    .from(s.readyStock)
    .where(and(inArray(s.readyStock.status, ["in_stock", "published"]), lte(s.readyStock.createdAt, ageingBefore)));
  const pendingApprovals = await db.select().from(s.quotes).where(eq(s.quotes.approvalStatus, "pending"));
  const overdue = (await receivables(db)).filter((r) => r.bucket !== "not dispatched" && r.days > alerts.receivableOverdueDays);
  return { staleEnquiries, late, ageing, pendingApprovals, overdue, lowStock: await lowStock(db), salaryWarnings: await salaryWarnings(db) };
}

export async function stageSummary(db: DB) {
  return db
    .select({ stage: s.orders.currentStage, n: sql<number>`count(*)::int` })
    .from(s.orders)
    .where(inArray(s.orders.status, ["in_production", "ready", "open"]))
    .groupBy(s.orders.currentStage);
}

export async function openEnquiryCount(db: DB) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(s.enquiries)
    .where(inArray(s.enquiries.status, ["new", "contacted", "quoted"]));
  return r.n;
}
