/**
 * Double-entry posting engine. Every business event (bill, payment, purchase, expense, salary, worker pay,
 * production earning, order invoice) is turned into a Tally-style voucher here, automatically.
 * Posting is idempotent: a source row always maps to exactly one voucher (re-posting replaces its entries).
 */
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import type { VoucherType } from "@/db/schema";
import { loadConfig } from "@/lib/config";
import { financialYear } from "@/lib/calc/finance";
import { TALLY_GROUPS } from "@/lib/calc/accounts";
import { stateCodeOf } from "@/lib/gst-states";
import type { Tx } from "./core";
import { seriesKey, seriesPrefix } from "./series";

type Q = DB | Tx;

export const SYSTEM_LEDGERS = [
  { key: "cash", name: "Cash", group: "Cash-in-Hand" },
  { key: "bank", name: "Bank Account", group: "Bank Accounts" },
  { key: "sales", name: "Sales A/c", group: "Sales Accounts" },
  { key: "purchase", name: "Purchase A/c", group: "Purchase Accounts" },
  { key: "cgst", name: "CGST", group: "Duties & Taxes", head: "CGST" },
  { key: "sgst", name: "SGST", group: "Duties & Taxes", head: "SGST/UTGST" },
  { key: "igst", name: "IGST", group: "Duties & Taxes", head: "IGST" },
  { key: "in_cgst", name: "Input CGST", group: "Duties & Taxes", head: "CGST" },
  { key: "in_sgst", name: "Input SGST", group: "Duties & Taxes", head: "SGST/UTGST" },
  { key: "in_igst", name: "Input IGST", group: "Duties & Taxes", head: "IGST" },
  { key: "round_off", name: "Round Off", group: "Indirect Expenses" },
  { key: "wages", name: "Piece-rate Wages", group: "Direct Expenses" },
  { key: "salaries", name: "Salaries", group: "Indirect Expenses" },
  { key: "gateway", name: "Payment Gateway Charges", group: "Indirect Expenses" },
  { key: "pl", name: "Profit & Loss A/c", group: "Reserves & Surplus" },
  { key: "walkin", name: "Cash Sales (Walk-in)", group: "Sundry Debtors" },
  { key: "misc_supplier", name: "Sundry Suppliers (Unnamed)", group: "Sundry Creditors" },
] as const;
export type SystemLedger = (typeof SYSTEM_LEDGERS)[number]["key"];

const VOUCHER_PREFIX: Record<VoucherType, string> = {
  sales: "SAL",
  purchase: "PUR",
  receipt: "RCT",
  payment: "PMT",
  contra: "CON",
  journal: "JRN",
  credit_note: "CRN",
  debit_note: "DBN",
};

export const VOUCHER_LABEL: Record<VoucherType, string> = {
  sales: "Sales",
  purchase: "Purchase",
  receipt: "Receipt",
  payment: "Payment",
  contra: "Contra",
  journal: "Journal",
  credit_note: "Credit Note",
  debit_note: "Debit Note",
};

/* ---------- Chart of accounts ---------- */

export async function groupIdByName(db: Q, name: string) {
  const [g] = await db.select({ id: s.accountGroups.id }).from(s.accountGroups).where(eq(s.accountGroups.name, name));
  if (!g) throw new Error(`Account group "${name}" is missing`);
  return g.id;
}

/** Creates Tally's predefined groups and the ledgers the app posts to. Safe to run any number of times. */
export async function ensureChartOfAccounts(db: Q) {
  const existing = await db.select().from(s.accountGroups);
  const byName = new Map(existing.map((g) => [g.name, g]));
  let sort = 0;
  for (const g of TALLY_GROUPS) {
    sort++;
    if (byName.has(g.name)) continue;
    const parentId = g.parent ? byName.get(g.parent)!.id : null;
    const [row] = await db
      .insert(s.accountGroups)
      .values({ name: g.name, parentId, nature: g.nature, affectsGrossProfit: !!g.gp, reserved: true, sort })
      .returning();
    byName.set(row.name, row);
  }
  for (const l of SYSTEM_LEDGERS) {
    const [bySys] = await db.select({ id: s.ledgers.id }).from(s.ledgers).where(eq(s.ledgers.system, l.key));
    if (bySys) continue;
    const [byLedgerName] = await db.select({ id: s.ledgers.id }).from(s.ledgers).where(eq(s.ledgers.name, l.name));
    if (byLedgerName) {
      await db.update(s.ledgers).set({ system: l.key }).where(eq(s.ledgers.id, byLedgerName.id));
      continue;
    }
    await db.insert(s.ledgers).values({
      name: l.name,
      groupId: byName.get(l.group)!.id,
      system: l.key,
      gstDutyHead: "head" in l ? l.head : null,
      billwise: l.group === "Sundry Debtors" || l.group === "Sundry Creditors",
    });
  }
}

