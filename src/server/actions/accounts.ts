"use server";

import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema as s } from "@/db";
import { VOUCHER_TYPES } from "@/db/schema";
import { requireAction } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { loadConfig } from "@/lib/config";
import { toPaise } from "@/lib/money";
import { stateCodeOf } from "@/lib/gst-states";
import { deleteVoucher, ensureChartOfAccounts, postVoucher, rebuildBooks } from "../ledger";
import { importTallyMasters } from "../tally-import";
import { importOpeningBalances } from "../opening-import";
import { importStock } from "../stock-import";
import { today } from "../core";
import { readTableFile } from "@/lib/table";
import { form, run, zDate, zId, zNonNeg, type ActionState } from "../action";

const ACC = ["/admin/accounts", "/admin"];

async function uploaded(fd: FormData) {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Choose a file to upload");
  if (file.size > 20 * 1024 * 1024) throw new Error("File is larger than 20 MB");
  return { name: file.name, sheets: readTableFile(file.name, new Uint8Array(await file.arrayBuffer())) };
}

const money = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export async function importOpeningBalancesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("accounts.import");
    const f = z
      .object({
        signedMeans: z.enum(["negativeIsDr", "positiveIsDr"]).default("negativeIsDr"),
        closeProfitAndLoss: z.enum(["on"]).optional(),
        createMissing: z.enum(["on"]).optional(),
        preview: z.enum(["on"]).optional(),
      })
      .parse(form(fd));
    const file = await uploaded(fd);
    const db = await getDb();
    const r = await importOpeningBalances(db, file.sheets, { signedMeans: f.signedMeans, closeProfitAndLoss: f.closeProfitAndLoss === "on", createMissing: f.createMissing === "on", preview: f.preview === "on" });
    if (f.preview !== "on") await audit(db, user.id, "update", "opening_balances", file.name, null, { ...r, sample: undefined });
    const diff = r.totalDr - r.totalCr;
    const parts = [
      `${f.preview === "on" ? "PREVIEW (nothing saved)" : "Saved"}: ${r.updated} ledgers from sheet "${r.sheet}"${r.created ? `, ${r.created} new ledgers created` : ""}.`,
      `Total Dr ${money(r.totalDr)}, Cr ${money(r.totalCr)}${diff ? ` – difference ${money(Math.abs(diff))} ${diff > 0 ? "Dr" : "Cr"}` : " – balanced"}.`,
      r.toProfitAndLoss ? `Income/expense of ${money(Math.abs(r.toProfitAndLoss))} ${r.toProfitAndLoss > 0 ? "Dr" : "Cr"} moved into Profit & Loss A/c.` : "",
      r.stockLines.length ? `Stock lines not used (upload stock separately): ${r.stockLines.slice(0, 3).join("; ")}.` : "",
      r.unmatched.length ? `${r.unmatched.length} names not found: ${r.unmatched.slice(0, 10).join(", ")}${r.unmatched.length > 10 ? "…" : ""}.` : "",
      r.sample.length ? `e.g. ${r.sample.map((x) => `${x.name} ${money(Math.abs(x.balance))} ${x.balance >= 0 ? "Dr" : "Cr"}`).join("; ")}` : "",
    ];
    return parts.filter(Boolean).join(" ");
  }, [...ACC, "/admin/customers"]);
}

export async function importStockAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("accounts.import");
    const f = z.object({ date: zDate.default(today()), preview: z.enum(["on"]).optional() }).parse(form(fd));
    const file = await uploaded(fd);
    const db = await getDb();
    const r = await importStock(db, file.sheets, { date: f.date, preview: f.preview === "on" });
    if (f.preview !== "on") await audit(db, user.id, "update", "opening_stock", file.name, null, { ...r, sample: undefined });
    const parts = [
      `${f.preview === "on" ? "PREVIEW (nothing saved)" : "Saved"}: ${r.itemsCreated} new items, ${r.itemsUpdated} items updated, ${r.materialsUpdated} raw materials, opening stock value ${money(r.openingValue)} (sheet "${r.sheet}").`,
      r.skipped.length ? `Skipped ${r.skipped.length}: ${r.skipped.slice(0, 5).join("; ")}.` : "",
      r.sample.length ? `e.g. ${r.sample.map((x) => `${x.name} ${x.qty} @ ₹${x.rate.toLocaleString("en-IN")}${x.kind === "material" ? " (material)" : ""}`).join("; ")}` : "",
    ];
    return parts.filter(Boolean).join(" ");
  }, [...ACC, "/admin/items", "/admin/materials"]);
}

