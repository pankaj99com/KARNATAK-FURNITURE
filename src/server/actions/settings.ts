"use server";

import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema as s } from "@/db";
import { loadConfig } from "@/lib/config";
import { requireAction } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { toPaise } from "@/lib/money";
import { getOverheadRate, getSetting, thisMonth, today, type PricingRow, type TaxRow } from "../core";
import { sellReadyStock } from "../orders";
import { postExpense, postSalaryPayment, unpost } from "../ledger";
import { form, run, zDate, zId, zNonNeg, zPos, type ActionState } from "../action";

/* ---------- Expenses, staff, assets ---------- */

export async function addExpense(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("finance.manage");
    const c = loadConfig();
    const f = z
      .object({
        date: zDate.default(today()),
        category: z.enum(c.expenseCategories as [string, ...string[]]),
        description: z.string().max(300).default(""),
        amount: zPos,
        gst: zNonNeg.default(0),
        mode: z.string().min(1),
        receiptRef: z.string().max(100).optional(),
      })
      .parse(form(fd));
    const db = await getDb();
    const [row] = await db
      .insert(s.expenses)
      .values({ date: f.date, category: f.category, description: f.description, amountPaise: toPaise(f.amount), gstPaise: toPaise(f.gst), mode: f.mode, receiptRef: f.receiptRef, createdBy: user.id })
      .returning();
    await postExpense(db, row.id);
    await audit(db, user.id, "create", "expense", row.id, null, f);
    return "Expense added";
  }, ["/admin/expenses", "/admin/finance", "/admin"]);
}

export async function deleteExpense(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("finance.manage");
    const { id } = z.object({ id: zId }).parse(form(fd));
    const db = await getDb();
    const [before] = await db.select().from(s.expenses).where(eq(s.expenses.id, id));
    await db.delete(s.expenses).where(eq(s.expenses.id, id));
    await unpost(db, "expense", id);
    await audit(db, user.id, "delete", "expense", id, before);
    return "Expense deleted";
  }, ["/admin/expenses", "/admin/finance"]);
}

export async function saveStaff(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("finance.manage");
    const c = loadConfig();
    const f = z
      .object({
        id: zId.optional(),
        name: z.string().min(2),
        role: z.enum(c.staffRoles.map((r) => r.name) as [string, ...string[]]),
        monthlySalary: zNonNeg,
        joinDate: zDate,
        leaveDate: zDate.optional(),
      })
      .parse(form(fd));
    const skillLevel = c.staffRoles.find((r) => r.name === f.role)!.skillLevel;
    const values = { name: f.name, role: f.role, skillLevel, monthlySalaryPaise: toPaise(f.monthlySalary), joinDate: f.joinDate, leaveDate: f.leaveDate ?? null, active: !f.leaveDate };
    const db = await getDb();
    if (f.id) {
      const [before] = await db.select().from(s.staff).where(eq(s.staff.id, f.id));
      await db.update(s.staff).set(values).where(eq(s.staff.id, f.id));
      await audit(db, user.id, "update", "staff", f.id, before, values);
    } else {
      const [row] = await db.insert(s.staff).values(values).returning();
      await audit(db, user.id, "create", "staff", row.id, null, values);
    }
    return "Staff saved";
  }, ["/admin/staff", "/admin/finance", "/admin"]);
}

export async function paySalary(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("finance.manage");
    const f = z.object({ staffId: zId, month: z.string().regex(/^\d{4}-\d{2}$/), amount: zPos, mode: z.string().min(1), date: zDate.default(today()) }).parse(form(fd));
    const db = await getDb();
    const [row] = await db.insert(s.salaryPayments).values({ staffId: f.staffId, month: f.month, amountPaise: toPaise(f.amount), mode: f.mode, date: f.date }).returning();
    await postSalaryPayment(db, row.id);
    await audit(db, user.id, "create", "salary_payment", row.id, null, f);
    return "Salary payment recorded";
  }, ["/admin/staff", "/admin/finance"]);
}

