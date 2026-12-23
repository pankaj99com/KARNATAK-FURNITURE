import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import type { BillKind } from "@/db/schema";
import { loadConfig } from "@/lib/config";
import { audit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/errors";
import { computeBill } from "@/lib/calc/billing";
import { stateCodeOf } from "@/lib/gst-states";
import { nextCounter, stockOnHand, type Tx } from "./core";
import { seriesPrefix } from "./series";
import { customerLedger, postBill, postBillPayment, supplierLedger, sysLedger, unpost, voucherFy } from "./ledger";

type Q = DB | Tx;

export const BILL_LABEL: Record<BillKind, string> = {
  sale: "Tax Invoice",
  purchase: "Purchase Bill",
  sale_return: "Credit Note (Sales Return)",
  purchase_return: "Debit Note (Purchase Return)",
};

export type BillLineIn = {
  itemId?: number | null;
  materialId?: string | null;
  description: string;
  hsnCode?: string;
  unit?: string;
  quantity: number;
  rate: number;
  discountPercent?: number;
  gstRatePercent: number;
};

export type BillIn = {
  kind: BillKind;
  date: string;
  party:
    | { type: "walkin"; name?: string; mobile?: string }
    | { type: "ledger"; ledgerId: number }
    | { type: "new"; name: string; mobile?: string; address?: string; stateCode?: string; gstin?: string };
  placeOfSupply?: string | null;
  ratesIncludeGst?: boolean;
  lines: BillLineIn[];
  payments?: { mode: string; amount: number; ref?: string }[];
  refNumber?: string | null;
  againstBillId?: number | null;
  dueDate?: string | null;
  notes?: string;
};

const isSaleSide = (k: BillKind) => k === "sale" || k === "sale_return";

async function billNumber(tx: Tx, kind: BillKind, date: string) {
  const c = loadConfig();
  const fy = voucherFy(date);
  // Sales bills share the GST invoice series with order invoices (one continuous series per year).
  const key = kind === "sale" ? `invoice-${fy}` : `bill-${kind}-${fy}`;
  const seq = await nextCounter(tx, key);
  const prefix = kind === "sale" ? c.business.invoicePrefix : kind === "purchase" ? "PB" : kind === "sale_return" ? "CN" : "DN";
  return { fy, seq, number: `${seriesPrefix()}${prefix}/${fy}/${String(seq).padStart(4, "0")}` };
}

async function resolveParty(tx: Tx, kind: BillKind, party: BillIn["party"], user: CurrentUser) {
  const business = loadConfig().business.stateCode;
  if (party.type === "walkin") {
    if (!isSaleSide(kind)) throw new Error("Choose or add a supplier for purchase bills");
    return { ledgerId: await sysLedger(tx, "walkin"), customerId: null, supplierId: null, name: party.name?.trim() || "Cash customer", mobile: party.mobile ?? null, address: null, gstin: null, stateCode: business };
  }
  if (party.type === "new") {
    const stateCode = party.stateCode || stateCodeOf(null, party.gstin) || business;
    if (isSaleSide(kind)) {
      const mobile = party.mobile?.trim() ?? "";
      let [cust] = mobile ? await tx.select().from(s.customers).where(eq(s.customers.mobile, mobile)) : [];
      if (!cust)
        [cust] = await tx
          .insert(s.customers)
          .values({ name: party.name, mobile, address: party.address ?? null, stateCode, gstin: party.gstin || null, source: "walk-in", createdBy: user.id })
          .returning();
      const ledgerId = await customerLedger(tx, cust.id);
      return { ledgerId, customerId: cust.id, supplierId: null, name: cust.name, mobile: cust.mobile || null, address: cust.address, gstin: cust.gstin, stateCode: cust.stateCode ?? stateCode };
    }
    let [sup] = await tx.select().from(s.suppliers).where(eq(s.suppliers.name, party.name));
    if (!sup) [sup] = await tx.insert(s.suppliers).values({ name: party.name, mobile: party.mobile || null, gstin: party.gstin || null }).returning();
    const ledgerId = await supplierLedger(tx, sup.id);
    await tx.update(s.ledgers).set({ address: party.address ?? null, stateCode }).where(eq(s.ledgers.id, ledgerId));
    return { ledgerId, customerId: null, supplierId: sup.id, name: sup.name, mobile: sup.mobile, address: party.address ?? null, gstin: sup.gstin, stateCode };
  }
  const [l] = await tx.select().from(s.ledgers).where(eq(s.ledgers.id, party.ledgerId));
  if (!l) throw new Error("Party ledger not found");
  return {
    ledgerId: l.id,
    customerId: l.customerId,
    supplierId: l.supplierId,
    name: l.mailingName || l.name,
    mobile: l.mobile,
    address: l.address,
    gstin: l.gstin,
    stateCode: l.stateCode ?? stateCodeOf(l.state, l.gstin) ?? business,
  };
}

async function itemOnHand(db: Q, itemId: number) {
  const [r] = await db
    .select({ q: sql<number>`coalesce(sum(${s.itemMovements.quantity}),0)::float8` })
    .from(s.itemMovements)
    .where(eq(s.itemMovements.itemId, itemId));
  return Number(r.q);
}

/** Creates a bill, moves stock, records payments and posts every voucher – all in one transaction. */
export async function createBill(tx: Tx, input: BillIn, user: CurrentUser) {
  if (!input.lines.length) throw new Error("Add at least one line");
  const business = loadConfig().business.stateCode;
  const party = await resolveParty(tx, input.kind, input.party, user);
  const placeOfSupply = input.placeOfSupply || party.stateCode || business;
  const interState = placeOfSupply !== business;
  const totals = computeBill(
    input.lines.map((l) => ({ quantity: l.quantity, ratePaise: Math.round(l.rate * 100), discountPercent: l.discountPercent ?? 0, gstRatePercent: l.gstRatePercent })),
    { interState, ratesIncludeGst: !!input.ratesIncludeGst },
  );
  const paid = (input.payments ?? []).reduce((a, p) => a + Math.round(p.amount * 100), 0);
  if (paid > totals.totalPaise) throw new Error(`Payment (${(paid / 100).toFixed(2)}) is more than the bill total (${(totals.totalPaise / 100).toFixed(2)})`);
  const num = await billNumber(tx, input.kind, input.date);
  const [bill] = await tx
    .insert(s.bills)
    .values({
      kind: input.kind,
      number: num.number,
      fy: num.fy,
      seq: num.seq,
      date: input.date,
      ledgerId: party.ledgerId,
      customerId: party.customerId,
      supplierId: party.supplierId,
      partyName: party.name,
      partyMobile: party.mobile,
      partyAddress: party.address,
      partyGstin: party.gstin,
      placeOfSupply,
      interState,
      ratesIncludeGst: !!input.ratesIncludeGst,
      grossPaise: totals.grossPaise,
      discountPaise: totals.discountPaise,
      taxablePaise: totals.taxablePaise,
      cgstPaise: totals.cgstPaise,
      sgstPaise: totals.sgstPaise,
      igstPaise: totals.igstPaise,
      roundOffPaise: totals.roundOffPaise,
      totalPaise: totals.totalPaise,
      refNumber: input.refNumber || null,
      againstBillId: input.againstBillId ?? null,
      dueDate: input.dueDate || null,
      notes: input.notes ?? "",
      createdBy: user.id,
    })
    .returning();

  const warnings: string[] = [];
  for (const [i, l] of input.lines.entries()) {
    const t = totals.lines[i];
    await tx.insert(s.billLines).values({
      billId: bill.id,
      itemId: l.itemId ?? null,
      materialId: l.materialId ?? null,
      description: l.description,
      hsnCode: l.hsnCode ?? "",
      unit: l.unit ?? "pcs",
      quantity: l.quantity,
      ratePaise: Math.round(l.rate * 100),
      discountPercent: l.discountPercent ?? 0,
      discountPaise: t.discountPaise,
      taxablePaise: t.taxablePaise,
      gstRatePercent: l.gstRatePercent,
      cgstPaise: t.cgstPaise,
      sgstPaise: t.sgstPaise,
      igstPaise: t.igstPaise,
      totalPaise: t.totalPaise,
    });
    const inward = input.kind === "purchase" || input.kind === "sale_return";
    if (l.itemId) {
      const [item] = await tx.select().from(s.items).where(eq(s.items.id, l.itemId));
      if (!item) throw new Error(`Unknown item on line ${i + 1}`);
      const onHand = await itemOnHand(tx, item.id);
      if (!inward && onHand < l.quantity) warnings.push(`${item.name}: only ${onHand} in stock`);
      const unitCost = input.kind === "purchase" ? Math.round(t.taxablePaise / l.quantity) : item.avgCostPaise;
      const qty = inward ? l.quantity : -l.quantity;
      await tx.insert(s.itemMovements).values({ itemId: item.id, type: input.kind, quantity: qty, unitCostPaise: unitCost, valuePaise: Math.round(qty * unitCost), billId: bill.id, date: input.date });
      if (input.kind === "purchase") {
        const base = Math.max(onHand, 0);
        const avg = base + l.quantity > 0 ? Math.round((base * item.avgCostPaise + l.quantity * unitCost) / (base + l.quantity)) : unitCost;
        await tx.update(s.items).set({ avgCostPaise: avg, purchasePricePaise: unitCost }).where(eq(s.items.id, item.id));
      }
    } else if (l.materialId) {
      if (isSaleSide(input.kind)) throw new Error("Raw materials can only be on purchase bills");
      const [m] = await tx.select().from(s.materials).where(eq(s.materials.id, l.materialId));
      if (!m) throw new Error(`Unknown material on line ${i + 1}`);
      const onHand = await stockOnHand(tx, m.id);
      const unitCost = input.kind === "purchase" ? Math.round(t.taxablePaise / l.quantity) : m.avgCostPaise;
      const qty = input.kind === "purchase" ? l.quantity : -l.quantity;
      await tx.insert(s.stockMovements).values({
        materialId: m.id,
        type: input.kind === "purchase" ? "purchase" : "adjustment",
        quantity: qty,
        unitCostPaise: unitCost,
        valuePaise: Math.round(qty * unitCost),
        billId: bill.id,
        date: input.date,
        note: `${BILL_LABEL[input.kind]} ${bill.number}`,
      });
      if (input.kind === "purchase") {
        const base = Math.max(onHand, 0);
        const avg = Math.round((base * m.avgCostPaise + l.quantity * unitCost) / (base + l.quantity));
        await tx.update(s.materials).set({ avgCostPaise: avg }).where(eq(s.materials.id, m.id));
      }
    }
  }
  await postBill(tx, bill.id);
  for (const p of input.payments ?? []) {
    if (p.amount <= 0) continue;
    const [pay] = await tx
      .insert(s.billPayments)
      .values({ billId: bill.id, mode: p.mode, amountPaise: Math.round(p.amount * 100), date: input.date, ref: p.ref || null, createdBy: user.id })
      .returning();
    await postBillPayment(tx, pay.id);
  }
  await audit(tx, user.id, "create", "bill", bill.id, null, { number: bill.number, kind: bill.kind, total: bill.totalPaise / 100, party: party.name });
  return { bill, warnings };
}

export async function billPaid(db: Q, billId: number) {
  const [b] = await db.select().from(s.bills).where(eq(s.bills.id, billId));
  const [p] = await db
    .select({ v: sql<number>`coalesce(sum(${s.billPayments.amountPaise}),0)::float8` })
    .from(s.billPayments)
    .where(eq(s.billPayments.billId, billId));
  // Receipts/payments entered in Accounts that reference this bill number also settle it.
  const [m] = b
    ? await db
        .select({ v: sql<number>`coalesce(sum(${s.voucherEntries.crPaise} - ${s.voucherEntries.drPaise}),0)::float8` })
        .from(s.voucherEntries)
        .innerJoin(s.vouchers, eq(s.vouchers.id, s.voucherEntries.voucherId))
        .where(and(eq(s.voucherEntries.ledgerId, b.ledgerId), eq(s.voucherEntries.billRef, b.number), sql`${s.vouchers.sourceType} is null`))
    : [{ v: 0 }];
  const manual = b && (b.kind === "purchase" || b.kind === "sale_return") ? -Number(m.v) : Number(m.v);
  return Number(p.v) + manual;
}

export async function addBillPayment(tx: Tx, billId: number, p: { mode: string; amount: number; date: string; ref?: string }, user: CurrentUser) {
  const [b] = await tx.select().from(s.bills).where(eq(s.bills.id, billId));
  if (!b || b.status === "cancelled") throw new Error("Bill not found or cancelled");
  const due = b.totalPaise - (await billPaid(tx, billId));
  const amount = Math.round(p.amount * 100);
  if (amount > due) throw new Error(`Only ${(due / 100).toFixed(2)} is due on this bill`);
  const [pay] = await tx.insert(s.billPayments).values({ billId, mode: p.mode, amountPaise: amount, date: p.date, ref: p.ref || null, createdBy: user.id }).returning();
  await postBillPayment(tx, pay.id);
  await audit(tx, user.id, "create", "bill_payment", pay.id, null, { bill: b.number, ...p });
}

/** Cancels a bill: reverses its stock, removes its payments and vouchers. The number is kept (shown as cancelled). */
export async function cancelBill(tx: Tx, billId: number, reason: string, user: CurrentUser) {
  const [b] = await tx.select().from(s.bills).where(eq(s.bills.id, billId));
  if (!b || b.status === "cancelled") throw new Error("Bill not found or already cancelled");
  await tx.delete(s.itemMovements).where(eq(s.itemMovements.billId, billId));
  await tx.delete(s.stockMovements).where(eq(s.stockMovements.billId, billId));
  const pays = await tx.select({ id: s.billPayments.id }).from(s.billPayments).where(eq(s.billPayments.billId, billId));
  for (const p of pays) await unpost(tx, "bill_payment", p.id);
  if (pays.length)
    await tx.delete(s.billPayments).where(
      inArray(
        s.billPayments.id,
        pays.map((p) => p.id),
      ),
    );
  await tx
    .update(s.bills)
    .set({ status: "cancelled", notes: `${b.notes ? b.notes + " | " : ""}Cancelled: ${reason}` })
    .where(eq(s.bills.id, billId));
  await unpost(tx, "bill", billId);
  await audit(tx, user.id, "update", "bill", billId, { status: "active" }, { status: "cancelled", reason });
}

export { itemOnHand };