export async function saveLedger(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("accounts.manage");
    const f = z
      .object({
        id: zId.optional(),
        name: z.string().trim().min(1).max(120),
        groupId: zId,
        opening: zNonNeg.default(0),
        openingSide: z.enum(["Dr", "Cr"]).default("Dr"),
        address: z.string().max(300).optional(),
        stateCode: z.string().max(4).optional(),
        pincode: z.string().max(10).optional(),
        gstin: z.string().trim().toUpperCase().max(15).optional(),
        mobile: z.string().max(20).optional(),
        email: z.string().email().optional(),
        billwise: z.enum(["on"]).optional(),
        active: z.enum(["on"]).optional(),
      })
      .parse(form(fd));
    const db = await getDb();
    const [dup] = await db.select().from(s.ledgers).where(sql`lower(${s.ledgers.name}) = lower(${f.name})`);
    if (dup && dup.id !== f.id) throw new Error(`A ledger named "${dup.name}" already exists`);
    const values = {
      name: f.name,
      groupId: f.groupId,
      openingPaise: toPaise(f.opening) * (f.openingSide === "Dr" ? 1 : -1),
      address: f.address ?? null,
      stateCode: f.stateCode ?? stateCodeOf(null, f.gstin) ?? null,
      pincode: f.pincode ?? null,
      gstin: f.gstin ?? null,
      mobile: f.mobile ?? null,
      email: f.email ?? null,
      billwise: f.billwise === "on",
      mailingName: f.name,
    };
    await db.transaction(async (tx) => {
      if (f.id) {
        const [before] = await tx.select().from(s.ledgers).where(eq(s.ledgers.id, f.id));
        if (!before) throw new Error("Ledger not found");
        const patch = { ...values, active: f.active === "on" || !!before.system };
        if (before.system === "pl") delete (patch as Partial<typeof patch>).groupId;
        await tx.update(s.ledgers).set(patch).where(eq(s.ledgers.id, f.id));
        // Keep the linked customer / supplier in step with its ledger.
        if (before.customerId)
          await tx
            .update(s.customers)
            .set({ name: f.name, address: values.address, stateCode: values.stateCode ?? loadConfig().business.stateCode, gstin: values.gstin, ...(f.mobile ? { mobile: f.mobile } : {}) })
            .where(eq(s.customers.id, before.customerId));
        if (before.supplierId) await tx.update(s.suppliers).set({ name: f.name, gstin: values.gstin, mobile: values.mobile }).where(eq(s.suppliers.id, before.supplierId));
        await audit(tx, user.id, "update", "ledger", f.id, before, patch);
      } else {
        const [row] = await tx.insert(s.ledgers).values(values).returning();
        await audit(tx, user.id, "create", "ledger", row.id, null, values);
      }
    });
    return "Ledger saved";
  }, ACC);
}

export async function deleteLedger(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("accounts.manage");
    const { id } = z.object({ id: zId }).parse(form(fd));
    const db = await getDb();
    const [l] = await db.select().from(s.ledgers).where(eq(s.ledgers.id, id));
    if (!l) throw new Error("Ledger not found");
    if (l.system) throw new Error("This ledger is used by the app and cannot be deleted");
    const [used] = await db.select({ n: sql<number>`count(*)::int` }).from(s.voucherEntries).where(eq(s.voucherEntries.ledgerId, id));
    const [billed] = await db.select({ n: sql<number>`count(*)::int` }).from(s.bills).where(eq(s.bills.ledgerId, id));
    if (used.n || billed.n) throw new Error("This ledger has transactions. Mark it inactive instead.");
    if (l.customerId || l.supplierId || l.workerId) throw new Error("This ledger is linked to a customer, supplier or worker. Mark it inactive instead.");
    await db.delete(s.ledgers).where(eq(s.ledgers.id, id));
    await audit(db, user.id, "delete", "ledger", id, l);
    return "Ledger deleted";
  }, ACC);
}

export async function saveGroup(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("accounts.manage");
    const f = z.object({ name: z.string().trim().min(2).max(80), parentId: zId }).parse(form(fd));
    const db = await getDb();
    const [parent] = await db.select().from(s.accountGroups).where(eq(s.accountGroups.id, f.parentId));
    if (!parent) throw new Error("Parent group not found");
    const [dup] = await db.select().from(s.accountGroups).where(sql`lower(${s.accountGroups.name}) = lower(${f.name})`);
    if (dup) throw new Error("A group with that name exists");
    const [row] = await db
      .insert(s.accountGroups)
      .values({ name: f.name, parentId: parent.id, nature: parent.nature, affectsGrossProfit: parent.affectsGrossProfit, sort: 200 })
      .returning();
    await audit(db, user.id, "create", "account_group", row.id, null, row);
    return "Group created";
  }, ACC);
}

const voucherSchema = z.object({
  voucherId: zId.nullish(),
  type: z.enum(VOUCHER_TYPES).refine((t) => ["receipt", "payment", "contra", "journal"].includes(t), "Sales and purchases are entered from Billing"),
  date: zDate,
  narration: z.string().max(500).default(""),
  lines: z
    .array(z.object({ ledgerId: zId, dr: zNonNeg.default(0), cr: zNonNeg.default(0), billRef: z.string().max(60).nullish() }))
    .min(2, "a voucher needs at least two lines")
    .max(100),
});

