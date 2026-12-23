import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import { loadConfig } from "@/lib/config";
import { toPaise, toRupees, roundRupee } from "@/lib/money";
import { earnedAmount, issueQuantities, workerRateSnapshot } from "@/lib/calc/production";
import { gstSplit, readyStockPrice, type QuoteBreakdown } from "@/lib/calc/pricing";
import { financialYear } from "@/lib/calc/finance";
import { canMoveStage } from "@/lib/permissions";
import { ForbiddenError, type CurrentUser } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { getOverheadRate, getPricingSettings, nextCounter, stockOnHand, thisMonth, today, type Tx } from "./core";
import { postCustomerPayment, postOrderInvoice, postStageEarning } from "./ledger";
import { seriesPrefix } from "./series";

type Q = DB | Tx;

export type CostSnapshot = { stages: string[]; breakdown: QuoteBreakdown; overheadSource: string };

export async function newOrderCode(tx: Q) {
  const n = await nextCounter(tx, "order");
  return `${seriesPrefix()}${loadConfig().business.orderPrefix}-${String(n).padStart(4, "0")}`;
}

export async function createOrderFromQuote(tx: Tx, quoteId: number, user: CurrentUser, advance: { amount: number; mode: string; dueDate: string | null }) {
  const [q] = await tx.select().from(s.quotes).where(eq(s.quotes.id, quoteId));
  if (!q) throw new Error("Quote not found");
  if (q.status === "accepted") throw new Error("Quote already accepted");
  if (q.status === "superseded" || q.status === "rejected") throw new Error("This quote version can no longer be accepted");
  if (q.approvalStatus === "pending") throw new Error("Discount or margin needs admin approval first");
  const [pt] = await tx.select().from(s.productTypes).where(eq(s.productTypes.id, q.productTypeId));
  const b = q.breakdown as QuoteBreakdown;
  const code = await newOrderCode(tx);
  const [order] = await tx
    .insert(s.orders)
    .values({
      code,
      kind: "custom",
      customerId: q.customerId,
      quoteId: q.id,
      productTypeId: q.productTypeId,
      materialId: q.materialId,
      width: q.width,
      height: q.height,
      sides: q.sides,
      qty: q.qty,
      rawSqFt: q.rawSqFt,
      chargedSqFt: q.chargedSqFt,
      subtotalPaise: toPaise(b.taxable),
      gstPaise: toPaise(b.gst),
      grandTotalPaise: toPaise(b.grandTotal),
      costSnapshot: { stages: pt.stages, breakdown: b, overheadSource: "quote" } satisfies CostSnapshot,
      notes: q.finishNote,
      dueDate: advance.dueDate,
      createdBy: user.id,
    })
    .returning();
  await tx.update(s.quotes).set({ status: "accepted" }).where(eq(s.quotes.id, q.id));
  if (q.enquiryId) await tx.update(s.enquiries).set({ status: "converted", lastActionAt: new Date() }).where(eq(s.enquiries.id, q.enquiryId));
  if (advance.amount > 0) {
    const [pay] = await tx
      .insert(s.customerPayments)
      .values({ orderId: order.id, amountPaise: toPaise(advance.amount), type: "advance", mode: advance.mode, date: today() })
      .returning();
    await postCustomerPayment(tx, pay.id);
  }
  await audit(tx, user.id, "create", "order", order.id, null, { code, quoteId });
  return order;
}

