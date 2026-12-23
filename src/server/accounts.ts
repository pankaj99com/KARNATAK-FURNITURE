import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import { loadConfig } from "@/lib/config";
import { balanceSheet, profitAndLossStatement, trialBalance, type GroupRow, type LedgerBal } from "@/lib/calc/accounts";
import { billPaid } from "./billing";
import { paidOnOrder } from "./orders";

export async function allGroups(db: DB): Promise<GroupRow[]> {
  return db.select().from(s.accountGroups).orderBy(asc(s.accountGroups.sort), asc(s.accountGroups.name));
}

/** Σ(Dr − Cr) per ledger for vouchers dated within [from, to] (either bound optional). */
export async function movements(db: DB, from?: string, to?: string) {
  const conds = [];
  if (from) conds.push(gte(s.vouchers.date, from));
  if (to) conds.push(lte(s.vouchers.date, to));
  const rows = await db
    .select({ id: s.voucherEntries.ledgerId, v: sql<number>`sum(${s.voucherEntries.drPaise} - ${s.voucherEntries.crPaise})::float8` })
    .from(s.voucherEntries)
    .innerJoin(s.vouchers, eq(s.vouchers.id, s.voucherEntries.voucherId))
    .where(conds.length ? and(...conds) : undefined)
    .groupBy(s.voucherEntries.ledgerId);
  return new Map(rows.map((r) => [r.id, Number(r.v)]));
}

/** Closing balances (opening + movements up to `to`) for every ledger. */
export async function closingBalances(db: DB, to: string): Promise<LedgerBal[]> {
  const leds = await db.select({ id: s.ledgers.id, name: s.ledgers.name, groupId: s.ledgers.groupId, opening: s.ledgers.openingPaise }).from(s.ledgers);
  const mv = await movements(db, undefined, to);
  return leds.map((l) => ({ ledgerId: l.id, name: l.name, groupId: l.groupId, balance: l.opening + (mv.get(l.id) ?? 0) }));
}

/** Inventory value (materials + trading items) as at a date, at recorded movement cost. */
export async function stockValue(db: DB, asOf: string) {
  const [m] = await db
    .select({ v: sql<number>`coalesce(sum(${s.stockMovements.valuePaise}),0)::float8` })
    .from(s.stockMovements)
    .where(lte(s.stockMovements.date, asOf));
  const [i] = await db
    .select({ v: sql<number>`coalesce(sum(${s.itemMovements.valuePaise}),0)::float8` })
    .from(s.itemMovements)
    .where(lte(s.itemMovements.date, asOf));
  return { materials: Number(m.v), items: Number(i.v), total: Number(m.v) + Number(i.v) };
}

/** Opening stock entered for items and raw materials (not bought through a voucher). */
async function enteredOpeningStock(db: DB, asOf: string) {
  const [i] = await db
    .select({ v: sql<number>`coalesce(sum(${s.itemMovements.valuePaise}),0)::float8` })
    .from(s.itemMovements)
    .where(and(eq(s.itemMovements.type, "opening"), lte(s.itemMovements.date, asOf)));
  const [m] = await db
    .select({ v: sql<number>`coalesce(sum(${s.stockMovements.valuePaise}),0)::float8` })
    .from(s.stockMovements)
    .where(and(eq(s.stockMovements.type, "opening"), lte(s.stockMovements.date, asOf)));
  return Number(i.v) + Number(m.v);
}

