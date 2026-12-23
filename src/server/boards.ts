import "server-only";
import { and, desc, eq, gte, inArray, isNotNull, lte, ne, or, sql } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import { billPaid } from "./billing";
import { paidOnOrder } from "./orders";
import { itemStock, partyOutstanding } from "./accounts";
import { stockOnHand, today } from "./core";

export type Card = { id: string; title: string; subtitle?: string; meta?: string; amount?: number; href?: string; tone?: "bad" | "warn" | "good" };
export type Column = { id: string; title: string; tone?: "bad" | "warn" | "good"; cards: Card[]; note?: string };

const daysSince = (d: string | Date) => Math.floor((Date.now() - new Date(typeof d === "string" ? `${d}T00:00:00` : d).getTime()) / 86_400_000);
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

/* ---------- Sales pipeline ---------- */

export async function salesBoard(db: DB): Promise<Column[]> {
  const since = new Date(Date.now() - 60 * 86_400_000);
  const rows = await db
    .select({ e: s.enquiries, c: s.customers, pt: s.productTypes.name, owner: s.users.name })
    .from(s.enquiries)
    .leftJoin(s.customers, eq(s.customers.id, s.enquiries.customerId))
    .leftJoin(s.productTypes, eq(s.productTypes.id, s.enquiries.productTypeId))
    .leftJoin(s.users, eq(s.users.id, s.enquiries.ownerId))
    .where(or(inArray(s.enquiries.status, ["new", "contacted", "quoted"]), gte(s.enquiries.lastActionAt, since)))
    .orderBy(desc(s.enquiries.lastActionAt));
  const ids = rows.map((r) => r.e.id);
  const quotes = ids.length
    ? await db
        .select({ enquiryId: s.quotes.enquiryId, total: s.quotes.grandTotalPaise, id: s.quotes.id })
        .from(s.quotes)
        .where(and(inArray(s.quotes.enquiryId, ids), ne(s.quotes.status, "superseded")))
        .orderBy(desc(s.quotes.id))
    : [];
  const value = new Map<number, number>();
  for (const q of quotes) if (q.enquiryId && !value.has(q.enquiryId)) value.set(q.enquiryId, q.total);
  const t = today();
  const card = ({ e, c, pt, owner }: (typeof rows)[number]): Card => {
    const overdue = !!e.nextActionAt && e.nextActionAt < t && ["new", "contacted", "quoted"].includes(e.status);
    return {
      id: `e${e.id}`,
      title: c?.name ?? "Customer",
      subtitle: [pt, owner].filter(Boolean).join(" · "),
      meta: e.status === "lost" ? `Lost: ${e.lostReason ?? "-"}` : e.nextActionAt ? `${overdue ? "Overdue: " : "Next: "}${e.nextActionAt}` : `${daysSince(e.lastActionAt)} days since last action`,
      amount: value.get(e.id),
      href: `/admin/enquiries/${e.id}`,
      tone: overdue ? "bad" : undefined,
    };
  };
  const col = (id: string, title: string, tone?: Column["tone"], note?: string): Column => ({ id, title, tone, note, cards: rows.filter((r) => r.e.status === id).map(card) });
  return [col("new", "New"), col("contacted", "Contacted"), col("quoted", "Quoted", "warn"), col("converted", "Won", "good", "last 60 days"), col("lost", "Lost", "bad", "last 60 days")];
}

/* ---------- Orders ---------- */

export async function ordersBoard(db: DB, showMoney: boolean): Promise<Column[]> {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const rows = await db
    .select({ o: s.orders, c: s.customers.name, pt: s.productTypes.name })
    .from(s.orders)
    .leftJoin(s.customers, eq(s.customers.id, s.orders.customerId))
    .leftJoin(s.productTypes, eq(s.productTypes.id, s.orders.productTypeId))
    .where(or(inArray(s.orders.status, ["open", "in_production", "ready"]), and(eq(s.orders.status, "dispatched"), gte(s.orders.dispatchedAt, since))))
    .orderBy(desc(s.orders.createdAt));
  const t = today();
  const cards: (Card & { status: string })[] = [];
  for (const { o, c, pt } of rows) {
    const due = showMoney && o.kind !== "stock" ? o.grandTotalPaise - (await paidOnOrder(db, o.id)) : undefined;
    const late = !!o.dueDate && o.dueDate < t && o.status !== "dispatched";
    cards.push({
      status: o.status,
      id: `o${o.id}`,
      title: `${o.code}${o.kind === "stock" ? " (stock job)" : ""}`,
      subtitle: [c, pt].filter(Boolean).join(" · "),
      meta: o.status === "dispatched" ? `Dispatched ${o.dispatchedAt?.toISOString().slice(0, 10)}` : o.dueDate ? `${late ? "Late – due " : "Due "}${o.dueDate}` : "No due date",
      amount: due && due > 50 ? due : undefined,
      href: `/admin/orders/${o.id}`,
      tone: late ? "bad" : due && due > 50 && o.status === "dispatched" ? "warn" : undefined,
    });
  }
  const col = (id: string, title: string, tone?: Column["tone"], note?: string): Column => ({ id, title, tone, note, cards: cards.filter((x) => x.status === id) });
  return [col("open", "Open"), col("in_production", "In production"), col("ready", "Ready", "good"), col("dispatched", "Dispatched", undefined, showMoney ? "last 30 days · amount = balance due" : "last 30 days")];
}