/** Make-to-stock job (goes to ready stock when QC passes). */
export async function createStockJob(
  tx: Tx,
  user: CurrentUser,
  j: { productTypeId: string; materialId: string; width: number; height: number; sides: number; qty: number; notes: string; dueDate: string | null },
) {
  const [pt] = await tx.select().from(s.productTypes).where(eq(s.productTypes.id, j.productTypeId));
  if (!pt) throw new Error("Unknown product type");
  const rawSqFt = j.width * j.height * j.sides * j.qty;
  const code = await newOrderCode(tx);
  const [order] = await tx
    .insert(s.orders)
    .values({
      code,
      kind: "stock",
      productTypeId: j.productTypeId,
      materialId: j.materialId,
      width: j.width,
      height: j.height,
      sides: j.sides,
      qty: j.qty,
      rawSqFt,
      chargedSqFt: rawSqFt,
      costSnapshot: { stages: pt.stages, overheadSource: "actual" },
      notes: j.notes,
      dueDate: j.dueDate,
      createdBy: user.id,
    })
    .returning();
  await audit(tx, user.id, "create", "order", order.id, null, { code, kind: "stock" });
  return order;
}

function stagesOf(order: typeof s.orders.$inferSelect): string[] {
  return ((order.costSnapshot as CostSnapshot | null)?.stages ?? []) as string[];
}

async function openStage(tx: Tx, order: typeof s.orders.$inferSelect, stageId: string, workerId: number | null, reworkOf: number | null = null) {
  const [stage] = await tx.select().from(s.labourStages).where(eq(s.labourStages.id, stageId));
  const [pt] = await tx.select().from(s.productTypes).where(eq(s.productTypes.id, order.productTypeId));
  const rate = workerRateSnapshot(toRupees(stage?.ratePaise ?? 0), pt?.complexity ?? 1);
  await tx.insert(s.productionStages).values({ orderId: order.id, stageId, workerId, ratePaiseSnapshot: toPaise(rate), reworkOf });
  await tx.update(s.orders).set({ currentStage: stageId, status: "in_production" }).where(eq(s.orders.id, order.id));
}

export async function startProduction(tx: Tx, orderId: number, workerId: number | null, user: CurrentUser) {
  const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId));
  if (!order) throw new Error("Order not found");
  if (order.status !== "open") throw new Error("Production already started");
  if (user.role !== "admin" && !(user.role === "supervisor" && user.stageIds.includes(stagesOf(order)[0]))) throw new ForbiddenError();
  const bom = await tx.select().from(s.bomLines).where(eq(s.bomLines.productTypeId, order.productTypeId));
  const lines = issueQuantities({
    boardMaterialId: order.materialId,
    rawSqFt: order.rawSqFt,
    qty: order.qty,
    bom: bom.map((b) => ({ materialId: b.materialId, basis: b.basis, quantity: b.quantity })),
    wastagePercent: Object.fromEntries(
      (
        await tx
          .select()
          .from(s.materials)
          .where(
            inArray(s.materials.id, [order.materialId, ...bom.map((b) => b.materialId)]),
          )
      ).map((m) => [m.id, m.wastagePercent]),
    ),
  });
  const warnings: string[] = [];
  for (const l of lines) {
    const [m] = await tx.select().from(s.materials).where(eq(s.materials.id, l.materialId));
    const onHand = await stockOnHand(tx, l.materialId);
    if (onHand < l.quantity) warnings.push(`${m.name}: ${onHand.toFixed(1)} on hand, ${l.quantity.toFixed(1)} needed`);
    await tx.insert(s.stockMovements).values({
      materialId: l.materialId,
      type: "issued",
      quantity: -l.quantity,
      unitCostPaise: m.avgCostPaise,
      valuePaise: -Math.round(l.quantity * m.avgCostPaise),
      orderId,
      date: today(),
    });
  }
  const first = stagesOf(order)[0];
  if (!first) throw new Error("Product type has no stages");
  await openStage(tx, order, first, workerId);
  await audit(tx, user.id, "move", "order", orderId, { status: "open" }, { status: "in_production", stage: first, warnings });
  return { warnings };
}