export async function saveAsset(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("finance.manage");
    const f = z
      .object({ name: z.string().min(2), cost: zPos, salvage: zNonNeg.default(0), usefulLifeMonths: z.coerce.number().int().min(1).max(600), purchaseDate: zDate })
      .parse(form(fd));
    const db = await getDb();
    const [row] = await db
      .insert(s.fixedAssets)
      .values({ name: f.name, costPaise: toPaise(f.cost), salvagePaise: toPaise(f.salvage), usefulLifeMonths: f.usefulLifeMonths, purchaseDate: f.purchaseDate })
      .returning();
    await audit(db, user.id, "create", "fixed_asset", row.id, null, f);
    return "Asset added";
  }, ["/admin/staff", "/admin/finance"]);
}

/* ---------- Price master ---------- */

async function writeSetting(key: "pricing" | "tax", value: unknown, userId: number) {
  const db = await getDb();
  const before = await getSetting(db, key);
  await db.insert(s.settings).values({ key, value }).onConflictDoUpdate({ target: s.settings.key, set: { value, updatedAt: new Date() } });
  await db.insert(s.priceRules).values({ key, value, changedBy: userId });
  await audit(db, userId, "update", "settings", key, before, value);
}

export async function savePricing(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("price.edit");
    const db = await getDb();
    const cur = await getSetting<PricingRow>(db, "pricing");
    const curTax = await getSetting<TaxRow>(db, "tax");
    const f = z
      .object({
        method: z.enum(["markupOnCost", "marginOnPrice"]),
        markupPercent: zNonNeg.max(500),
        targetMarginPercent: zNonNeg.max(90),
        minMarginPercent: zNonNeg.max(90),
        roundTo: zPos,
        defaultOverheadPerSqFt: zNonNeg,
        overheadMode: z.enum(["previousMonthAllocation", "fixed"]),
        overheadLookbackMonths: z.coerce.number().int().min(1).max(12),
        advancePercent: zNonNeg.max(100),
        salesMaxDiscount: zNonNeg.max(100),
        quoteValidDays: z.coerce.number().int().min(1).max(365),
        gstEnabled: z.enum(["on"]).optional(),
        gstRatePercent: zNonNeg.max(100),
        priceIncludesGst: z.enum(["on"]).optional(),
      })
      .parse(form(fd));
    const pricing: PricingRow = {
      ...cur,
      method: f.method,
      markupPercent: f.markupPercent,
      targetMarginPercent: f.targetMarginPercent,
      minMarginPercent: f.minMarginPercent,
      roundTo: f.roundTo,
      defaultOverheadPerSqFt: f.defaultOverheadPerSqFt,
      overheadMode: f.overheadMode,
      overheadLookbackMonths: f.overheadLookbackMonths,
      advancePercent: f.advancePercent,
      quoteValidDays: f.quoteValidDays,
      maxDiscountPercent: { ...cur.maxDiscountPercent, sales: f.salesMaxDiscount },
    };
    const tax: TaxRow = { ...curTax, gstEnabled: f.gstEnabled === "on", gstRatePercent: f.gstRatePercent, priceIncludesGst: f.priceIncludesGst === "on" };
    await writeSetting("pricing", pricing, user.id);
    await writeSetting("tax", tax, user.id);
    await getOverheadRate(db, thisMonth(), { recompute: true });
    return "Pricing saved";
  }, ["/admin/price-master", "/"]);
}

export async function recomputeOverhead(): Promise<ActionState> {
  return run(async () => {
    await requireAction("price.edit");
    const db = await getDb();
    const r = await getOverheadRate(db, thisMonth(), { recompute: true });
    return `Overhead for ${r.month}: ${r.rate.toFixed(2)} per sq ft (${r.source})`;
  }, ["/admin/price-master", "/"]);
}

