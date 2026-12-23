"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema as s } from "@/db";
import { loadConfig } from "@/lib/config";
import { requireAction } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { toPaise } from "@/lib/money";
import { discountDecision, priceOnly } from "@/lib/calc/pricing";
import { nextCounter, quoteFromDb, today } from "../core";
import { createOrderFromQuote } from "../orders";
import { customerLedger } from "../ledger";
import { form, run, zDate, zId, zNonNeg, zPos, type ActionState } from "../action";

const customerFields = {
  name: z.string().min(2).max(120),
  mobile: z.string().regex(/^[+\d][\d\s-]{6,16}$/, "enter a valid mobile number"),
  email: z.string().email().optional(),
  address: z.string().max(300).optional(),
  stateCode: z.string().max(4).optional(),
  gstin: z.string().max(20).optional(),
  source: z.enum(["walk-in", "website", "social", "referral", "other"]).default("walk-in"),
};

export async function createEnquiry(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("sales.manage");
    const f = z
      .object({ ...customerFields, productTypeId: z.string().optional(), notes: z.string().max(2000).default(""), nextActionAt: zDate.optional() })
      .parse(form(fd));
    const db = await getDb();
    await db.transaction(async (tx) => {
      let [cust] = await tx.select().from(s.customers).where(eq(s.customers.mobile, f.mobile));
      if (!cust)
        [cust] = await tx
          .insert(s.customers)
          .values({ name: f.name, mobile: f.mobile, email: f.email, address: f.address, stateCode: f.stateCode ?? loadConfig().business.stateCode, gstin: f.gstin, source: f.source, createdBy: user.id })
          .returning();
      await customerLedger(tx, cust.id);
      const [e] = await tx
        .insert(s.enquiries)
        .values({ customerId: cust.id, productTypeId: f.productTypeId, notes: f.notes, nextActionAt: f.nextActionAt, ownerId: user.id })
        .returning();
      await audit(tx, user.id, "create", "enquiry", e.id, null, e);
    });
    return "Enquiry saved";
  }, "/admin/enquiries");
}

export async function updateEnquiry(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("sales.manage");
    const f = z
      .object({
        id: zId,
        status: z.enum(["new", "contacted", "quoted", "converted", "lost"]),
        lostReason: z.string().max(300).optional(),
        nextActionAt: zDate.optional(),
        notes: z.string().max(2000).optional(),
      })
      .parse(form(fd));
    if (f.status === "lost" && !f.lostReason) throw new Error("Give a reason for a lost enquiry");
    const db = await getDb();
    const [before] = await db.select().from(s.enquiries).where(eq(s.enquiries.id, f.id));
    await db
      .update(s.enquiries)
      .set({ status: f.status, lostReason: f.lostReason ?? null, nextActionAt: f.nextActionAt ?? null, notes: f.notes ?? before.notes, lastActionAt: new Date() })
      .where(eq(s.enquiries.id, f.id));
    await audit(db, user.id, "update", "enquiry", f.id, before, f);
    return "Enquiry updated";
  }, ["/admin/enquiries", "/admin"]);
}

export async function updateCustomer(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("sales.manage");
    const f = z.object({ id: zId, ...customerFields, mobile: z.union([customerFields.mobile, z.literal("")]).default("") }).parse(form(fd));
    const db = await getDb();
    const [before] = await db.select().from(s.customers).where(eq(s.customers.id, f.id));
    const { id, ...rest } = f;
    await db.update(s.customers).set(rest).where(eq(s.customers.id, id));
    await customerLedger(db, id);
    await audit(db, user.id, "update", "customer", id, before, rest);
    return "Customer updated";
  }, "/admin/customers");
}

const quoteSchema = z.object({
  productTypeId: z.string().min(1),
  materialId: z.string().min(1),
  width: zPos.max(100),
  height: zPos.max(100),
  sides: z.coerce.number().int().min(1).max(2),
  qty: z.coerce.number().int().min(1).max(500).default(1),
  discountPercent: zNonNeg.max(100).default(0),
  deliveryCharge: zNonNeg.default(0),
  installationCharge: zNonNeg.default(0),
});

/** Live price for the quote builder. Non-admins get prices only (never costs). */
export async function previewQuote(input: unknown, customerStateCode?: string | null) {
  const user = await requireAction("price.view");
  const q = quoteSchema.parse(input);
  const db = await getDb();
  const r = await quoteFromDb(db, { ...q, customerStateCode });
  const decision = discountDecision(r.breakdown, user.role, r.pricing.maxDiscountPercent);
  return {
    price: priceOnly(r.breakdown),
    cost: can(user.role, "costs.view") ? r.breakdown : null,
    overhead: can(user.role, "costs.view") ? r.overhead : null,
    decision,
  };
}