export async function assignWorker(tx: Tx, stageRecordId: number, workerId: number, user: CurrentUser) {
  const [rec] = await tx.select().from(s.productionStages).where(eq(s.productionStages.id, stageRecordId));
  if (!rec || rec.completedAt) throw new Error("Stage not open");
  if (!(user.role === "admin" || (user.role === "supervisor" && user.stageIds.includes(rec.stageId)))) throw new ForbiddenError();
  await tx.update(s.productionStages).set({ workerId }).where(eq(s.productionStages.id, stageRecordId));
  await audit(tx, user.id, "update", "production_stage", stageRecordId, { workerId: rec.workerId }, { workerId });
}

export async function completeStage(tx: Tx, stageRecordId: number, input: { sqFt: number | null; workerId: number | null }, user: CurrentUser) {
  const [rec] = await tx.select().from(s.productionStages).where(eq(s.productionStages.id, stageRecordId));
  if (!rec || rec.completedAt) throw new Error("Stage not open");
  if (!canMoveStage(user, rec)) throw new ForbiddenError("You can only move jobs in your own stages.");
  const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, rec.orderId));
  const workerId = rec.workerId ?? input.workerId;
  if (!workerId) throw new Error("Assign a worker before completing the stage");
  const sqFt = input.sqFt ?? order.rawSqFt;
  if (sqFt <= 0 || sqFt > order.rawSqFt * 1.5) throw new Error("Sq ft completed looks wrong");
  const earned = earnedAmount(sqFt, toRupees(rec.ratePaiseSnapshot));
  await tx
    .update(s.productionStages)
    .set({ completedAt: new Date(), sqFtCompleted: sqFt, workerId, earnedPaise: toPaise(earned) })
    .where(eq(s.productionStages.id, rec.id));
  await postStageEarning(tx, rec.id);
  const stages = stagesOf(order);
  const idx = stages.indexOf(rec.stageId);
  const next = rec.reworkOf != null ? "qc" : (stages[idx + 1] ?? "qc");
  if (next === "qc") await tx.update(s.orders).set({ currentStage: "qc" }).where(eq(s.orders.id, order.id));
  else await openStage(tx, order, next, null);
  await audit(tx, user.id, "move", "order", order.id, { stage: rec.stageId }, { stage: next, earned });
}

export async function qcDecision(tx: Tx, orderId: number, pass: boolean, reworkStageId: string | null, user: CurrentUser) {
  if (!(user.role === "admin" || (user.role === "supervisor" && user.stageIds.includes("qc")))) throw new ForbiddenError();
  const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId));
  if (!order || order.currentStage !== "qc") throw new Error("Order is not at QC");
  if (!pass) {
    if (!reworkStageId || !stagesOf(order).includes(reworkStageId)) throw new Error("Choose the stage to redo");
    const [orig] = await tx
      .select()
      .from(s.productionStages)
      .where(and(eq(s.productionStages.orderId, orderId), eq(s.productionStages.stageId, reworkStageId)))
      .orderBy(desc(s.productionStages.id))
      .limit(1);
    await openStage(tx, order, reworkStageId, orig?.workerId ?? null, orig?.id ?? 0);
    await audit(tx, user.id, "move", "order", orderId, { stage: "qc" }, { rework: reworkStageId });
    return;
  }
  const readyAt = new Date();
  await tx.update(s.orders).set({ status: "ready", currentStage: "dispatch", readyAt }).where(eq(s.orders.id, orderId));
  if (order.kind === "stock") {
    const cost = await actualOrderCost(tx, orderId);
    const { settings } = await getPricingSettings(tx);
    const [pt] = await tx.select().from(s.productTypes).where(eq(s.productTypes.id, order.productTypeId));
    const [mat] = await tx.select().from(s.materials).where(eq(s.materials.id, order.materialId));
    const f = loadConfig().features;
    await tx.insert(s.readyStock).values({
      orderId,
      name: `${pt.name} – ${mat.name} (${order.width}×${order.height} ft)`,
      materialId: order.materialId,
      productTypeId: order.productTypeId,
      sqFt: order.rawSqFt,
      actualCostPaise: toPaise(cost.total),
      finalPricePaise: toPaise(readyStockPrice(cost.total, settings)),
      status: f.onlineStore && f.readyStockStore ? "published" : "in_stock",
    });
  }
  await audit(tx, user.id, "move", "order", orderId, { stage: "qc" }, { status: "ready" });
}