export async function sysLedger(db: Q, key: SystemLedger) {
  const [l] = await db.select({ id: s.ledgers.id }).from(s.ledgers).where(eq(s.ledgers.system, key));
  if (l) return l.id;
  await ensureChartOfAccounts(db);
  const [l2] = await db.select({ id: s.ledgers.id }).from(s.ledgers).where(eq(s.ledgers.system, key));
  return l2.id;
}

async function uniqueLedgerName(db: Q, base: string, exceptId?: number) {
  const name = base.trim().slice(0, 120) || "Unnamed";
  for (let i = 1; i < 500; i++) {
    const candidate = i === 1 ? name : `${name} (${i})`;
    const [hit] = await db.select({ id: s.ledgers.id }).from(s.ledgers).where(eq(s.ledgers.name, candidate));
    if (!hit || hit.id === exceptId) return candidate;
  }
  return `${name} ${Date.now()}`;
}

/** Ledger under Sundry Debtors for a customer (created on first use, kept in sync with the customer record). */
export async function customerLedger(db: Q, customerId: number) {
  const [c] = await db.select().from(s.customers).where(eq(s.customers.id, customerId));
  if (!c) throw new Error("Customer not found");
  const [l] = await db.select().from(s.ledgers).where(eq(s.ledgers.customerId, customerId));
  const details = {
    mailingName: c.name,
    address: c.address,
    stateCode: c.stateCode ?? stateCodeOf(null, c.gstin) ?? loadConfig().business.stateCode,
    gstin: c.gstin,
    mobile: c.mobile || null,
    email: c.email,
    gstRegType: c.gstin ? "Regular" : "Unregistered/Consumer",
  };
  if (l) {
    const patch: Partial<typeof s.ledgers.$inferInsert> = { ...details };
    if (l.mailingName !== c.name) patch.name = await uniqueLedgerName(db, c.name, l.id);
    await db.update(s.ledgers).set(patch).where(eq(s.ledgers.id, l.id));
    return l.id;
  }
  const [row] = await db
    .insert(s.ledgers)
    .values({ name: await uniqueLedgerName(db, c.name), groupId: await groupIdByName(db, "Sundry Debtors"), customerId, billwise: true, ...details })
    .returning();
  return row.id;
}

export async function supplierLedger(db: Q, supplierId: number | null) {
  if (!supplierId) return sysLedger(db, "misc_supplier");
  const [sup] = await db.select().from(s.suppliers).where(eq(s.suppliers.id, supplierId));
  if (!sup) return sysLedger(db, "misc_supplier");
  const [l] = await db.select().from(s.ledgers).where(eq(s.ledgers.supplierId, supplierId));
  if (l) return l.id;
  const [row] = await db
    .insert(s.ledgers)
    .values({
      name: await uniqueLedgerName(db, sup.name),
      groupId: await groupIdByName(db, "Sundry Creditors"),
      supplierId,
      mailingName: sup.name,
      gstin: sup.gstin,
      mobile: sup.mobile,
      stateCode: stateCodeOf(null, sup.gstin) ?? loadConfig().business.stateCode,
      billwise: true,
    })
    .returning();
  return row.id;
}

async function workerLedgerId(db: Q, workerId: number) {
  const [l] = await db.select().from(s.ledgers).where(eq(s.ledgers.workerId, workerId));
  if (l) return l.id;
  const [w] = await db.select().from(s.workers).where(eq(s.workers.id, workerId));
  const [row] = await db
    .insert(s.ledgers)
    .values({ name: await uniqueLedgerName(db, `${w?.name ?? "Worker"} (worker)`), groupId: await groupIdByName(db, "Workers (Piece-rate)"), workerId, mobile: w?.mobile ?? null })
    .returning();
  return row.id;
}