const dayBefore = (d: string) => {
  const dt = new Date(`${d}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
};

export async function trialBalanceReport(db: DB, to: string) {
  const groups = await allGroups(db);
  const bals = await closingBalances(db, to);
  const [o] = await db.select({ v: sql<number>`coalesce(sum(${s.ledgers.openingPaise}),0)::float8` }).from(s.ledgers);
  return trialBalance(groups, bals, Number(o.v));
}

export async function profitLossReport(db: DB, from: string, to: string) {
  const groups = await allGroups(db);
  const leds = await db.select({ id: s.ledgers.id, name: s.ledgers.name, groupId: s.ledgers.groupId }).from(s.ledgers);
  const mv = await movements(db, from, to);
  const bals = leds.map((l) => ({ ledgerId: l.id, name: l.name, groupId: l.groupId, balance: mv.get(l.id) ?? 0 }));
  const openingStock = (await stockValue(db, dayBefore(from))).total + ((await enteredOpeningStock(db, to)) - (await enteredOpeningStock(db, dayBefore(from))));
  const closingStock = (await stockValue(db, to)).total;
  return profitAndLossStatement(groups, bals, openingStock, closingStock);
}

export async function balanceSheetReport(db: DB, to: string) {
  const groups = await allGroups(db);
  const bals = await closingBalances(db, to);
  const closing = (await stockValue(db, to)).total;
  const opening = await enteredOpeningStock(db, to);
  const [o] = await db.select({ v: sql<number>`coalesce(sum(${s.ledgers.openingPaise}),0)::float8` }).from(s.ledgers);
  return balanceSheet(groups, bals, closing, opening, Number(o.v));
}

export async function ledgerStatement(db: DB, ledgerId: number, from: string, to: string) {
  const [l] = await db.select().from(s.ledgers).where(eq(s.ledgers.id, ledgerId));
  if (!l) return null;
  const before = await db
    .select({ v: sql<number>`coalesce(sum(${s.voucherEntries.drPaise} - ${s.voucherEntries.crPaise}),0)::float8` })
    .from(s.voucherEntries)
    .innerJoin(s.vouchers, eq(s.vouchers.id, s.voucherEntries.voucherId))
    .where(and(eq(s.voucherEntries.ledgerId, ledgerId), sql`${s.vouchers.date} < ${from}`));
  const opening = l.openingPaise + Number(before[0].v);
  const rows = await db
    .select({ e: s.voucherEntries, v: s.vouchers })
    .from(s.voucherEntries)
    .innerJoin(s.vouchers, eq(s.vouchers.id, s.voucherEntries.voucherId))
    .where(and(eq(s.voucherEntries.ledgerId, ledgerId), gte(s.vouchers.date, from), lte(s.vouchers.date, to)))
    .orderBy(asc(s.vouchers.date), asc(s.vouchers.id));
  // "Particulars" = the other side of each voucher, as Tally shows it.
  const vids = [...new Set(rows.map((r) => r.v.id))];
  const others = vids.length
    ? await db
        .select({ vid: s.voucherEntries.voucherId, name: s.ledgers.name, lid: s.ledgers.id })
        .from(s.voucherEntries)
        .innerJoin(s.ledgers, eq(s.ledgers.id, s.voucherEntries.ledgerId))
        .where(inArray(s.voucherEntries.voucherId, vids))
    : [];
  let run = opening;
  const lines = rows.map(({ e, v }) => {
    run += e.drPaise - e.crPaise;
    const names = [...new Set(others.filter((o) => o.vid === v.id && o.lid !== ledgerId).map((o) => o.name))];
    return { voucher: v, dr: e.drPaise, cr: e.crPaise, billRef: e.billRef, particulars: names.length > 2 ? `${names[0]} + ${names.length - 1} more` : names.join(", "), balance: run };
  });
  return { ledger: l, opening, lines, closing: run, totalDr: lines.reduce((a, x) => a + x.dr, 0), totalCr: lines.reduce((a, x) => a + x.cr, 0) };
}

export async function dayBook(db: DB, from: string, to: string, type?: string) {
  const conds = [gte(s.vouchers.date, from), lte(s.vouchers.date, to)];
  if (type) conds.push(eq(s.vouchers.type, type as (typeof s.vouchers.$inferSelect)["type"]));
  const vs = await db
    .select({ v: s.vouchers, party: s.ledgers.name })
    .from(s.vouchers)
    .leftJoin(s.ledgers, eq(s.ledgers.id, s.vouchers.partyLedgerId))
    .where(and(...conds))
    .orderBy(desc(s.vouchers.date), desc(s.vouchers.id))
    .limit(1000);
  const ids = vs.map((x) => x.v.id);
  const entries = ids.length
    ? await db
        .select({ vid: s.voucherEntries.voucherId, name: s.ledgers.name, dr: s.voucherEntries.drPaise, cr: s.voucherEntries.crPaise })
        .from(s.voucherEntries)
        .innerJoin(s.ledgers, eq(s.ledgers.id, s.voucherEntries.ledgerId))
        .where(inArray(s.voucherEntries.voucherId, ids))
    : [];
  return vs.map(({ v, party }) => {
    const es = entries.filter((e) => e.vid === v.id);
    const first = es.find((e) => e.dr > 0);
    return { ...v, party: party ?? first?.name ?? "-", entries: es };
  });
}

/** Ledger ids in a group and all its sub-groups. */
export async function ledgersUnder(db: DB, groupName: string) {
  const groups = await allGroups(db);
  const root = groups.find((g) => g.name === groupName);
  if (!root) return [];
  const ids = new Set([root.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const g of groups)
      if (g.parentId != null && ids.has(g.parentId) && !ids.has(g.id)) {
        ids.add(g.id);
        grew = true;
      }
  }
  return db
    .select()
    .from(s.ledgers)
    .where(inArray(s.ledgers.groupId, [...ids]))
    .orderBy(asc(s.ledgers.name));
}

export async function partyOutstanding(db: DB, kind: "receivable" | "payable", asOf: string) {
  const leds = await ledgersUnder(db, kind === "receivable" ? "Sundry Debtors" : "Sundry Creditors");
  const mv = await movements(db, undefined, asOf);
  const sign = kind === "receivable" ? 1 : -1;
  return leds
    .map((l) => ({ ledger: l, balance: sign * (l.openingPaise + (mv.get(l.id) ?? 0)) }))
    .filter((r) => r.balance !== 0)
    .sort((a, b) => b.balance - a.balance);
}

/** Bills (and order invoices) not fully settled, oldest first. */
export async function pendingBills(db: DB, kind: "receivable" | "payable") {
  const bills = await db
    .select()
    .from(s.bills)
    .where(and(eq(s.bills.status, "active"), eq(s.bills.kind, kind === "receivable" ? "sale" : "purchase")))
    .orderBy(asc(s.bills.date));
  const out: { ref: string; href: string; party: string; date: string; dueDate: string | null; total: number; due: number; days: number }[] = [];
  const now = Date.now();
  for (const b of bills) {
    const due = b.totalPaise - (await billPaid(db, b.id));
    if (due <= 50) continue;
    out.push({ ref: b.number, href: `/admin/billing/${b.id}`, party: b.partyName, date: b.date, dueDate: b.dueDate, total: b.totalPaise, due, days: Math.floor((now - new Date(`${b.dueDate ?? b.date}T00:00:00`).getTime()) / 86_400_000) });
  }
  if (kind === "receivable") {
    const inv = await db
      .select({ i: s.invoices, c: s.customers.name })
      .from(s.invoices)
      .innerJoin(s.orders, eq(s.orders.id, s.invoices.orderId))
      .leftJoin(s.customers, eq(s.customers.id, s.orders.customerId))
      .orderBy(asc(s.invoices.date));
    for (const { i, c } of inv) {
      const due = i.totalPaise - (await paidOnOrder(db, i.orderId));
      if (due <= 50) continue;
      out.push({ ref: i.number, href: `/admin/invoices/${i.id}`, party: c ?? "-", date: i.date, dueDate: null, total: i.totalPaise, due, days: Math.floor((now - new Date(`${i.date}T00:00:00`).getTime()) / 86_400_000) });
    }
  } else {
    const mp = await db
      .select({ p: s.materialPurchases, sup: s.suppliers.name })
      .from(s.materialPurchases)
      .leftJoin(s.suppliers, eq(s.suppliers.id, s.materialPurchases.supplierId));
    const pays = await db
      .select({ id: s.supplierPayments.purchaseId, v: sql<number>`sum(${s.supplierPayments.amountPaise})::float8` })
      .from(s.supplierPayments)
      .groupBy(s.supplierPayments.purchaseId);
    const paid = new Map(pays.map((p) => [p.id, Number(p.v)]));
    for (const { p, sup } of mp) {
      const due = p.totalPaise - (paid.get(p.id) ?? 0);
      if (due <= 50) continue;
      out.push({ ref: p.invoiceRef ?? `MP-${p.id}`, href: "/admin/materials", party: sup ?? "-", date: p.date, dueDate: p.dueDate, total: p.totalPaise, due, days: Math.floor((now - new Date(`${p.dueDate ?? p.date}T00:00:00`).getTime()) / 86_400_000) });
    }
  }
  return out.sort((a, b) => b.days - a.days);
}

export async function gstReport(db: DB, from: string, to: string) {
  const inRange = and(gte(s.bills.date, from), lte(s.bills.date, to), eq(s.bills.status, "active"));
  const bills = await db.select().from(s.bills).where(inRange).orderBy(asc(s.bills.date));
  const ids = bills.map((b) => b.id);
  const lines = ids.length ? await db.select().from(s.billLines).where(inArray(s.billLines.billId, ids)) : [];
  const invs = await db
    .select({ i: s.invoices, c: s.customers })
    .from(s.invoices)
    .innerJoin(s.orders, eq(s.orders.id, s.invoices.orderId))
    .leftJoin(s.customers, eq(s.customers.id, s.orders.customerId))
    .where(and(gte(s.invoices.date, from), lte(s.invoices.date, to)));
  const taxRate = (await db.select().from(s.settings).where(eq(s.settings.key, "tax")))[0]?.value as { gstRatePercent?: number } | undefined;
  const orderRate = taxRate?.gstRatePercent ?? loadConfig().tax.gstRatePercent;

  type Row = { number: string; date: string; party: string; gstin: string; pos: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number; total: number; sign: 1 | -1 };
  const outward: Row[] = [];
  for (const b of bills.filter((x) => x.kind === "sale" || x.kind === "sale_return")) {
    const sign = b.kind === "sale" ? 1 : -1;
    const byRate = new Map<number, Row>();
    for (const l of lines.filter((x) => x.billId === b.id)) {
      const r = byRate.get(l.gstRatePercent) ?? { number: b.number, date: b.date, party: b.partyName, gstin: b.partyGstin ?? "", pos: b.placeOfSupply, rate: l.gstRatePercent, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0, sign };
      r.taxable += l.taxablePaise;
      r.cgst += l.cgstPaise;
      r.sgst += l.sgstPaise;
      r.igst += l.igstPaise;
      r.total += l.totalPaise;
      byRate.set(l.gstRatePercent, r);
    }
    outward.push(...byRate.values());
  }
  for (const { i, c } of invs)
    outward.push({ number: i.number, date: i.date, party: c?.name ?? "-", gstin: c?.gstin ?? "", pos: i.placeOfSupply ?? "", rate: orderRate, taxable: i.taxablePaise, cgst: i.cgstPaise, sgst: i.sgstPaise, igst: i.igstPaise, total: i.totalPaise, sign: 1 });

  const b2b = outward.filter((r) => r.gstin);
  const b2cMap = new Map<string, { rate: number; pos: string; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const r of outward.filter((x) => !x.gstin)) {
    const k = `${r.rate}|${r.pos}`;
    const e = b2cMap.get(k) ?? { rate: r.rate, pos: r.pos, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    e.taxable += r.sign * r.taxable;
    e.cgst += r.sign * r.cgst;
    e.sgst += r.sign * r.sgst;
    e.igst += r.sign * r.igst;
    b2cMap.set(k, e);
  }
  const hsnMap = new Map<string, { hsn: string; rate: number; qty: number; taxable: number; tax: number }>();
  const addHsn = (hsn: string, rate: number, qty: number, taxable: number, tax: number) => {
    const k = `${hsn || "-"}|${rate}`;
    const e = hsnMap.get(k) ?? { hsn: hsn || "-", rate, qty: 0, taxable: 0, tax: 0 };
    e.qty += qty;
    e.taxable += taxable;
    e.tax += tax;
    hsnMap.set(k, e);
  };
  for (const l of lines) {
    const b = bills.find((x) => x.id === l.billId)!;
    if (b.kind !== "sale" && b.kind !== "sale_return") continue;
    const sign = b.kind === "sale" ? 1 : -1;
    addHsn(l.hsnCode, l.gstRatePercent, sign * l.quantity, sign * l.taxablePaise, sign * (l.cgstPaise + l.sgstPaise + l.igstPaise));
  }
  for (const { i } of invs) addHsn(i.hsnCode ?? "", orderRate, 1, i.taxablePaise, i.cgstPaise + i.sgstPaise + i.igstPaise);

  const sumOut = (k: "taxable" | "cgst" | "sgst" | "igst") => outward.reduce((a, r) => a + r.sign * r[k], 0);
  const inBills = bills.filter((x) => x.kind === "purchase" || x.kind === "purchase_return");
  const sumIn = (k: "taxablePaise" | "cgstPaise" | "sgstPaise" | "igstPaise") => inBills.reduce((a, b) => a + (b.kind === "purchase" ? 1 : -1) * b[k], 0);
  const [mp] = await db
    .select({ t: sql<number>`coalesce(sum(${s.materialPurchases.taxablePaise}),0)::float8`, g: sql<number>`coalesce(sum(${s.materialPurchases.gstPaise}),0)::float8` })
    .from(s.materialPurchases)
    .where(and(gte(s.materialPurchases.date, from), lte(s.materialPurchases.date, to)));
  const [ex] = await db
    .select({ t: sql<number>`coalesce(sum(${s.expenses.amountPaise}),0)::float8`, g: sql<number>`coalesce(sum(${s.expenses.gstPaise}),0)::float8` })
    .from(s.expenses)
    .where(and(gte(s.expenses.date, from), lte(s.expenses.date, to)));
  const outputTax = sumOut("cgst") + sumOut("sgst") + sumOut("igst");
  const itc = {
    bills: sumIn("cgstPaise") + sumIn("sgstPaise") + sumIn("igstPaise"),
    billsTaxable: sumIn("taxablePaise"),
    materials: Number(mp.g),
    materialsTaxable: Number(mp.t),
    expenses: Number(ex.g),
    expensesTaxable: Number(ex.t),
  };
  const inputTax = itc.bills + itc.materials + itc.expenses;
  return {
    outward: { taxable: sumOut("taxable"), cgst: sumOut("cgst"), sgst: sumOut("sgst"), igst: sumOut("igst"), tax: outputTax },
    b2b,
    b2c: [...b2cMap.values()].sort((a, b) => a.rate - b.rate),
    hsn: [...hsnMap.values()].sort((a, b) => a.hsn.localeCompare(b.hsn)),
    itc,
    inputTax,
    netPayable: outputTax - inputTax,
  };
}

export async function itemStock(db: DB) {
  const items = await db.select().from(s.items).orderBy(asc(s.items.name));
  const q = await db
    .select({ id: s.itemMovements.itemId, q: sql<number>`sum(${s.itemMovements.quantity})::float8`, v: sql<number>`sum(${s.itemMovements.valuePaise})::float8` })
    .from(s.itemMovements)
    .groupBy(s.itemMovements.itemId);
  const m = new Map(q.map((r) => [r.id, r]));
  return items.map((i) => ({ item: i, onHand: Number(m.get(i.id)?.q ?? 0), value: Math.round(Number(m.get(i.id)?.q ?? 0) * i.avgCostPaise) }));
}

export async function cashBankBalances(db: DB, asOf: string) {
  const cash = await ledgersUnder(db, "Cash-in-Hand");
  const bank = await ledgersUnder(db, "Bank Accounts");
  const mv = await movements(db, undefined, asOf);
  const bal = (l: { id: number; openingPaise: number }) => l.openingPaise + (mv.get(l.id) ?? 0);
  return {
    cash: cash.map((l) => ({ ledger: l, balance: bal(l) })),
    bank: bank.map((l) => ({ ledger: l, balance: bal(l) })),
  };
}

export async function voucherLedgerOptions(db: DB) {
  const groups = await allGroups(db);
  const gname = new Map(groups.map((g) => [g.id, g.name]));
  const cashBankGroups = new Set(groups.filter((g) => ["Cash-in-Hand", "Bank Accounts", "Bank OD A/c"].includes(g.name)).map((g) => g.id));
  const leds = await db.select({ id: s.ledgers.id, name: s.ledgers.name, groupId: s.ledgers.groupId }).from(s.ledgers).where(eq(s.ledgers.active, true)).orderBy(asc(s.ledgers.name));
  return leds.map((l) => ({ id: l.id, name: l.name, group: gname.get(l.groupId) ?? "", cashBank: cashBankGroups.has(l.groupId) }));
}

export async function unlinkedVoucherCount(db: DB) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(s.vouchers).where(isNull(s.vouchers.sourceType));
  return r.n;
}
