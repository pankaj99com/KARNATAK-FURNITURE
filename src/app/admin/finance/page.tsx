import { requirePage } from "@/lib/auth";
import { getDb } from "@/db";
import { A, Card, Kpi, MonthPicker, PageHeader, Pill, Table, Td, money, num } from "@/components/ui";
import { cashFlow, monthlyGst, monthlyPnl, receivables, wipValue } from "@/server/finance";
import { thisMonth } from "@/server/core";

export const metadata = { title: "Profit & loss" };

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requirePage("finance.manage");
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : thisMonth();
  const db = await getDb();
  const [p, cash, gst, recv, wip] = await Promise.all([monthlyPnl(db, month), cashFlow(db, month), monthlyGst(db, month), receivables(db), wipValue(db)]);
  const pct = (x: number) => (p.revenue > 0 ? `${num((x / p.revenue) * 100)}%` : "-");
  const line = (label: string, v: number, opts: { strong?: boolean; neg?: boolean } = {}) => (
    <tr className={opts.strong ? "bg-slate-50 font-semibold" : ""}>
      <Td>{label}</Td>
      <Td className="text-right">{opts.neg ? `(${money(v)})` : money(v)}</Td>
      <Td className="text-right text-slate-500">{pct(v)}</Td>
    </tr>
  );

  return (
    <>
      <PageHeader title="Profit & loss" subtitle="Revenue = invoices in the month (excl. GST); material and labour = actual cost of those invoiced orders" actions={<MonthPicker month={month} base="/admin/finance" />} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Net profit" value={money(p.netProfit)} tone={p.netProfit >= 0 ? "good" : "bad"} hint={`${num(p.netMarginPercent)}% of revenue`} />
        <Kpi label="Break-even revenue" value={p.breakEvenRevenue ? money(p.breakEvenRevenue) : "not reached"} />
        <Kpi label="Break-even sq ft" value={p.breakEvenSqFt ? num(p.breakEvenSqFt, 0) : "not reached"} hint={`Invoiced ${num(p.sqFtInvoiced, 0)} sq ft`} />
        <Kpi label="Work in progress" value={money(wip)} hint="Not in P&L until invoiced" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={`P&L ${month}`}>
          <Table head={["Line", "Amount", "% of revenue"]}>
            {line("Revenue", p.revenue, { strong: true })}
            {line("Material cost", p.materialCost, { neg: true })}
            {line("Labour (piece-rate)", p.labourCost, { neg: true })}
            {line("Gross profit", p.grossProfit, { strong: true })}
            {line("Salaries", p.overheadDetail.salaries, { neg: true })}
            {line("Expenses", p.overheadDetail.expenses, { neg: true })}
            {line("Depreciation", p.overheadDetail.depreciation, { neg: true })}
            {p.overheadDetail.gatewayFees > 0 && line("Payment gateway fees", p.overheadDetail.gatewayFees, { neg: true })}
            {line("Total overheads", p.overheads, { neg: true })}
            {line("Net profit", p.netProfit, { strong: true })}
          </Table>
        </Card>
        <div className="space-y-4">
          <Card title="Cash flow">
            <Table head={["", "Amount"]}>
              <tr>
                <Td>Cash in (customer payments)</Td>
                <Td>{money(cash.cashIn)}</Td>
              </tr>
              <tr>
                <Td>Suppliers paid</Td>
                <Td>({money(cash.out.suppliers)})</Td>
              </tr>
              <tr>
                <Td>Workers paid (incl. advances)</Td>
                <Td>({money(cash.out.workers)})</Td>
              </tr>
              <tr>
                <Td>Salaries paid</Td>
                <Td>({money(cash.out.salaries)})</Td>
              </tr>
              <tr>
                <Td>Expenses paid (incl. GST)</Td>
                <Td>({money(cash.out.expenses)})</Td>
              </tr>
              <tr className="bg-slate-50 font-semibold">
                <Td>Net cash</Td>
                <Td className={cash.net < 0 ? "text-red-700" : "text-emerald-700"}>{money(cash.net)}</Td>
              </tr>
            </Table>
          </Card>
          <Card title="GST summary (for your accountant)">
            <Table head={["", "Amount"]}>
              <tr>
                <Td>Output GST (invoices)</Td>
                <Td>{money(gst.outputGst, 2)}</Td>
              </tr>
              <tr>
                <Td>Input GST (purchases + expenses)</Td>
                <Td>({money(gst.inputGst, 2)})</Td>
              </tr>
              <tr className="bg-slate-50 font-semibold">
                <Td>{gst.creditCarriedForward > 0 ? "Credit carried forward" : "Net GST payable"}</Td>
                <Td>{money(gst.creditCarriedForward > 0 ? gst.creditCarriedForward : gst.netPayable, 2)}</Td>
              </tr>
            </Table>
          </Card>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Profit by invoiced order">
          <Table head={["Invoice", "Revenue", "Material", "Labour", "Overhead", "Profit"]} empty="No invoices this month.">
            {p.perOrder.map((r) => (
              <tr key={r.invoice}>
                <Td>
                  <A href={`/admin/orders/${r.orderId}`}>{r.invoice}</A>
                </Td>
                <Td>{money(r.revenue)}</Td>
                <Td>{money(r.material)}</Td>
                <Td>{money(r.labour)}</Td>
                <Td>{money(r.overhead)}</Td>
                <Td className={r.profit < 0 ? "font-semibold text-red-700" : "font-semibold"}>{money(r.profit)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Receivables">
          <Table head={["Order", "Customer", "Due", "Age", "Bucket"]} empty="Nothing owed.">
            {recv.map((r) => (
              <tr key={r.orderId}>
                <Td>
                  <A href={`/admin/orders/${r.orderId}`}>{r.code}</A>
                </Td>
                <Td>{r.customer}</Td>
                <Td className="font-semibold">{money(r.due)}</Td>
                <Td>{r.days} d</Td>
                <Td>
                  <Pill status={r.bucket === "60+" || r.bucket === "31-60" ? "warning" : "open"} label={r.bucket} />
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
