"use server";

import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema as s, type DB } from "@/db";
import { loadConfig } from "@/lib/config";
import { toPaise } from "@/lib/money";
import { priceOnly } from "@/lib/calc/pricing";
import { audit } from "@/lib/audit";
import { quoteFromDb } from "../core";
import { newOrderCode, sellReadyStock } from "../orders";
import { zPos } from "../action";

function storeEnabled() {
  if (!loadConfig().features.onlineStore) throw new Error("The online store is not enabled.");
}

const configured = z.object({
  productTypeId: z.string().min(1),
  materialId: z.string().min(1),
  width: zPos.max(30),
  height: zPos.max(30),
  sides: z.coerce.number().int().min(1).max(2),
  qty: z.coerce.number().int().min(1).max(20),
});

async function assertSellable(db: Pick<DB, "select">, productTypeId: string, materialId: string) {
  const [pt] = await db.select().from(s.productTypes).where(and(eq(s.productTypes.id, productTypeId), eq(s.productTypes.active, true), eq(s.productTypes.showOnStore, true)));
  const [m] = await db.select().from(s.materials).where(and(eq(s.materials.id, materialId), eq(s.materials.active, true), eq(s.materials.kind, "board")));
  if (!pt || !m) throw new Error("This product is not available online.");
}

/** Public live price for the configurator: prices only, never costs. */
export async function storePrice(input: unknown) {
  storeEnabled();
  const q = configured.parse(input);
  const db = await getDb();
  await assertSellable(db, q.productTypeId, q.materialId);
  const r = await quoteFromDb(db, q);
  const p = priceOnly(r.breakdown);
  return { chargedSqFt: p.chargedSqFt, rawSqFt: p.rawSqFt, rate: p.storeRatePerSqFt, subtotal: p.subtotal, gst: p.gst, grandTotal: p.grandTotal, advanceDue: p.advanceDue };
}

const cartSchema = z.object({
  customer: z.object({
    name: z.string().min(2).max(120),
    mobile: z.string().regex(/^[+\d][\d\s-]{9,16}$/, "enter a valid mobile number"),
    email: z.string().email().optional().or(z.literal("")),
    address: z.string().min(5).max(400),
    stateCode: z.string().max(4).optional().or(z.literal("")),
  }),
  items: z
    .array(z.union([configured.extend({ type: z.literal("custom") }), z.object({ type: z.literal("ready"), readyStockId: z.coerce.number().int().positive() })]))
    .min(1)
    .max(10),
  website: z.string().max(0).optional(), // honeypot
});

export type CheckoutResult = { ok: true; orders: { code: string; total: number; advanceDue: number }[] } | { ok: false; error: string };

export async function checkout(input: unknown): Promise<CheckoutResult> {
  try {
    storeEnabled();
    const data = cartSchema.parse(input);
    const c = loadConfig();
    const db = await getDb();
    const created = await db.transaction(async (tx) => {
      let [cust] = await tx.select().from(s.customers).where(eq(s.customers.mobile, data.customer.mobile));
      if (!cust)
        [cust] = await tx
          .insert(s.customers)
          .values({
            name: data.customer.name,
            mobile: data.customer.mobile,
            email: data.customer.email || null,
            address: data.customer.address,
            stateCode: data.customer.stateCode || c.business.stateCode,
            source: "website",
          })
          .returning();
      const out: { code: string; total: number; advanceDue: number }[] = [];
      for (const it of data.items) {
        if (it.type === "ready") {
          const [item] = await tx.select().from(s.readyStock).where(eq(s.readyStock.id, it.readyStockId));
          if (!item || item.status !== "published" || !c.features.readyStockStore) throw new Error("A ready-stock item in your cart is no longer available.");
          const o = await sellReadyStock(tx, it.readyStockId, cust.id, null);
          out.push({ code: o.code, total: o.grandTotalPaise / 100, advanceDue: o.grandTotalPaise / 100 });
          continue;
        }
        await assertSellable(tx, it.productTypeId, it.materialId);
        const r = await quoteFromDb(tx, { ...it, customerStateCode: cust.stateCode });
        const [pt] = await tx.select().from(s.productTypes).where(eq(s.productTypes.id, it.productTypeId));
        const code = await newOrderCode(tx);
        const [o] = await tx
          .insert(s.orders)
          .values({
            code,
            kind: "store",
            customerId: cust.id,
            productTypeId: it.productTypeId,
            materialId: it.materialId,
            width: it.width,
            height: it.height,
            sides: it.sides,
            qty: it.qty,
            rawSqFt: r.breakdown.rawSqFt,
            chargedSqFt: r.breakdown.chargedSqFt,
            subtotalPaise: toPaise(r.breakdown.taxable),
            gstPaise: toPaise(r.breakdown.gst),
            grandTotalPaise: toPaise(r.breakdown.grandTotal),
            costSnapshot: { stages: pt.stages, breakdown: r.breakdown, overheadSource: r.overhead.source },
            notes: "Online store order – confirm measurements and advance before starting",
          })
          .returning();
        await audit(tx, null, "create", "order", o.id, null, { code, source: "store" });
        out.push({ code, total: r.breakdown.grandTotal, advanceDue: r.breakdown.advanceDue });
      }
      return out;
    });
    return { ok: true, orders: created };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0].message };
    return { ok: false, error: e instanceof Error ? e.message : "Could not place the order" };
  }
}

export type TrackResult = { ok: false; error: string } | { ok: true; code: string; status: string; stage: string; dueDate: string | null; total: number; paid: number; placed: string };

/** Public tracking: needs order number AND the last 4 digits of the mobile used. */
export async function track(code: string, mobileLast4: string): Promise<TrackResult> {
  storeEnabled();
  if (!/^[\w-]{3,20}$/.test(code) || !/^\d{4}$/.test(mobileLast4)) return { ok: false, error: "Enter the order number and the last 4 digits of your mobile." };
  const db = await getDb();
  const [o] = await db.select().from(s.orders).where(eq(s.orders.code, code.toUpperCase()));
  const [cust] = o?.customerId ? await db.select().from(s.customers).where(eq(s.customers.id, o.customerId)) : [];
  if (!o || !cust || !cust.mobile.replace(/\D/g, "").endsWith(mobileLast4)) return { ok: false, error: "No order found with those details." };
  const stages = await db.select().from(s.labourStages).where(inArray(s.labourStages.id, o.currentStage ? [o.currentStage] : ["-"]));
  const pays = await db.select().from(s.customerPayments).where(eq(s.customerPayments.orderId, o.id));
  const paid = pays.reduce((t, p) => t + (p.type === "refund" ? -p.amountPaise : p.amountPaise), 0) / 100;
  const stage =
    o.status === "open"
      ? "Order received"
      : o.status === "dispatched"
        ? "Dispatched"
        : o.status === "cancelled"
          ? "Cancelled"
          : o.currentStage === "qc"
            ? "Quality check"
            : o.currentStage === "dispatch"
              ? "Ready for delivery"
              : (stages[0]?.name ?? "In production");
  return { ok: true, code: o.code, status: o.status, stage, dueDate: o.dueDate, total: o.grandTotalPaise / 100, paid, placed: o.createdAt.toISOString().slice(0, 10) };
}
