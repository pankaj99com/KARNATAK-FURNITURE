"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema as s } from "@/db";
import { requireAction, ForbiddenError } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { toPaise } from "@/lib/money";
import { recordPurchase, stockOnHand, today } from "../core";
import { postSupplierPayment, postWorkerPayment } from "../ledger";
import {
  assignWorker as assignWorkerSvc,
  completeStage as completeStageSvc,
  createStockJob as createStockJobSvc,
  dispatchOrder,
  qcDecision as qcDecisionSvc,
  recordCustomerPayment,
  startProduction as startProductionSvc,
} from "../orders";
import { form, run, zDate, zId, zNonNeg, zPos, type ActionState } from "../action";

const PROD = ["/admin/production", "/admin/orders", "/admin"];

export async function startProduction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("production.move");
    const f = z.object({ orderId: zId, workerId: zId.optional() }).parse(form(fd));
    const db = await getDb();
    const r = await db.transaction((tx) => startProductionSvc(tx, f.orderId, f.workerId ?? null, user));
    return r.warnings.length ? `Started. Stock warning: ${r.warnings.join("; ")}` : "Production started, material issued";
  }, PROD);
}

export async function assignWorker(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("production.move");
    const f = z.object({ stageRecordId: zId, workerId: zId }).parse(form(fd));
    const db = await getDb();
    await db.transaction((tx) => assignWorkerSvc(tx, f.stageRecordId, f.workerId, user));
    return "Worker assigned";
  }, PROD);
}

export async function completeStage(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("production.move");
    const f = z.object({ stageRecordId: zId, sqFt: zPos.optional(), workerId: zId.optional() }).parse(form(fd));
    const db = await getDb();
    await db.transaction((tx) => completeStageSvc(tx, f.stageRecordId, { sqFt: f.sqFt ?? null, workerId: f.workerId ?? null }, user));
    return "Stage completed";
  }, PROD);
}

export async function qcDecision(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("production.move");
    const f = z.object({ orderId: zId, decision: z.enum(["pass", "fail"]), reworkStageId: z.string().optional() }).parse(form(fd));
    const db = await getDb();
    await db.transaction((tx) => qcDecisionSvc(tx, f.orderId, f.decision === "pass", f.reworkStageId ?? null, user));
    return f.decision === "pass" ? "QC passed – order is ready" : "Sent back for rework";
  }, [...PROD, "/admin/ready-stock"]);
}

export async function dispatch(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("orders.edit");
    const f = z.object({ orderId: zId, amount: zNonNeg.default(0), mode: z.string().min(1) }).parse(form(fd));
    const db = await getDb();
    const inv = await db.transaction((tx) => dispatchOrder(tx, f.orderId, { amount: f.amount, mode: f.mode }, user));
    return `Dispatched. Invoice ${inv}`;
  }, [...PROD, "/admin/finance"]);
}

export async function addCustomerPayment(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("orders.edit");
    const f = z
      .object({ orderId: zId, amount: zPos, type: z.enum(["advance", "balance", "refund"]), mode: z.string().min(1), ref: z.string().max(100).optional() })
      .parse(form(fd));
    const db = await getDb();
    await db.transaction((tx) => recordCustomerPayment(tx, f.orderId, f, user));
    return "Payment recorded";
  }, ["/admin/orders", "/admin/finance"]);
}

export async function cancelOrder(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("orders.edit");
    if (user.role !== "admin") throw new ForbiddenError("Only an admin can cancel orders");
    const f = z.object({ orderId: zId, returnStock: z.enum(["yes", "no"]).default("yes") }).parse(form(fd));
    const db = await getDb();
    await db.transaction(async (tx) => {
      const [o] = await tx.select().from(s.orders).where(eq(s.orders.id, f.orderId));
      if (!o || o.status === "dispatched") throw new Error("Cannot cancel this order");
      if (f.returnStock === "yes") {
        const issued = await tx.select().from(s.stockMovements).where(eq(s.stockMovements.orderId, o.id));
        for (const m of issued.filter((x) => x.type === "issued"))
          await tx.insert(s.stockMovements).values({
            materialId: m.materialId,
            type: "returned",
            quantity: -m.quantity,
            unitCostPaise: m.unitCostPaise,
            valuePaise: -m.valuePaise,
            orderId: o.id,
            date: today(),
            note: "Order cancelled",
          });
      }
      await tx.update(s.orders).set({ status: "cancelled", currentStage: null }).where(eq(s.orders.id, o.id));
      await audit(tx, user.id, "update", "order", o.id, { status: o.status }, { status: "cancelled" });
    });
    return "Order cancelled";
  }, PROD);
}