/** Actual cost of an order (rupees). Ready-stock sales use their source production job. */
export async function actualOrderCost(db: Q, orderId: number) {
  const [order] = await db.select().from(s.orders).where(eq(s.orders.id, orderId));
  if (!order) throw new Error("Order not found");
  const costOrderId = order.sourceOrderId ?? order.id;
  const [costOrder] = order.sourceOrderId ? await db.select().from(s.orders).where(eq(s.orders.id, costOrderId)) : [order];
  const [m] = await db
    .select({ v: sql<number>`coalesce(sum(${s.stockMovements.valuePaise}),0)::float8` })
    .from(s.stockMovements)
    .where(and(eq(s.stockMovements.orderId, costOrderId), inArray(s.stockMovements.type, ["issued", "returned"])));
  const [l] = await db
    .select({ v: sql<number>`coalesce(sum(${s.productionStages.earnedPaise}),0)::float8` })
    .from(s.productionStages)
    .where(eq(s.productionStages.orderId, costOrderId));
  const [g] = await db
    .select({ v: sql<number>`coalesce(sum(${s.customerPayments.gatewayFeePaise}),0)::float8` })
    .from(s.customerPayments)
    .where(eq(s.customerPayments.orderId, orderId));
  const month = costOrder.readyAt ? costOrder.readyAt.toISOString().slice(0, 7) : thisMonth();
  const oh = await getOverheadRate(db, month);
  const material = -Number(m.v) / 100;
  const labour = Number(l.v) / 100;
  const overhead = costOrder.chargedSqFt * oh.rate;
  const gateway = Number(g.v) / 100;
  return { material, labour, overhead, gateway, total: material + labour + overhead + gateway, overheadRate: oh.rate };
}

export async function paidOnOrder(db: Q, orderId: number) {
  const rows = await db.select().from(s.customerPayments).where(eq(s.customerPayments.orderId, orderId));
  return rows.reduce((sum, r) => sum + (r.type === "refund" ? -r.amountPaise : r.amountPaise), 0);
}

export async function recordCustomerPayment(
  tx: Tx,
  orderId: number,
  p: { amount: number; type: "advance" | "balance" | "refund"; mode: string; ref?: string | null; online?: boolean },
  user: CurrentUser | null,
) {
  const feePct = p.online ? loadConfig().features.paymentGatewayFeePercent : 0;
  const [row] = await tx
    .insert(s.customerPayments)
    .values({
      orderId,
      amountPaise: toPaise(p.amount),
      type: p.type,
      mode: p.mode,
      gatewayFeePaise: toPaise(roundRupee((p.amount * feePct) / 100)),
      date: today(),
      ref: p.ref ?? null,
    })
    .returning();
  await postCustomerPayment(tx, row.id);
  await audit(tx, user?.id ?? null, "create", "customer_payment", row.id, null, { orderId, amount: p.amount, type: p.type });
}