export async function saveQuote(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = 0;
  const res = await run(async () => {
    const user = await requireAction("sales.manage");
    const raw = form(fd);
    const q = quoteSchema.parse(raw);
    const meta = z
      .object({ customerId: zId, enquiryId: zId.optional(), finishNote: z.string().max(500).default(""), reviseOf: zId.optional() })
      .parse(raw);
    const db = await getDb();
    id = await db.transaction(async (tx) => {
      const [cust] = await tx.select().from(s.customers).where(eq(s.customers.id, meta.customerId));
      if (!cust) throw new Error("Customer not found");
      const r = await quoteFromDb(tx, { ...q, customerStateCode: cust.stateCode });
      const decision = discountDecision(r.breakdown, user.role, r.pricing.maxDiscountPercent);
      if (decision === "blocked") throw new Error("Price is below cost. Only an admin can save this quote.");
      let code: string;
      let version = 1;
      if (meta.reviseOf) {
        const [old] = await tx.select().from(s.quotes).where(eq(s.quotes.id, meta.reviseOf));
        if (!old) throw new Error("Original quote not found");
        if (old.status === "accepted") throw new Error("Accepted quotes cannot be revised");
        code = old.code;
        version = old.version + 1;
        await tx.update(s.quotes).set({ status: "superseded" }).where(eq(s.quotes.id, old.id));
      } else {
        code = `${loadConfig().business.quotePrefix}-${String(await nextCounter(tx, "quote")).padStart(4, "0")}`;
      }
      const validUntil = new Date(Date.now() + r.pricing.quoteValidDays * 86_400_000).toISOString().slice(0, 10);
      const [row] = await tx
        .insert(s.quotes)
        .values({
          code,
          version,
          enquiryId: meta.enquiryId,
          customerId: cust.id,
          productTypeId: q.productTypeId,
          materialId: q.materialId,
          width: q.width,
          height: q.height,
          sides: q.sides,
          qty: q.qty,
          finishNote: meta.finishNote,
          rawSqFt: r.breakdown.rawSqFt,
          chargedSqFt: r.breakdown.chargedSqFt,
          discountPercent: q.discountPercent,
          approvalStatus: decision === "needsApproval" ? "pending" : "none",
          breakdown: { ...r.breakdown, overheadSource: r.overhead.source, overheadMonth: r.overhead.month },
          subtotalPaise: toPaise(r.breakdown.taxable),
          gstPaise: toPaise(r.breakdown.gst),
          grandTotalPaise: toPaise(r.breakdown.grandTotal),
          validUntil,
          createdBy: user.id,
        })
        .returning();
      if (meta.enquiryId) await tx.update(s.enquiries).set({ status: "quoted", lastActionAt: new Date() }).where(eq(s.enquiries.id, meta.enquiryId));
      await audit(tx, user.id, "create", "quote", row.id, null, { code, version, total: r.breakdown.grandTotal });
      return row.id;
    });
    return "Quote saved";
  }, ["/admin/quotes", "/admin/enquiries"]);
  if (res?.ok && id) redirect(`/admin/quotes/${id}`);
  return res;
}

export async function setQuoteStatus(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("sales.manage");
    const f = z.object({ id: zId, status: z.enum(["sent", "rejected"]) }).parse(form(fd));
    const db = await getDb();
    const [q] = await db.select().from(s.quotes).where(eq(s.quotes.id, f.id));
    if (!q || ["accepted", "superseded"].includes(q.status)) throw new Error("Quote cannot be changed");
    if (f.status === "sent" && q.approvalStatus === "pending") throw new Error("Needs admin approval before sending");
    await db.update(s.quotes).set({ status: f.status }).where(eq(s.quotes.id, f.id));
    await audit(db, user.id, "update", "quote", f.id, { status: q.status }, { status: f.status });
    return `Quote marked ${f.status}`;
  }, "/admin/quotes");
}

export async function approveQuote(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("discount.approve");
    const f = z.object({ id: zId }).parse(form(fd));
    const db = await getDb();
    await db.update(s.quotes).set({ approvalStatus: "approved", approvedBy: user.id }).where(eq(s.quotes.id, f.id));
    await audit(db, user.id, "approve", "quote", f.id);
    return "Approved";
  }, ["/admin/quotes", "/admin"]);
}

export async function acceptQuote(_: ActionState, fd: FormData): Promise<ActionState> {
  let orderId = 0;
  const res = await run(async () => {
    const user = await requireAction("orders.edit");
    const f = z.object({ id: zId, advance: zNonNeg.default(0), mode: z.string().min(1), dueDate: zDate.optional() }).parse(form(fd));
    const db = await getDb();
    const [q] = await db.select().from(s.quotes).where(eq(s.quotes.id, f.id));
    if (q && q.validUntil < today()) throw new Error("Quote has expired; revise it to refresh prices");
    const order = await db.transaction((tx) => createOrderFromQuote(tx, f.id, user, { amount: f.advance, mode: f.mode, dueDate: f.dueDate ?? null }));
    orderId = order.id;
    return `Order ${order.code} created`;
  }, ["/admin/quotes", "/admin/orders"]);
  if (res?.ok && orderId) redirect(`/admin/orders/${orderId}`);
  return res;
}