export async function createStockJob(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("finance.manage");
    const f = z
      .object({
        productTypeId: z.string().min(1),
        materialId: z.string().min(1),
        width: zPos,
        height: zPos,
        sides: z.coerce.number().int().min(1).max(2),
        qty: z.coerce.number().int().min(1).default(1),
        notes: z.string().default(""),
        dueDate: zDate.optional(),
      })
      .parse(form(fd));
    const db = await getDb();
    const o = await db.transaction((tx) => createStockJobSvc(tx, user, { ...f, dueDate: f.dueDate ?? null }));
    return `Stock job ${o.code} created`;
  }, PROD);
}

/* ---------- Workers ---------- */

export async function saveWorker(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("workers.manage");
    const f = z
      .object({
        id: zId.optional(),
        name: z.string().min(2),
        mobile: z.string().optional(),
        primaryStageId: z.string().optional(),
        skillLevel: z.enum(["unskilled", "semiSkilled", "skilled"]),
        joinDate: zDate.optional(),
        active: z.enum(["on"]).optional(),
      })
      .parse(form(fd));
    const db = await getDb();
    const values = { name: f.name, mobile: f.mobile, primaryStageId: f.primaryStageId, skillLevel: f.skillLevel, joinDate: f.joinDate, active: f.id ? f.active === "on" : true };
    if (f.id) {
      await db.update(s.workers).set(values).where(eq(s.workers.id, f.id));
      await audit(db, user.id, "update", "worker", f.id, null, values);
    } else {
      const [w] = await db.insert(s.workers).values(values).returning();
      await audit(db, user.id, "create", "worker", w.id, null, values);
    }
    return "Worker saved";
  }, "/admin/workers");
}

export async function payWorker(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("workers.manage");
    const f = z
      .object({ workerId: zId, amount: zPos, type: z.enum(["payment", "advance"]), mode: z.string().min(1), date: zDate.default(today()), note: z.string().optional() })
      .parse(form(fd));
    const db = await getDb();
    const [row] = await db
      .insert(s.workerPayments)
      .values({ workerId: f.workerId, amountPaise: toPaise(f.amount), type: f.type, mode: f.mode, date: f.date, note: f.note })
      .returning();
    await postWorkerPayment(db, row.id);
    await audit(db, user.id, "create", "worker_payment", row.id, null, f);
    return "Payment recorded";
  }, ["/admin/workers", "/admin/finance"]);
}

/* ---------- Materials ---------- */

export async function addPurchase(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("materials.manage");
    const f = z
      .object({
        materialId: z.string().min(1),
        supplierName: z.string().optional(),
        quantity: zPos,
        unitCost: zNonNeg,
        gstPercent: zNonNeg.max(100).default(18),
        date: zDate.default(today()),
        dueDate: zDate.optional(),
        invoiceRef: z.string().optional(),
        paid: zNonNeg.default(0),
        mode: z.string().min(1),
      })
      .parse(form(fd));
    const db = await getDb();
    await db.transaction(async (tx) => {
      let supplierId: number | null = null;
      if (f.supplierName) {
        const [sup] = await tx.select().from(s.suppliers).where(eq(s.suppliers.name, f.supplierName));
        supplierId = sup?.id ?? (await tx.insert(s.suppliers).values({ name: f.supplierName }).returning())[0].id;
      }
      const p = await recordPurchase(tx, { ...f, supplierId });
      await audit(tx, user.id, "create", "material_purchase", p.id, null, f);
    });
    return "Purchase recorded, stock and average cost updated";
  }, ["/admin/materials", "/admin/price-master"]);
}

export async function paySupplier(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("materials.manage");
    const f = z.object({ purchaseId: zId, amount: zPos, mode: z.string().min(1), date: zDate.default(today()) }).parse(form(fd));
    const db = await getDb();
    const [row] = await db.insert(s.supplierPayments).values({ purchaseId: f.purchaseId, amountPaise: toPaise(f.amount), mode: f.mode, date: f.date }).returning();
    await postSupplierPayment(db, row.id);
    await audit(db, user.id, "create", "supplier_payment", row.id, null, f);
    return "Supplier payment recorded";
  }, ["/admin/materials", "/admin/finance"]);
}

export async function stockAdjustment(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("materials.manage");
    const f = z
      .object({ materialId: z.string().min(1), type: z.enum(["wastage", "adjustment"]), quantity: z.coerce.number().finite(), note: z.string().min(3, "add a reason") })
      .parse(form(fd));
    const qty = f.type === "wastage" ? -Math.abs(f.quantity) : f.quantity;
    const db = await getDb();
    const [m] = await db.select().from(s.materials).where(eq(s.materials.id, f.materialId));
    const [row] = await db
      .insert(s.stockMovements)
      .values({ materialId: f.materialId, type: f.type, quantity: qty, unitCostPaise: m.avgCostPaise, valuePaise: Math.round(qty * m.avgCostPaise), date: today(), note: f.note })
      .returning();
    await audit(db, user.id, "create", "stock_movement", row.id, null, { ...f, onHandBefore: await stockOnHand(db, f.materialId) });
    return "Stock updated";
  }, "/admin/materials");
}