export async function saveVoucher(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("accounts.manage");
    const v = voucherSchema.parse(JSON.parse(String(fd.get("payload") ?? "{}")));
    const db = await getDb();
    const id = await db.transaction(async (tx) => {
      if (v.voucherId) {
        const [ex] = await tx.select().from(s.vouchers).where(eq(s.vouchers.id, v.voucherId));
        if (!ex) throw new Error("Voucher not found");
        if (ex.sourceType) throw new Error("This voucher was created automatically. Change the bill/payment it came from instead.");
      }
      const leds = await tx.select({ id: s.ledgers.id, groupId: s.ledgers.groupId }).from(s.ledgers);
      const cashBank = new Set(
        (
          await tx
            .select({ id: s.accountGroups.id })
            .from(s.accountGroups)
            .where(sql`${s.accountGroups.name} in ('Cash-in-Hand','Bank Accounts','Bank OD A/c')`)
        ).map((g) => g.id),
      );
      const isCB = (id: number) => cashBank.has(leds.find((l) => l.id === id)?.groupId ?? -1);
      if (v.type === "contra" && !v.lines.every((l) => isCB(l.ledgerId))) throw new Error("Contra entries move money only between cash and bank ledgers");
      if ((v.type === "receipt" || v.type === "payment") && !v.lines.some((l) => isCB(l.ledgerId))) throw new Error("Receipts and payments need a cash or bank ledger");
      const party = v.lines.find((l) => !isCB(l.ledgerId))?.ledgerId ?? null;
      const vid = await postVoucher(tx, {
        type: v.type,
        date: v.date,
        narration: v.narration,
        partyLedgerId: party,
        entries: v.lines.map((l) => ({ ledgerId: l.ledgerId, dr: toPaise(l.dr), cr: toPaise(l.cr), billRef: l.billRef || null })),
        createdBy: user.id,
        voucherId: v.voucherId ?? undefined,
      });
      await audit(tx, user.id, v.voucherId ? "update" : "create", "voucher", vid, null, v);
      return vid;
    });
    return { message: "Voucher saved", data: { id } };
  }, ACC);
}

export async function deleteVoucherAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("accounts.manage");
    const { id } = z.object({ id: zId }).parse(form(fd));
    const db = await getDb();
    const [v] = await db.select().from(s.vouchers).where(and(eq(s.vouchers.id, id), isNull(s.vouchers.sourceType)));
    if (!v) throw new Error("Only vouchers entered by hand can be deleted here");
    await db.transaction(async (tx) => {
      await deleteVoucher(tx, id);
      await audit(tx, user.id, "delete", "voucher", id, v);
    });
    return "Voucher deleted";
  }, ACC);
}

export async function importTally(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("accounts.import");
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new Error("Choose the Tally Excel file");
    if (!/\.xlsx$/i.test(file.name)) throw new Error("Upload an .xlsx file");
    if (file.size > 20 * 1024 * 1024) throw new Error("File is larger than 20 MB");
    const db = await getDb();
    const r = await importTallyMasters(db, new Uint8Array(await file.arrayBuffer()));
    await audit(db, user.id, "create", "tally_import", file.name, null, r);
    const skipped = r.skipped.length ? ` Skipped ${r.skipped.length}: ${r.skipped.slice(0, 3).join("; ")}` : "";
    return {
      message: `Imported${r.company ? ` "${r.company}"` : ""}: ${r.ledgersCreated} new ledgers, ${r.ledgersUpdated} updated, ${r.groupsCreated} new groups, ${r.customersCreated} customers, ${r.suppliersCreated} suppliers.${skipped}`,
      data: r,
    };
  }, [...ACC, "/admin/customers", "/admin/billing"]);
}

export async function saveAccountsSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("accounts.manage");
    const modes = loadConfig().paymentModes;
    const modeLedgers: Record<string, number> = {};
    for (const m of modes) {
      const v = Number(fd.get(`mode:${m}`));
      if (Number.isInteger(v) && v > 0) modeLedgers[m] = v;
    }
    const db = await getDb();
    const value = { modeLedgers };
    await db.transaction(async (tx) => {
      await tx.insert(s.settings).values({ key: "accounts", value }).onConflictDoUpdate({ target: s.settings.key, set: { value, updatedAt: new Date() } });
      await rebuildBooks(tx);
      await audit(tx, user.id, "update", "settings", "accounts", null, value);
    });
    return "Saved. Existing entries were re-posted to the chosen cash/bank ledgers.";
  }, ACC);
}

export async function rebuildBooksAction(): Promise<ActionState> {
  return run(async () => {
    const user = await requireAction("accounts.manage");
    const db = await getDb();
    const r = await db.transaction(async (tx) => {
      const res = await rebuildBooks(tx);
      await audit(tx, user.id, "update", "books", "rebuild", null, res);
      return res;
    });
    return `Books re-posted: ${r.posted} automatic entries checked${r.removed ? `, ${r.removed} stale entries removed` : ""}.`;
  }, ACC);
}

export async function setupAccounts(): Promise<ActionState> {
  return run(async () => {
    await requireAction("accounts.manage");
    const db = await getDb();
    await ensureChartOfAccounts(db);
    return "Chart of accounts ready";
  }, ACC);
}