async function expenseLedger(db: Q, category: string) {
  const [l] = await db.select({ id: s.ledgers.id }).from(s.ledgers).where(sql`lower(${s.ledgers.name}) = lower(${category})`);
  if (l) return l.id;
  const [row] = await db.insert(s.ledgers).values({ name: category, groupId: await groupIdByName(db, "Indirect Expenses") }).returning();
  return row.id;
}

export type AccountsSettings = { modeLedgers: Record<string, number> };

export async function accountsSettings(db: Q): Promise<AccountsSettings> {
  const [row] = await db.select().from(s.settings).where(eq(s.settings.key, "accounts"));
  return (row?.value as AccountsSettings) ?? { modeLedgers: {} };
}

/** Cash or bank ledger for a payment mode (configurable on Accounts → Settings). */
export async function modeLedger(db: Q, mode: string) {
  const set = await accountsSettings(db);
  const mapped = set.modeLedgers[mode];
  if (mapped) {
    const [l] = await db.select({ id: s.ledgers.id }).from(s.ledgers).where(eq(s.ledgers.id, mapped));
    if (l) return l.id;
  }
  return sysLedger(db, /cash/i.test(mode) ? "cash" : "bank");
}

/* ---------- Vouchers ---------- */

export type Entry = { ledgerId: number; dr?: number; cr?: number; billRef?: string | null };

export function voucherFy(date: string) {
  return financialYear(date, loadConfig().business.financialYearStartMonth);
}

async function nextVoucherNumber(db: Q, type: VoucherType, date: string) {
  const fy = voucherFy(date);
  const key = seriesKey(`voucher-${type}-${fy}`);
  const [row] = await db
    .insert(s.counters)
    .values({ key, value: 1 })
    .onConflictDoUpdate({ target: s.counters.key, set: { value: sql`${s.counters.value} + 1` } })
    .returning({ value: s.counters.value });
  return `${seriesPrefix()}${VOUCHER_PREFIX[type]}/${fy}/${String(row.value).padStart(4, "0")}`;
}

/** Normalises entries (no negatives, no zero lines) and checks Dr = Cr. */
export function normaliseEntries(entries: Entry[]) {
  const out = entries
    .map((e) => {
      const net = Math.round(e.dr ?? 0) - Math.round(e.cr ?? 0);
      return { ledgerId: e.ledgerId, dr: Math.max(net, 0), cr: Math.max(-net, 0), billRef: e.billRef ?? null };
    })
    .filter((e) => e.dr !== 0 || e.cr !== 0);
  const dr = out.reduce((a, e) => a + e.dr, 0);
  const cr = out.reduce((a, e) => a + e.cr, 0);
  if (dr !== cr) throw new Error(`Voucher is not balanced (Dr ${(dr / 100).toFixed(2)} ≠ Cr ${(cr / 100).toFixed(2)})`);
  return { entries: out, amount: dr };
}

export async function postVoucher(
  db: Q,
  v: {
    type: VoucherType;
    date: string;
    narration?: string;
    partyLedgerId?: number | null;
    sourceType?: string | null;
    sourceId?: string | number | null;
    entries: Entry[];
    createdBy?: number | null;
    number?: string;
    voucherId?: number;
  },
) {
  const { entries, amount } = normaliseEntries(v.entries);
  const sourceId = v.sourceId == null ? null : String(v.sourceId);
  let existing: typeof s.vouchers.$inferSelect | undefined;
  if (v.voucherId) [existing] = await db.select().from(s.vouchers).where(eq(s.vouchers.id, v.voucherId));
  else if (v.sourceType && sourceId)
    [existing] = await db
      .select()
      .from(s.vouchers)
      .where(and(eq(s.vouchers.sourceType, v.sourceType), eq(s.vouchers.sourceId, sourceId)));
  if (!entries.length) {
    if (existing) await deleteVoucher(db, existing.id);
    return null;
  }
  const header = {
    type: v.type,
    date: v.date,
    narration: v.narration ?? "",
    partyLedgerId: v.partyLedgerId ?? null,
    amountPaise: amount,
    sourceType: v.sourceType ?? null,
    sourceId,
  };
  let id: number;
  if (existing) {
    const number = v.number ?? (existing.type === v.type ? existing.number : await nextVoucherNumber(db, v.type, v.date));
    await db
      .update(s.vouchers)
      .set({ ...header, number })
      .where(eq(s.vouchers.id, existing.id));
    await db.delete(s.voucherEntries).where(eq(s.voucherEntries.voucherId, existing.id));
    id = existing.id;
  } else {
    const number = v.number ?? (await nextVoucherNumber(db, v.type, v.date));
    const [row] = await db
      .insert(s.vouchers)
      .values({ ...header, number, createdBy: v.createdBy ?? null })
      .returning();
    id = row.id;
  }
  await db.insert(s.voucherEntries).values(entries.map((e) => ({ voucherId: id, ledgerId: e.ledgerId, drPaise: e.dr, crPaise: e.cr, billRef: e.billRef })));
  return id;
}