/* ---------- Collections / payables (party-wise, aged by oldest unpaid bill) ---------- */

async function oldestUnpaid(db: DB, kind: "receivable" | "payable") {
  const oldest = new Map<number, { date: string; ref: string }>();
  const note = (ledgerId: number | null | undefined, date: string, ref: string) => {
    if (!ledgerId) return;
    const cur = oldest.get(ledgerId);
    if (!cur || date < cur.date) oldest.set(ledgerId, { date, ref });
  };
  const bills = await db
    .select()
    .from(s.bills)
    .where(and(eq(s.bills.status, "active"), eq(s.bills.kind, kind === "receivable" ? "sale" : "purchase")));
  for (const b of bills) if (b.totalPaise - (await billPaid(db, b.id)) > 50) note(b.ledgerId, b.dueDate ?? b.date, b.number);
  if (kind === "receivable") {
    const inv = await db
      .select({ i: s.invoices, ledgerId: s.ledgers.id })
      .from(s.invoices)
      .innerJoin(s.orders, eq(s.orders.id, s.invoices.orderId))
      .innerJoin(s.ledgers, eq(s.ledgers.customerId, s.orders.customerId));
    for (const { i, ledgerId } of inv) if (i.totalPaise - (await paidOnOrder(db, i.orderId)) > 50) note(ledgerId, i.date, i.number);
  } else {
    const mp = await db
      .select({ p: s.materialPurchases, ledgerId: s.ledgers.id })
      .from(s.materialPurchases)
      .innerJoin(s.ledgers, eq(s.ledgers.supplierId, s.materialPurchases.supplierId));
    const paid = new Map(
      (
        await db
          .select({ id: s.supplierPayments.purchaseId, v: sql<number>`sum(${s.supplierPayments.amountPaise})::float8` })
          .from(s.supplierPayments)
          .groupBy(s.supplierPayments.purchaseId)
      ).map((x) => [x.id, Number(x.v)]),
    );
    for (const { p, ledgerId } of mp) if (p.totalPaise - (paid.get(p.id) ?? 0) > 50) note(ledgerId, p.dueDate ?? p.date, p.invoiceRef ?? `MP-${p.id}`);
  }
  return oldest;
}

export async function collectionsBoard(db: DB): Promise<Column[]> {
  const t = today();
  const parties = (await partyOutstanding(db, "receivable", t)).filter((p) => p.balance > 0);
  const oldest = await oldestUnpaid(db, "receivable");
  const cols: Column[] = [
    { id: "opening", title: "Opening / on account", cards: [], note: "no unpaid bill in the app" },
    { id: "notdue", title: "Not yet due", tone: "good", cards: [] },
    { id: "0-30", title: "0–30 days", cards: [] },
    { id: "31-60", title: "31–60 days", tone: "warn", cards: [] },
    { id: "61-90", title: "61–90 days", tone: "warn", cards: [] },
    { id: "90+", title: "90+ days", tone: "bad", cards: [] },
  ];
  for (const p of parties) {
    const o = oldest.get(p.ledger.id);
    const days = o ? daysSince(o.date) : null;
    const id = days == null ? "opening" : days < 0 ? "notdue" : days <= 30 ? "0-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "90+";
    cols
      .find((c) => c.id === id)!
      .cards.push({ id: `l${p.ledger.id}`, title: p.ledger.name, subtitle: p.ledger.mobile ?? undefined, meta: o ? `Oldest ${o.ref} · ${days! < 0 ? `due in ${-days!} days` : `${days} days`}` : undefined, amount: p.balance, href: `/admin/accounts/ledgers/${p.ledger.id}` });
  }
  return cols;
}

export async function payablesBoard(db: DB): Promise<Column[]> {
  const t = today();
  const week = addDays(t, 7);
  const parties = (await partyOutstanding(db, "payable", t)).filter((p) => p.balance > 0);
  const oldest = await oldestUnpaid(db, "payable");
  const cols: Column[] = [
    { id: "overdue", title: "Overdue", tone: "bad", cards: [] },
    { id: "week", title: "Due within 7 days", tone: "warn", cards: [] },
    { id: "later", title: "Due later", tone: "good", cards: [] },
    { id: "opening", title: "Opening / on account", cards: [], note: "no unpaid bill in the app" },
  ];
  for (const p of parties) {
    const o = oldest.get(p.ledger.id);
    const id = !o ? "opening" : o.date < t ? "overdue" : o.date <= week ? "week" : "later";
    cols
      .find((c) => c.id === id)!
      .cards.push({ id: `l${p.ledger.id}`, title: p.ledger.name, subtitle: p.ledger.mobile ?? undefined, meta: o ? `${o.ref} · due ${o.date}` : undefined, amount: p.balance, href: `/admin/accounts/ledgers/${p.ledger.id}` });
  }
  return cols;
}

