import { getT } from "@/lib/lang";
import { desc, inArray } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { A, Card, Kpi, Notice, PageHeader, Pill, Table, Td, dateStr, money, num, paise } from "@/components/ui";
import { cashFlow, dashboardAlerts, monthlyPnl, openEnquiryCount, receivables, stageSummary, wipValue } from "@/server/finance";
import { getOverheadRate, thisMonth } from "@/server/core";
import { lookups } from "@/server/lookups";

export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  await requirePage("dashboard");
  const t = await getT();
  const sp = await searchParams;
  const db = await getDb();
  const month = thisMonth();
  const [pnl, cash, alerts, stages, enquiries, wip, recv, oh] = await Promise.all([
    monthlyPnl(db, month),
    cashFlow(db, month),
    dashboardAlerts(db),
    stageSummary(db),
    openEnquiryCount(db),
    wipValue(db),
    receivables(db),
    getOverheadRate(db, month),
  ]);
  const L = await lookups();
  const stageLabel = (id: string | null) => (id ? L.stageName(id) : "Not started");
  const inProd = await db
    .select()
    .from(s.orders)
    .where(inArray(s.orders.status, ["open", "in_production", "ready"]))
    .orderBy(desc(s.orders.createdAt))
    .limit(8);
  const due = recv.reduce((t, r) => t + r.due, 0);
  const attention =
    alerts.staleEnquiries.length + alerts.late.length + alerts.ageing.length + alerts.pendingApprovals.length + alerts.overdue.length + alerts.lowStock.length + alerts.salaryWarnings.length;

  return (
    <>
      <PageHeader title="Dashboard" subtitle={`${t("This month")} (${month})`} />
      {sp.denied && (
        <div className="mb-4">
          <Notice tone="warn">You don&apos;t have access to that page.</Notice>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Revenue (invoiced)" value={money(pnl.revenue)} hint={`${num(pnl.sqFtInvoiced)} sq ft`} />
        <Kpi label="Gross margin" value={`${num(pnl.grossMarginPercent)}%`} hint={money(pnl.grossProfit)} />
        <Kpi label="Net profit" value={money(pnl.netProfit)} tone={pnl.netProfit >= 0 ? "good" : "bad"} hint={`${num(pnl.netMarginPercent)}% of revenue`} />
        <Kpi
          label="Break-even"
          value={pnl.breakEvenRevenue ? money(pnl.breakEvenRevenue) : "not reached"}
          hint={pnl.breakEvenSqFt ? `≈ ${num(pnl.breakEvenSqFt, 0)} sq ft / month` : undefined}
        />
        <Kpi label="Cash in − out" value={money(cash.net)} tone={cash.net >= 0 ? "good" : "bad"} hint={`In ${money(cash.cashIn)} · Out ${money(cash.cashOut)}`} />
        <Kpi label="Receivables" value={money(due)} hint={`${recv.length} orders with balance`} />
        <Kpi label="Work in progress" value={money(wip)} hint={t("Material + labour on open jobs")} />
        <Kpi label="Overhead / sq ft" value={money(oh.rate, 2)} hint={oh.source === "allocated" ? `from ${num(oh.sqFt, 0)} sq ft last month` : "default (no history yet)"} />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card title={`${t("Needs attention")} (${attention})`}>
          {attention === 0 ? (
            <p className="text-sm text-slate-600">{t("All clear.")}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {alerts.pendingApprovals.map((q) => (
                <li key={`q${q.id}`}>
                  <Pill status="pending" label="approval" /> Quote <A href={`/admin/quotes/${q.id}`}>{q.code}</A> needs discount/margin approval
                </li>
              ))}
              {alerts.salaryWarnings.map((w) => (
                <li key={`s${w.staff.id}`}>
                  <Pill status="warning" label="min wage" /> {w.staff.name} ({w.staff.role}) paid {money(w.salary)} &lt; floor {money(w.floor)}
                </li>
              ))}
              {alerts.late.map((o) => (
                <li key={`l${o.id}`}>
                  <Pill status="warning" label="late" /> Order <A href={`/admin/orders/${o.id}`}>{o.code}</A> due {dateStr(o.dueDate)}
                </li>
              ))}
              {alerts.overdue.map((r) => (
                <li key={`r${r.orderId}`}>
                  <Pill status="warning" label="overdue" /> {r.code} – {r.customer} owes {money(r.due)} ({r.days} days)
                </li>
              ))}
              {alerts.lowStock.map((m) => (
                <li key={`m${m.material.id}`}>
                  <Pill status="warning" label="low stock" /> {m.material.name}: {num(m.onHand)} {m.material.unit} (reorder at {num(m.material.reorderLevel)})
                </li>
              ))}
              {alerts.staleEnquiries.map((e) => (
                <li key={`e${e.id}`}>
                  <Pill status="new" label="no action" /> Enquiry <A href={`/admin/enquiries/${e.id}`}>#{e.id}</A> untouched since {dateStr(e.lastActionAt)}
                </li>
              ))}
              {alerts.ageing.map((r) => (
                <li key={`a${r.id}`}>
                  <Pill status="in_stock" label="ageing" /> {r.name} in stock since {dateStr(r.createdAt)}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Pipeline">
          <div className="mb-3 text-sm">
            {t("Open enquiries")}: <strong>{enquiries}</strong>
          </div>
          <div className="flex flex-wrap gap-2">
            {stages.map((st) => (
              <span key={st.stage ?? "none"} className="rounded-md bg-slate-100 px-3 py-2 text-sm">
                {stageLabel(st.stage)}: <strong>{st.n}</strong>
              </span>
            ))}
            {!stages.length && <span className="text-sm text-slate-600">{t("No jobs in production.")}</span>}
          </div>
        </Card>
      </div>

      <div className="mt-5">
        <Card title="Recent jobs" actions={<A href="/admin/production">{t("Production board →")}</A>}>
          <Table head={["Order", "Status", "Stage", "Sq ft", "Value", "Due"]}>
            {inProd.map((o) => (
              <tr key={o.id}>
                <Td>
                  <A href={`/admin/orders/${o.id}`}>{o.code}</A>
                </Td>
                <Td>
                  <Pill status={o.status} />
                </Td>
                <Td>{o.currentStage ? stageLabel(o.currentStage) : "-"}</Td>
                <Td>{num(o.chargedSqFt)}</Td>
                <Td>{o.kind === "stock" ? "stock job" : paise(o.grandTotalPaise)}</Td>
                <Td>{dateStr(o.dueDate)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