export async function deleteVoucher(db: Q, id: number) {
  await db.delete(s.voucherEntries).where(eq(s.voucherEntries.voucherId, id));
  await db.delete(s.vouchers).where(eq(s.vouchers.id, id));
}

export async function unpost(db: Q, sourceType: string, sourceId: string | number) {
  const [v] = await db
    .select({ id: s.vouchers.id })
    .from(s.vouchers)
    .where(and(eq(s.vouchers.sourceType, sourceType), eq(s.vouchers.sourceId, String(sourceId))));
  if (v) await deleteVoucher(db, v.id);
}

/* ---------- Source posters ---------- */

const gstEntries = (side: "dr" | "cr", cgst: number, sgst: number, igst: number, ids: { cgst: number; sgst: number; igst: number }): Entry[] => [
  { ledgerId: ids.cgst, [side]: cgst },
  { ledgerId: ids.sgst, [side]: sgst },
  { ledgerId: ids.igst, [side]: igst },
];

/** Output GST (sales) and input tax credit (purchases, expenses) go to separate ledgers, as in Tally. */
async function taxLedgers(db: Q, side: "output" | "input") {
  if (side === "input") return { cgst: await sysLedger(db, "in_cgst"), sgst: await sysLedger(db, "in_sgst"), igst: await sysLedger(db, "in_igst") };
  return { cgst: await sysLedger(db, "cgst"), sgst: await sysLedger(db, "sgst"), igst: await sysLedger(db, "igst") };
}

const localDate = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: loadConfig().locale.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export async function postCustomerPayment(db: Q, id: number) {
  const [p] = await db.select().from(s.customerPayments).where(eq(s.customerPayments.id, id));
  if (!p) return unpost(db, "customer_payment", id);
  const [o] = await db.select().from(s.orders).where(eq(s.orders.id, p.orderId));
  const party = o?.customerId ? await customerLedger(db, o.customerId) : await sysLedger(db, "walkin");
  const cashBank = await modeLedger(db, p.mode);
  const ref = o?.code ?? null;
  if (p.type === "refund")
    return postVoucher(db, {
      type: "payment",
      date: p.date,
      narration: `Refund on order ${ref} (${p.mode})`,
      partyLedgerId: party,
      sourceType: "customer_payment",
      sourceId: id,
      entries: [
        { ledgerId: party, dr: p.amountPaise, billRef: ref },
        { ledgerId: cashBank, cr: p.amountPaise },
      ],
    });
  return postVoucher(db, {
    type: "receipt",
    date: p.date,
    narration: `${p.type === "advance" ? "Advance" : "Balance"} for order ${ref} (${p.mode}${p.ref ? `, ${p.ref}` : ""})`,
    partyLedgerId: party,
    sourceType: "customer_payment",
    sourceId: id,
    entries: [
      { ledgerId: cashBank, dr: p.amountPaise - p.gatewayFeePaise },
      ...(p.gatewayFeePaise ? [{ ledgerId: await sysLedger(db, "gateway"), dr: p.gatewayFeePaise }] : []),
      { ledgerId: party, cr: p.amountPaise, billRef: ref },
    ],
  });
}

