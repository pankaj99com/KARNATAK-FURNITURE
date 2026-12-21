import { requirePage } from "@/lib/auth";
import { Card, MonthPicker, PageHeader } from "@/components/ui";
import { thisMonth } from "@/server/core";

export const metadata = { title: "Reports" };

const REPORTS = [
  { id: "order-profit", label: "Profit by order", desc: "Revenue, material, labour, overhead and profit for each invoice in the month" },
  { id: "pnl-12-months", label: "Monthly P&L (12 months)", desc: "Trend of revenue, costs, net profit and break-even" },
  { id: "worker-payouts", label: "Worker payouts", desc: "Sq ft, earned, paid, advances and balance per worker" },
  { id: "material-usage", label: "Material usage", desc: "Purchased, issued, wasted and adjusted quantities and values" },
  { id: "enquiry-conversion", label: "Enquiry conversion", desc: "Enquiries by source and outcome" },
  { id: "delays", label: "Delays", desc: "Orders that were or are late against the promised date" },
];

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requirePage("finance.manage");
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : thisMonth();
  return (
    <>
      <PageHeader title="Reports" subtitle="Download CSV (opens in Excel/Sheets). Use your browser's Print → Save as PDF on any page for a PDF." actions={<MonthPicker month={month} base="/admin/reports" />} />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {REPORTS.map((r) => (
          <Card key={r.id} title={r.label}>
            <p className="mb-3 text-sm text-slate-600">{r.desc}</p>
            <a className="btn-secondary" href={`/api/admin/reports/${r.id}?month=${month}`}>
              Download CSV
            </a>
          </Card>
        ))}
        <Card title="Full backup">
          <p className="mb-3 text-sm text-slate-600">Every table as JSON. Keep a copy off-site each week.</p>
          <a className="btn-secondary" href="/api/admin/backup">
            Download backup
          </a>
        </Card>
      </div>
    </>
  );
}
