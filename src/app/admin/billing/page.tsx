import Link from "next/link";
import { and, desc, eq, gte, ilike, lte, or, sql } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { BILL_KINDS } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { Card, Kpi, PageHeader, Pill, Table, Td, dateStr, paise } from "@/components/ui";
import { BILL_LABEL } from "@/server/billing";
import { today } from "@/server/core";

export const metadata = { title: "Billing" };

export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePage();
  if (!can(user.role, "billing.sale") && !can(user.role, "billing.purchase")) await requirePage("billing.sale");
  const sp = await searchParams;
  const t = today();
  const from = sp.from ?? `${t.slice(0, 7)}-01`;
  const to = sp.to ?? t;
  const kind = BILL_KINDS.includes(sp.kind as never) ? (sp.kind as (typeof BILL_KINDS)[number]) : undefined;
  const q = sp.q?.trim();
  const db = await getDb();
  const allowedKinds = BILL_KINDS.filter((k) => can(user.role, k.startsWith("sale") ? "billing.sale" : "billing.purchase"));
  const conds = [
    gte(s.bills.date, from),
    lte(s.bills.date, to),
    sql`${s.bills.kind} in (${sql.join(
      allowedKinds.map((k) => sql`${k}`),
      sql`, `,
    )})`,
  ];
  if (kind) conds.push(eq(s.bills.kind, kind));
  if (q) conds.push(or(ilike(s.bills.number, `%${q}%`), ilike(s.bills.partyName, `%${q}%`), ilike(s.bills.partyMobile, `%${q}%`))!);
  const rows = await db
    .select({
      b: s.bills,
      paid: sql<number>`coalesce((select sum(bp.amount_paise) from bill_payments bp where bp.bill_id = ${s.bills.id}),0)::float8`,
    })
    .from(s.bills)
    .where(and(...conds))
    .orderBy(desc(s.bills.date), desc(s.bills.id))
    .limit(500);

  const [todaySales] = await db
    .select({ v: sql<number>`coalesce(sum(${s.bills.totalPaise}),0)::float8`, n: sql<number>`count(*)::int` })
    .from(s.bills)
    .where(and(eq(s.bills.kind, "sale"), eq(s.bills.status, "active"), eq(s.bills.date, t)));
  const collections = await db
    .select({ mode: s.billPayments.mode, v: sql<number>`sum(${s.billPayments.amountPaise})::float8` })
    .from(s.billPayments)
    .innerJoin(s.bills, eq(s.bills.id, s.billPayments.billId))
    .where(and(eq(s.billPayments.date, t), eq(s.bills.kind, "sale")))
    .groupBy(s.billPayments.mode);
  const active = rows.filter((r) => r.b.status === "active");
  const net = (plus: string, minus: string) =>
    active.filter((r) => r.b.kind === plus).reduce((a, r) => a + r.b.totalPaise, 0) - active.filter((r) => r.b.kind === minus).reduce((a, r) => a + r.b.totalPaise, 0);

  return (
    <>
      <PageHeader
        title="Billing"
        subtitle="Every bill updates stock, customer/supplier balances, cash/bank and GST automatically"
        actions={
          <>
            {can(user.role, "billing.sale") && (
              <>
                <Link href="/admin/billing/new?kind=sale" className="btn">
                  + New sale bill
                </Link>
                <Link href="/admin/billing/new?kind=sale_return" className="btn-secondary">
                  Sales return
                </Link>
              </>
            )}
            {can(user.role, "billing.purchase") && (
              <>
                <Link href="/admin/billing/new?kind=purchase" className="btn-secondary">
                  + Purchase bill
                </Link>
                <Link href="/admin/billing/new?kind=purchase_return" className="btn-secondary">
                  Purchase return
                </Link>
              </>
            )}
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Sales today" value={paise(Number(todaySales.v))} hint={`${todaySales.n} bill(s)`} />
        <Kpi label="Collected today" value={paise(collections.reduce((a, c) => a + Number(c.v), 0))} hint={collections.map((c) => `${c.mode} ${paise(Number(c.v))}`).join(" · ") || "-"} />
        <Kpi label="Net sales (shown period)" value={paise(net("sale", "sale_return"))} />
        <Kpi label="Net purchases (shown period)" value={paise(net("purchase", "purchase_return"))} />
      </div>
      <Card>
        <form className="mb-3 flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="mb-1 block font-medium">From</span>
            <input type="date" name="from" defaultValue={from} className="input" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">To</span>
            <input type="date" name="to" defaultValue={to} className="input" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Type</span>
            <select name="kind" defaultValue={kind ?? ""} className="input">
              <option value="">All</option>
              {allowedKinds.map((k) => (
                <option key={k} value={k}>
                  {BILL_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Search</span>
            <input name="q" defaultValue={q} placeholder="Bill no., party, mobile" className="input" />
          </label>
          <button className="btn-secondary">Show</button>
        </form>
        <Table head={["Date", "Number", "Type", "Party", "Total", "Paid", "Due", "Status"]} empty="No bills in this period.">
          {rows.map(({ b, paid }) => {
            const due = b.status === "active" ? b.totalPaise - Number(paid) : 0;
            return (
              <tr key={b.id}>
                <Td>{dateStr(b.date)}</Td>
                <Td>
                  <Link href={`/admin/billing/${b.id}`} className="link">
                    {b.number}
                  </Link>
                </Td>
                <Td>{BILL_LABEL[b.kind]}</Td>
                <Td>{b.partyName}</Td>
                <Td className="text-right tabular-nums">{paise(b.totalPaise, 2)}</Td>
                <Td className="text-right tabular-nums">{paise(Number(paid), 2)}</Td>
                <Td className={`text-right tabular-nums ${due > 0 ? "font-semibold text-amber-700" : ""}`}>{paise(due, 2)}</Td>
                <Td>
                  <Pill status={b.status === "cancelled" ? "cancelled" : due > 0 ? "pending" : "ok"} label={b.status === "cancelled" ? "cancelled" : due > 0 ? "due" : "paid"} />
                </Td>
              </tr>
            );
          })}
        </Table>
      </Card>
    </>
  );
}