export async function postOrderInvoice(db: Q, invoiceId: number) {
  const [inv] = await db.select().from(s.invoices).where(eq(s.invoices.id, invoiceId));
  if (!inv) return unpost(db, "invoice", invoiceId);
  const [o] = await db.select().from(s.orders).where(eq(s.orders.id, inv.orderId));
  const party = o?.customerId ? await customerLedger(db, o.customerId) : await sysLedger(db, "walkin");
  const t = await taxLedgers(db, "output");
  const roundOff = inv.totalPaise - inv.taxablePaise - inv.cgstPaise - inv.sgstPaise - inv.igstPaise;
  return postVoucher(db, {
    type: "sales",
    number: inv.number,
    date: inv.date,
    narration: `Invoice for order ${o?.code ?? inv.orderId}`,
    partyLedgerId: party,
    sourceType: "invoice",
    sourceId: invoiceId,
    entries: [
      { ledgerId: party, dr: inv.totalPaise, billRef: inv.number },
      { ledgerId: await sysLedger(db, "sales"), cr: inv.taxablePaise },
      ...gstEntries("cr", inv.cgstPaise, inv.sgstPaise, inv.igstPaise, t),
      { ledgerId: await sysLedger(db, "round_off"), cr: roundOff },
    ],
  });
}

export async function postMaterialPurchase(db: Q, purchaseId: number) {
  const [p] = await db.select().from(s.materialPurchases).where(eq(s.materialPurchases.id, purchaseId));
  if (!p) return unpost(db, "material_purchase", purchaseId);
  const [m] = await db.select().from(s.materials).where(eq(s.materials.id, p.materialId));
  const party = await supplierLedger(db, p.supplierId);
  const [pl] = await db.select().from(s.ledgers).where(eq(s.ledgers.id, party));
  const inter = !!pl?.stateCode && pl.stateCode !== loadConfig().business.stateCode;
  const cgst = inter ? 0 : Math.floor(p.gstPaise / 2);
  const t = await taxLedgers(db, "input");
  return postVoucher(db, {
    type: "purchase",
    date: p.date,
    narration: `${m?.name ?? p.materialId} × ${p.quantity}${p.invoiceRef ? ` (supplier bill ${p.invoiceRef})` : ""}`,
    partyLedgerId: party,
    sourceType: "material_purchase",
    sourceId: purchaseId,
    entries: [
      { ledgerId: await sysLedger(db, "purchase"), dr: p.taxablePaise },
      ...gstEntries("dr", cgst, inter ? 0 : p.gstPaise - cgst, inter ? p.gstPaise : 0, t),
      { ledgerId: party, cr: p.totalPaise, billRef: p.invoiceRef ?? `MP-${p.id}` },
    ],
  });
}

export async function postSupplierPayment(db: Q, id: number) {
  const [pay] = await db.select().from(s.supplierPayments).where(eq(s.supplierPayments.id, id));
  if (!pay) return unpost(db, "supplier_payment", id);
  const [p] = await db.select().from(s.materialPurchases).where(eq(s.materialPurchases.id, pay.purchaseId));
  const party = await supplierLedger(db, p?.supplierId ?? null);
  return postVoucher(db, {
    type: "payment",
    date: pay.date,
    narration: `Paid against material purchase${p?.invoiceRef ? ` ${p.invoiceRef}` : ""} (${pay.mode})`,
    partyLedgerId: party,
    sourceType: "supplier_payment",
    sourceId: id,
    entries: [
      { ledgerId: party, dr: pay.amountPaise, billRef: p?.invoiceRef ?? (p ? `MP-${p.id}` : null) },
      { ledgerId: await modeLedger(db, pay.mode), cr: pay.amountPaise },
    ],
  });
}

export async function postExpense(db: Q, id: number) {
  const [e] = await db.select().from(s.expenses).where(eq(s.expenses.id, id));
  if (!e) return unpost(db, "expense", id);
  const t = await taxLedgers(db, "input");
  const cgst = Math.floor(e.gstPaise / 2);
  return postVoucher(db, {
    type: "payment",
    date: e.date,
    narration: `${e.category}${e.description ? `: ${e.description}` : ""}${e.receiptRef ? ` (${e.receiptRef})` : ""}`,
    sourceType: "expense",
    sourceId: id,
    createdBy: e.createdBy,
    entries: [
      { ledgerId: await expenseLedger(db, e.category), dr: e.amountPaise },
      ...gstEntries("dr", cgst, e.gstPaise - cgst, 0, t),
      { ledgerId: await modeLedger(db, e.mode), cr: e.amountPaise + e.gstPaise },
    ],
  });
}