export async function saveLabourRate(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("price.edit");
    const f = z.object({ id: z.string().min(1), name: z.string().min(1), rate: zNonNeg }).parse(form(fd));
    const db = await getDb();
    const [before] = await db.select().from(s.labourStages).where(eq(s.labourStages.id, f.id));
    if (before) await db.update(s.labourStages).set({ name: f.name, ratePaise: toPaise(f.rate) }).where(eq(s.labourStages.id, f.id));
    else await db.insert(s.labourStages).values({ id: f.id, name: f.name, ratePaise: toPaise(f.rate), sort: 99 });
    await db.insert(s.priceRules).values({ key: `labour.${f.id}`, value: f.rate, changedBy: user.id });
    await audit(db, user.id, before ? "update" : "create", "labour_stage", f.id, before, f);
    return "Labour rate saved (running jobs keep their old rate)";
  }, "/admin/price-master");
}

export async function saveMaterial(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("price.edit");
    const f = z
      .object({
        id: z.string().regex(/^[a-z0-9-]+$/, "lowercase letters, digits and dashes"),
        name: z.string().min(1),
        unit: z.string().min(1),
        kind: z.enum(["board", "hardware", "consumable"]),
        avgCost: zNonNeg,
        wastagePercent: zNonNeg.max(100),
        reorderLevel: zNonNeg,
        gstRatePercent: zNonNeg.max(100),
        active: z.enum(["on"]).optional(),
      })
      .parse(form(fd));
    const db = await getDb();
    const [before] = await db.select().from(s.materials).where(eq(s.materials.id, f.id));
    const values = {
      name: f.name,
      unit: f.unit,
      kind: f.kind,
      avgCostPaise: toPaise(f.avgCost),
      wastagePercent: f.wastagePercent,
      reorderLevel: f.reorderLevel,
      gstRatePercent: f.gstRatePercent,
      active: before ? f.active === "on" : true,
    };
    if (before) await db.update(s.materials).set(values).where(eq(s.materials.id, f.id));
    else await db.insert(s.materials).values({ id: f.id, ...values });
    await db.insert(s.priceRules).values({ key: `material.${f.id}`, value: f.avgCost, changedBy: user.id });
    await audit(db, user.id, before ? "update" : "create", "material", f.id, before, values);
    return "Material saved";
  }, ["/admin/price-master", "/admin/materials", "/"]);
}

export async function saveProductType(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("price.edit");
    const f = z
      .object({
        id: z.string().regex(/^[a-z0-9-]+$/, "lowercase letters, digits and dashes"),
        name: z.string().min(1),
        sizeRule: z.string().default("width x height"),
        complexity: zPos.max(5),
        minSqFt: zNonNeg,
        leadTimeWeeks: z.string().default(""),
        hsnCode: z.string().default(""),
        stages: z.string().min(1),
        description: z.string().default(""),
        showOnStore: z.enum(["on"]).optional(),
      })
      .parse(form(fd));
    const db = await getDb();
    const known = new Set((await db.select().from(s.labourStages)).map((l) => l.id));
    const stages = f.stages
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const unknown = stages.filter((x) => !known.has(x));
    if (unknown.length) throw new Error(`Unknown stages: ${unknown.join(", ")}`);
    const [before] = await db.select().from(s.productTypes).where(eq(s.productTypes.id, f.id));
    const values = { name: f.name, sizeRule: f.sizeRule, complexity: f.complexity, minSqFt: f.minSqFt, leadTimeWeeks: f.leadTimeWeeks, hsnCode: f.hsnCode, stages, description: f.description, showOnStore: f.showOnStore === "on" };
    if (before) await db.update(s.productTypes).set(values).where(eq(s.productTypes.id, f.id));
    else await db.insert(s.productTypes).values({ id: f.id, ...values });
    await audit(db, user.id, before ? "update" : "create", "product_type", f.id, before, values);
    return "Product type saved";
  }, ["/admin/price-master", "/"]);
}

