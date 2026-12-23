"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema as s } from "@/db";
import { requireAction } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { toPaise } from "@/lib/money";
import { BILL_KINDS } from "@/db/schema";
import { today } from "../core";
import { addBillPayment, cancelBill, createBill, itemOnHand } from "../billing";
import { form, run, zDate, zId, zNonNeg, zPos, type ActionState } from "../action";

const BILLING = ["/admin/billing", "/admin/accounts", "/admin/items", "/admin"];

const lineSchema = z
  .object({
    itemId: zId.nullish(),
    materialId: z.string().min(1).nullish(),
    description: z.string().trim().min(1, "describe every line").max(200),
    hsnCode: z.string().trim().max(12).default(""),
    unit: z.string().trim().max(12).default("pcs"),
    quantity: zPos.max(1_000_000),
    rate: zNonNeg.max(100_000_000),
    discountPercent: zNonNeg.max(100).default(0),
    gstRatePercent: z.coerce.number().refine((r) => [0, 0.25, 3, 5, 12, 18, 28, 40].includes(r), "GST rate must be 0, 0.25, 3, 5, 12, 18, 28 or 40"),
  })
  .refine((l) => !(l.itemId && l.materialId), "a line is either an item or a material");

const billSchema = z.object({
  kind: z.enum(BILL_KINDS),
  date: zDate,
  party: z.discriminatedUnion("type", [
    z.object({ type: z.literal("walkin"), name: z.string().max(120).optional(), mobile: z.string().max(20).optional() }),
    z.object({ type: z.literal("ledger"), ledgerId: zId }),
    z.object({
      type: z.literal("new"),
      name: z.string().trim().min(2, "party name is required").max(120),
      mobile: z.string().max(20).optional(),
      address: z.string().max(300).optional(),
      stateCode: z.string().max(4).optional(),
      gstin: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^(\d{2}[A-Z0-9]{13})?$/, "GSTIN must be 15 characters")
        .optional(),
    }),
  ]),
  placeOfSupply: z.string().max(4).nullish(),
  ratesIncludeGst: z.boolean().default(false),
  lines: z.array(lineSchema).min(1, "add at least one line").max(200),
  payments: z.array(z.object({ mode: z.string().min(1), amount: zNonNeg, ref: z.string().max(60).optional() })).max(10).default([]),
  refNumber: z.string().max(60).nullish(),
  againstBillId: zId.nullish(),
  dueDate: zDate.nullish(),
  notes: z.string().max(500).default(""),
});

export async function saveBill(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const raw = JSON.parse(String(fd.get("payload") ?? "{}"));
    const input = billSchema.parse(raw);
    const user = await requireAction(input.kind === "sale" || input.kind === "sale_return" ? "billing.sale" : "billing.purchase");
    if (input.date > today() && user.role !== "admin") throw new Error("Bill date cannot be in the future");
    const db = await getDb();
    const r = await db.transaction((tx) => createBill(tx, input, user));
    const warn = r.warnings.length ? ` Stock warning: ${r.warnings.join("; ")}` : "";
    return { message: `Saved ${r.bill.number}.${warn}`, data: { id: r.bill.id } };
  }, BILLING);
}

export async function addPaymentToBill(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const f = z.object({ billId: zId, mode: z.string().min(1), amount: zPos, date: zDate.default(today()), ref: z.string().max(60).optional() }).parse(form(fd));
    const db = await getDb();
    const [b] = await db.select().from(s.bills).where(eq(s.bills.id, f.billId));
    const user = await requireAction(b && (b.kind === "sale" || b.kind === "sale_return") ? "billing.sale" : "billing.purchase");
    await db.transaction((tx) => addBillPayment(tx, f.billId, f, user));
    return "Payment recorded and posted";
  }, BILLING);
}

export async function cancelBillAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("billing.cancel");
    const f = z.object({ billId: zId, reason: z.string().trim().min(3, "give a reason") }).parse(form(fd));
    const db = await getDb();
    await db.transaction((tx) => cancelBill(tx, f.billId, f.reason, user));
    return "Bill cancelled; stock and accounts reversed";
  }, BILLING);
}

/* ---------- Items ---------- */

export async function saveItem(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("items.manage");
    const f = z
      .object({
        id: zId.optional(),
        sku: z.string().trim().min(1).max(40),
        name: z.string().trim().min(2).max(120),
        category: z.string().trim().max(60).default("General"),
        unit: z.string().trim().max(12).default("pcs"),
        hsnCode: z.string().trim().max(12).default(""),
        gstRatePercent: zNonNeg.max(40).default(18),
        salePrice: zNonNeg,
        purchasePrice: zNonNeg.default(0),
        reorderLevel: zNonNeg.default(0),
        active: z.enum(["on"]).optional(),
      })
      .parse(form(fd));
    const db = await getDb();
    const values = {
      sku: f.sku.toUpperCase(),
      name: f.name,
      category: f.category,
      unit: f.unit,
      hsnCode: f.hsnCode,
      gstRatePercent: f.gstRatePercent,
      salePricePaise: toPaise(f.salePrice),
      purchasePricePaise: toPaise(f.purchasePrice),
      reorderLevel: f.reorderLevel,
      active: f.id ? f.active === "on" : true,
    };
    const [dup] = await db.select().from(s.items).where(eq(s.items.sku, values.sku));
    if (dup && dup.id !== f.id) throw new Error(`SKU ${values.sku} is already used by ${dup.name}`);
    if (f.id) {
      const [before] = await db.select().from(s.items).where(eq(s.items.id, f.id));
      await db.update(s.items).set(values).where(eq(s.items.id, f.id));
      await audit(db, user.id, "update", "item", f.id, before, values);
    } else {
      const [row] = await db
        .insert(s.items)
        .values({ ...values, avgCostPaise: toPaise(f.purchasePrice) })
        .returning();
      await audit(db, user.id, "create", "item", row.id, null, values);
    }
    return "Item saved";
  }, ["/admin/items", "/admin/billing"]);
}

export async function itemStockEntry(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("items.manage");
    const f = z
      .object({
        itemId: zId,
        type: z.enum(["opening", "adjustment"]),
        quantity: z.coerce.number().finite().refine((q) => q !== 0, "quantity cannot be 0"),
        unitCost: zNonNeg.optional(),
        date: zDate.default(today()),
        note: z.string().trim().min(3, "add a reason").max(200),
      })
      .parse(form(fd));
    if (f.type === "opening" && f.quantity < 0) throw new Error("Opening stock must be positive");
    const db = await getDb();
    await db.transaction(async (tx) => {
      const [item] = await tx.select().from(s.items).where(eq(s.items.id, f.itemId));
      if (!item) throw new Error("Item not found");
      const cost = f.type === "opening" && f.unitCost != null ? toPaise(f.unitCost) : item.avgCostPaise;
      if (f.type === "opening") {
        const onHand = Math.max(await itemOnHand(tx, item.id), 0);
        const avg = Math.round((onHand * item.avgCostPaise + f.quantity * cost) / (onHand + f.quantity));
        await tx.update(s.items).set({ avgCostPaise: avg }).where(eq(s.items.id, item.id));
      }
      const [row] = await tx
        .insert(s.itemMovements)
        .values({ itemId: item.id, type: f.type, quantity: f.quantity, unitCostPaise: cost, valuePaise: Math.round(f.quantity * cost), date: f.date, note: f.note })
        .returning();
      await audit(tx, user.id, "create", "item_movement", row.id, null, f);
    });
    return "Stock updated";
  }, ["/admin/items"]);
}