export async function postSalaryPayment(db: Q, id: number) {
  const [p] = await db.select().from(s.salaryPayments).where(eq(s.salaryPayments.id, id));
  if (!p) return unpost(db, "salary_payment", id);
  const [st] = await db.select().from(s.staff).where(eq(s.staff.id, p.staffId));
  return postVoucher(db, {
    type: "payment",
    date: p.date,
    narration: `Salary ${p.month} – ${st?.name ?? "staff"} (${p.mode})`,
    sourceType: "salary_payment",
    sourceId: id,
    entries: [
      { ledgerId: await sysLedger(db, "salaries"), dr: p.amountPaise },
      { ledgerId: await modeLedger(db, p.mode), cr: p.amountPaise },
    ],
  });
}

export async function postWorkerPayment(db: Q, id: number) {
  const [p] = await db.select().from(s.workerPayments).where(eq(s.workerPayments.id, id));
  if (!p) return unpost(db, "worker_payment", id);
  const wl = await workerLedgerId(db, p.workerId);
  return postVoucher(db, {
    type: "payment",
    date: p.date,
    narration: `${p.type === "advance" ? "Advance" : "Payment"} to worker (${p.mode})${p.note ? ` – ${p.note}` : ""}`,
    partyLedgerId: wl,
    sourceType: "worker_payment",
    sourceId: id,
    entries: [
      { ledgerId: wl, dr: p.amountPaise },
      { ledgerId: await modeLedger(db, p.mode), cr: p.amountPaise },
    ],
  });
}

export async function postStageEarning(db: Q, stageRecordId: number) {
  const [r] = await db.select().from(s.productionStages).where(eq(s.productionStages.id, stageRecordId));
  if (!r || !r.completedAt || !r.workerId || r.earnedPaise <= 0) return unpost(db, "production_stage", stageRecordId);
  const [o] = await db.select().from(s.orders).where(eq(s.orders.id, r.orderId));
  const wl = await workerLedgerId(db, r.workerId);
  return postVoucher(db, {
    type: "journal",
    date: localDate(r.completedAt),
    narration: `Piece-rate: ${r.stageId} on ${o?.code ?? r.orderId}, ${r.sqFtCompleted ?? 0} sq ft`,
    partyLedgerId: wl,
    sourceType: "production_stage",
    sourceId: stageRecordId,
    entries: [
      { ledgerId: await sysLedger(db, "wages"), dr: r.earnedPaise },
      { ledgerId: wl, cr: r.earnedPaise },
    ],
  });
}

const BILL_VOUCHER: Record<string, { type: VoucherType; partySide: "dr" | "cr" }> = {
  sale: { type: "sales", partySide: "dr" },
  sale_return: { type: "credit_note", partySide: "cr" },
  purchase: { type: "purchase", partySide: "cr" },
  purchase_return: { type: "debit_note", partySide: "dr" },
};

export async function postBill(db: Q, billId: number) {
  const [b] = await db.select().from(s.bills).where(eq(s.bills.id, billId));
  if (!b || b.status === "cancelled") return unpost(db, "bill", billId);
  const cfg = BILL_VOUCHER[b.kind];
  const other = cfg.partySide === "dr" ? "cr" : "dr";
  const isSale = b.kind === "sale" || b.kind === "sale_return";
  const t = await taxLedgers(db, isSale ? "output" : "input");
  return postVoucher(db, {
    type: cfg.type,
    number: b.number,
    date: b.date,
    narration: b.notes || `${cfg.type.replace("_", " ")} bill ${b.number}${b.refNumber ? ` (ref ${b.refNumber})` : ""}`,
    partyLedgerId: b.ledgerId,
    sourceType: "bill",
    sourceId: billId,
    createdBy: b.createdBy,
    entries: [
      { ledgerId: b.ledgerId, [cfg.partySide]: b.totalPaise, billRef: b.number },
      { ledgerId: await sysLedger(db, isSale ? "sales" : "purchase"), [other]: b.taxablePaise },
      ...gstEntries(other, b.cgstPaise, b.sgstPaise, b.igstPaise, t),
      { ledgerId: await sysLedger(db, "round_off"), [other]: b.roundOffPaise },
    ],
  });
}