export async function saveBomLine(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("price.edit");
    const f = z
      .object({ productTypeId: z.string().min(1), materialId: z.string().min(1), basis: z.enum(["perSqFt", "perItem"]), quantity: zNonNeg })
      .parse(form(fd));
    const db = await getDb();
    const existing = (await db.select().from(s.bomLines).where(eq(s.bomLines.productTypeId, f.productTypeId))).find((b) => b.materialId === f.materialId);
    if (existing && f.quantity === 0) await db.delete(s.bomLines).where(eq(s.bomLines.id, existing.id));
    else if (existing) await db.update(s.bomLines).set({ basis: f.basis, quantity: f.quantity }).where(eq(s.bomLines.id, existing.id));
    else if (f.quantity > 0) await db.insert(s.bomLines).values(f);
    await audit(db, user.id, "update", "bom_line", `${f.productTypeId}:${f.materialId}`, existing ?? null, f);
    return f.quantity === 0 ? "BOM line removed" : "BOM line saved";
  }, "/admin/price-master");
}

/* ---------- Ready stock ---------- */

export async function setReadyStockStatus(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("store.manage");
    const f = z.object({ id: zId, status: z.enum(["in_stock", "published"]) }).parse(form(fd));
    const db = await getDb();
    const [item] = await db.select().from(s.readyStock).where(eq(s.readyStock.id, f.id));
    if (!item || item.status === "sold" || item.status === "reserved") throw new Error("Item is not available");
    await db.update(s.readyStock).set({ status: f.status }).where(eq(s.readyStock.id, f.id));
    await audit(db, user.id, "update", "ready_stock", f.id, { status: item.status }, { status: f.status });
    return "Updated";
  }, ["/admin/ready-stock", "/ready"]);
}

export async function sellReadyStockInStore(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("orders.edit");
    const f = z.object({ itemId: zId, customerId: zId, amount: zNonNeg.default(0), mode: z.string().min(1) }).parse(form(fd));
    const db = await getDb();
    const o = await db.transaction((tx) => sellReadyStock(tx, f.itemId, f.customerId, user, { amount: f.amount, mode: f.mode }));
    return `Order ${o.code} created – dispatch it from Orders`;
  }, ["/admin/ready-stock", "/admin/orders"]);
}

/* ---------- Users ---------- */

export async function saveUser(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const admin = await requireAction("users.manage");
    const f = z
      .object({
        id: zId.optional(),
        name: z.string().min(2),
        email: z.string().email(),
        role: z.enum(["admin", "accounts", "cashier", "sales", "store", "supervisor", "worker"]),
        stageIds: z.string().optional(),
        workerId: zId.optional(),
        active: z.enum(["on"]).optional(),
        resetPassword: z.enum(["on"]).optional(),
      })
      .parse(form(fd));
    if (f.role === "worker" && !f.workerId) throw new Error("Link a worker record for worker logins");
    const db = await getDb();
    const stageIds = (f.stageIds ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const values = { name: f.name, email: f.email.toLowerCase(), role: f.role, stageIds, workerId: f.workerId ?? null };
    let temp: string | null = null;
    if (f.id) {
      const [before] = await db.select().from(s.users).where(eq(s.users.id, f.id));
      if (f.id === admin.id && (f.role !== "admin" || f.active !== "on")) throw new Error("You cannot demote or deactivate yourself");
      const patch: Partial<typeof s.users.$inferInsert> = { ...values, active: f.active === "on", sessionVersion: before.sessionVersion + 1 };
      if (f.resetPassword === "on") {
        temp = crypto.randomBytes(9).toString("base64url");
        patch.passwordHash = await bcrypt.hash(temp, 10);
        patch.mustChangePassword = true;
      }
      await db.update(s.users).set(patch).where(eq(s.users.id, f.id));
      await audit(db, admin.id, "update", "user", f.id, { ...before, passwordHash: undefined }, values);
    } else {
      temp = crypto.randomBytes(9).toString("base64url");
      const [u] = await db
        .insert(s.users)
        .values({ ...values, passwordHash: await bcrypt.hash(temp, 10), mustChangePassword: true })
        .returning();
      await audit(db, admin.id, "create", "user", u.id, null, values);
    }
    return temp ? `Saved. Temporary password (share once): ${temp}` : "User saved";
  }, "/admin/users");
}