/* ---------- Bills ---------- */

export async function billsBoard(db: DB, kinds: ("sale" | "purchase")[], month: string): Promise<Column[]> {
  if (!kinds.length) return [];
  const from = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const rows = await db
    .select()
    .from(s.bills)
    .where(and(inArray(s.bills.kind, kinds), gte(s.bills.date, from), lte(s.bills.date, to)))
    .orderBy(desc(s.bills.date), desc(s.bills.id));
  const cols: Column[] = [
    { id: "unpaid", title: "Unpaid", tone: "bad", cards: [], note: "amount = due" },
    { id: "part", title: "Part-paid", tone: "warn", cards: [], note: "amount = due" },
    { id: "paid", title: "Paid", tone: "good", cards: [] },
    { id: "cancelled", title: "Cancelled", cards: [] },
  ];
  for (const b of rows) {
    const paid = b.status === "cancelled" ? 0 : await billPaid(db, b.id);
    const due = b.totalPaise - paid;
    const id = b.status === "cancelled" ? "cancelled" : due <= 50 ? "paid" : paid > 0 ? "part" : "unpaid";
    cols
      .find((c) => c.id === id)!
      .cards.push({
        id: `b${b.id}`,
        title: b.number,
        subtitle: `${b.kind === "purchase" ? "Purchase · " : ""}${b.partyName}`,
        meta: `${b.date}${b.dueDate && id !== "paid" ? ` · due ${b.dueDate}` : ""}`,
        amount: id === "paid" || id === "cancelled" ? b.totalPaise : due,
        href: `/admin/billing/${b.id}`,
        tone: id !== "paid" && id !== "cancelled" && !!b.dueDate && b.dueDate < today() ? "bad" : undefined,
      });
  }
  return cols;
}

/* ---------- Stock ---------- */

export async function stockBoard(db: DB, opts: { items: boolean; materials: boolean }): Promise<Column[]> {
  const cutoff = addDays(today(), -60);
  type Row = { id: string; name: string; unit: string; qty: number; reorder: number; value: number; lastOut: string | null; href: string; kind: string };
  const all: Row[] = [];
  if (opts.items) {
    const last = new Map(
      (
        await db
          .select({ id: s.itemMovements.itemId, d: sql<string>`max(${s.itemMovements.date})::text` })
          .from(s.itemMovements)
          .where(eq(s.itemMovements.type, "sale"))
          .groupBy(s.itemMovements.itemId)
      ).map((r) => [r.id, r.d]),
    );
    for (const r of await itemStock(db))
      if (r.item.active) all.push({ id: `i${r.item.id}`, name: r.item.name, unit: r.item.unit, qty: r.onHand, reorder: r.item.reorderLevel, value: r.value, lastOut: last.get(r.item.id) ?? null, href: `/admin/items?q=${encodeURIComponent(r.item.sku)}`, kind: "Item" });
  }
  if (opts.materials) {
    const last = new Map(
      (
        await db
          .select({ id: s.stockMovements.materialId, d: sql<string>`max(${s.stockMovements.date})::text` })
          .from(s.stockMovements)
          .where(and(eq(s.stockMovements.type, "issued"), isNotNull(s.stockMovements.orderId)))
          .groupBy(s.stockMovements.materialId)
      ).map((r) => [r.id, r.d]),
    );
    for (const m of await db.select().from(s.materials).where(eq(s.materials.active, true))) {
      const qty = await stockOnHand(db, m.id);
      all.push({ id: `m${m.id}`, name: m.name, unit: m.unit, qty, reorder: m.reorderLevel, value: Math.round(qty * m.avgCostPaise), lastOut: last.get(m.id) ?? null, href: "/admin/materials", kind: "Material" });
    }
  }
  const cols: Column[] = [
    { id: "out", title: "Out of stock", tone: "bad", cards: [] },
    { id: "low", title: "Below reorder level", tone: "warn", cards: [] },
    { id: "slow", title: "Slow-moving", cards: [], note: "no sale/use in 60 days" },
    { id: "ok", title: "OK", tone: "good", cards: [] },
  ];
  for (const r of all) {
    const id = r.qty <= 0 ? "out" : r.qty < r.reorder ? "low" : !r.lastOut || r.lastOut < cutoff ? "slow" : "ok";
    const q = Math.round(r.qty * 100) / 100;
    cols
      .find((c) => c.id === id)!
      .cards.push({ id: r.id, title: r.name, subtitle: `${r.kind} · ${q} ${r.unit}${r.reorder ? ` (reorder at ${r.reorder})` : ""}`, meta: r.lastOut ? `Last out ${r.lastOut}` : "Never sold / used", amount: r.value > 0 ? r.value : undefined, href: r.href });
  }
  return cols;
}