export async function postBillPayment(db: Q, paymentId: number) {
  const [p] = await db.select().from(s.billPayments).where(eq(s.billPayments.id, paymentId));
  if (!p) return unpost(db, "bill_payment", paymentId);
  const [b] = await db.select().from(s.bills).where(eq(s.bills.id, p.billId));
  if (!b || b.status === "cancelled") return unpost(db, "bill_payment", paymentId);
  const moneyIn = b.kind === "sale" || b.kind === "purchase_return";
  const cashBank = await modeLedger(db, p.mode);
  return postVoucher(db, {
    type: moneyIn ? "receipt" : "payment",
    date: p.date,
    narration: `${moneyIn ? "Received" : "Paid"} against ${b.number} (${p.mode}${p.ref ? `, ${p.ref}` : ""})`,
    partyLedgerId: b.ledgerId,
    sourceType: "bill_payment",
    sourceId: paymentId,
    createdBy: p.createdBy,
    entries: moneyIn
      ? [
          { ledgerId: cashBank, dr: p.amountPaise },
          { ledgerId: b.ledgerId, cr: p.amountPaise, billRef: b.number },
        ]
      : [
          { ledgerId: b.ledgerId, dr: p.amountPaise, billRef: b.number },
          { ledgerId: cashBank, cr: p.amountPaise },
        ],
  });
}

/**
 * Re-creates every automatic voucher from the operational records and removes orphans.
 * Manual vouchers (receipts, payments, journals entered in Accounts) are never touched.
 */
export async function rebuildBooks(db: Q) {
  await ensureChartOfAccounts(db);
  const valid = new Set<string>();
  const run = async (type: string, ids: number[], fn: (db: Q, id: number) => Promise<unknown>) => {
    for (const id of ids) {
      await fn(db, id);
      valid.add(`${type}:${id}`);
    }
  };
  const ids = async (table: typeof s.expenses | typeof s.customerPayments | typeof s.invoices | typeof s.materialPurchases | typeof s.supplierPayments | typeof s.salaryPayments | typeof s.workerPayments | typeof s.billPayments) =>
    (await db.select({ id: table.id }).from(table).orderBy(asc(table.id))).map((r) => r.id);
  await run("customer_payment", await ids(s.customerPayments), postCustomerPayment);
  await run("invoice", await ids(s.invoices), postOrderInvoice);
  await run("material_purchase", await ids(s.materialPurchases), postMaterialPurchase);
  await run("supplier_payment", await ids(s.supplierPayments), postSupplierPayment);
  await run("expense", await ids(s.expenses), postExpense);
  await run("salary_payment", await ids(s.salaryPayments), postSalaryPayment);
  await run("worker_payment", await ids(s.workerPayments), postWorkerPayment);
  const stages = await db.select({ id: s.productionStages.id }).from(s.productionStages).where(isNotNull(s.productionStages.completedAt)).orderBy(asc(s.productionStages.id));
  await run("production_stage", stages.map((r) => r.id), postStageEarning);
  const billRows = await db.select({ id: s.bills.id }).from(s.bills).where(eq(s.bills.status, "active")).orderBy(asc(s.bills.id));
  await run("bill", billRows.map((r) => r.id), postBill);
  await run("bill_payment", await ids(s.billPayments), postBillPayment);
  const auto = await db.select({ id: s.vouchers.id, t: s.vouchers.sourceType, sid: s.vouchers.sourceId }).from(s.vouchers).where(isNotNull(s.vouchers.sourceType));
  const orphans = auto.filter((v) => !valid.has(`${v.t}:${v.sid}`)).map((v) => v.id);
  if (orphans.length) {
    await db.delete(s.voucherEntries).where(inArray(s.voucherEntries.voucherId, orphans));
    await db.delete(s.vouchers).where(inArray(s.vouchers.id, orphans));
  }
  return { posted: valid.size, removed: orphans.length };
}