export async function dispatchOrder(tx: Tx, orderId: number, balance: { amount: number; mode: string }, user: CurrentUser) {
  const [order] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId));
  if (!order || order.status !== "ready") throw new Error("Only ready orders can be dispatched");
  if (order.kind === "stock") throw new Error("Stock jobs are sold from Ready stock, not dispatched directly");
  if (balance.amount > 0) await recordCustomerPayment(tx, orderId, { amount: balance.amount, type: "balance", mode: balance.mode }, user);
  const [cust] = order.customerId ? await tx.select().from(s.customers).where(eq(s.customers.id, order.customerId)) : [];
  const [pt] = await tx.select().from(s.productTypes).where(eq(s.productTypes.id, order.productTypeId));
  const c = loadConfig();
  const date = today();
  const fy = financialYear(date, c.business.financialYearStartMonth);
  const seq = await nextCounter(tx, `invoice-${fy}`);
  const number = `${seriesPrefix()}${c.business.invoicePrefix}/${fy}/${String(seq).padStart(4, "0")}`;
  const interState = !!cust?.stateCode && cust.stateCode !== c.business.stateCode;
  const split = gstSplit(toRupees(order.gstPaise), interState);
  const [inv] = await tx
    .insert(s.invoices)
    .values({
      number,
      fy,
      seq,
      orderId,
      placeOfSupply: cust?.stateCode ?? c.business.stateCode,
      hsnCode: pt?.hsnCode ?? "",
      taxablePaise: order.subtotalPaise,
      cgstPaise: toPaise(split.cgst),
      sgstPaise: toPaise(split.sgst),
      igstPaise: toPaise(split.igst),
      totalPaise: order.grandTotalPaise,
      date,
    })
    .returning();
  await postOrderInvoice(tx, inv.id);
  await tx.update(s.orders).set({ status: "dispatched", currentStage: null, dispatchedAt: new Date() }).where(eq(s.orders.id, orderId));
  await audit(tx, user.id, "dispatch", "order", orderId, { status: "ready" }, { status: "dispatched", invoice: number });
  return number;
}

/** Sell a ready-stock item: creates a ready order that can be dispatched + invoiced. */
export async function sellReadyStock(tx: Tx, itemId: number, customerId: number, user: CurrentUser | null, payment?: { amount: number; mode: string; online?: boolean }) {
  const [item] = await tx.select().from(s.readyStock).where(eq(s.readyStock.id, itemId));
  if (!item || item.status === "sold" || item.status === "reserved") throw new Error("Item is not available");
  const [src] = await tx.select().from(s.orders).where(eq(s.orders.id, item.orderId));
  const [cust] = await tx.select().from(s.customers).where(eq(s.customers.id, customerId));
  const { settings } = await getPricingSettings(tx);
  const c = loadConfig();
  const price = toRupees(item.finalPricePaise);
  const rate = settings.gstEnabled ? settings.gstRatePercent / 100 : 0;
  const taxable = settings.priceIncludesGst ? roundRupee(price / (1 + rate)) : price;
  const gst = settings.priceIncludesGst ? price - taxable : roundRupee(price * rate);
  const code = await newOrderCode(tx);
  const [order] = await tx
    .insert(s.orders)
    .values({
      code,
      kind: "readySale",
      customerId,
      sourceOrderId: src.id,
      productTypeId: src.productTypeId,
      materialId: src.materialId,
      width: src.width,
      height: src.height,
      sides: src.sides,
      qty: src.qty,
      rawSqFt: src.rawSqFt,
      chargedSqFt: 0,
      subtotalPaise: toPaise(taxable),
      gstPaise: toPaise(gst),
      grandTotalPaise: toPaise(taxable + gst),
      status: "ready",
      currentStage: "dispatch",
      notes: `Ready stock: ${item.name}${cust?.stateCode && cust.stateCode !== c.business.stateCode ? " (inter-state)" : ""}`,
      createdBy: user?.id ?? null,
    })
    .returning();
  await tx.update(s.readyStock).set({ status: "sold", saleOrderId: order.id, soldAt: new Date() }).where(eq(s.readyStock.id, itemId));
  if (payment && payment.amount > 0) await recordCustomerPayment(tx, order.id, { amount: payment.amount, type: "advance", mode: payment.mode, online: payment.online }, user);
  await audit(tx, user?.id ?? null, "create", "order", order.id, null, { code, readyStockId: itemId });
  return order;
}

export async function openStageRecord(db: Q, orderId: number) {
  const [rec] = await db
    .select()
    .from(s.productionStages)
    .where(and(eq(s.productionStages.orderId, orderId), isNull(s.productionStages.completedAt)))
    .orderBy(desc(s.productionStages.id))
    .limit(1);
  return rec ?? null;
}
