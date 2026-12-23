import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { GST_STATES } from "@/lib/gst-states";
import { AccountsTabs, DateRange } from "@/components/accounts";
import { Card, Kpi, PageHeader, Table, Td, dateStr, num, paise } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";
import { gstReport } from "@/server/accounts";
import { today } from "@/server/core";

export const metadata = { title: "GST" };

function monthEnd(d: string) {
  const [y, m] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export default async function GstPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePage("accounts.view");
  const sp = await searchParams;
  const t = today();
  const from = sp.from ?? `${t.slice(0, 7)}-01`;
  const to = sp.to ?? monthEnd(from);
  const db = await getDb();
  const g = await gstReport(db, from, to);

  return (
    <>
      <PageHeader title="GST returns" subtitle={`${dateStr(from)} to ${dateStr(to)} · GSTR-1 and GSTR-3B summaries (check with your CA before filing)`} actions={<PrintButton />} />
      <AccountsTabs active="/admin/accounts/gst" />
      <DateRange base="/admin/accounts/gst" from={from} to={to} />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Outward taxable value" value={paise(g.outward.taxable)} />
        <Kpi label="Output tax" value={paise(g.outward.tax)} hint={`CGST ${paise(g.outward.cgst)} · SGST ${paise(g.outward.sgst)} · IGST ${paise(g.outward.igst)}`} />
        <Kpi label="Input tax credit" value={paise(g.inputTax)} hint="purchase bills + materials + expenses" />
        <Kpi label="Net GST payable" value={paise(g.netPayable)} tone={g.netPayable > 0 ? "bad" : "good"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="GSTR-1 · B2B invoices (registered customers)">
          <Table head={["Invoice", "Date", "Party", "GSTIN", "Rate", "Taxable", "Tax"]} empty="No B2B invoices.">
            {g.b2b.map((r, i) => (
              <tr key={i}>
                <Td>{r.number}</Td>
                <Td>{dateStr(r.date)}</Td>
                <Td>{r.party}</Td>
                <Td>{r.gstin}</Td>
                <Td>{r.rate}%</Td>
                <Td className="text-right">{paise(r.sign * r.taxable, 2)}</Td>
                <Td className="text-right">{paise(r.sign * (r.cgst + r.sgst + r.igst), 2)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="GSTR-1 · B2C (unregistered) by rate and place of supply">
          <Table head={["Place of supply", "Rate", "Taxable", "CGST", "SGST", "IGST"]} empty="No B2C sales.">
            {g.b2c.map((r, i) => (
              <tr key={i}>
                <Td>
                  {r.pos} {GST_STATES[r.pos] ?? ""}
                </Td>
                <Td>{r.rate}%</Td>
                <Td className="text-right">{paise(r.taxable, 2)}</Td>
                <Td className="text-right">{paise(r.cgst, 2)}</Td>
                <Td className="text-right">{paise(r.sgst, 2)}</Td>
                <Td className="text-right">{paise(r.igst, 2)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="GSTR-1 · HSN summary">
          <Table head={["HSN", "Rate", "Qty", "Taxable", "Tax"]} empty="No outward supplies.">
            {g.hsn.map((r, i) => (
              <tr key={i}>
                <Td>{r.hsn}</Td>
                <Td>{r.rate}%</Td>
                <Td className="text-right">{num(r.qty, 2)}</Td>
                <Td className="text-right">{paise(r.taxable, 2)}</Td>
                <Td className="text-right">{paise(r.tax, 2)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="GSTR-3B summary">
          <Table head={["Section", "Taxable value", "Tax"]}>
            <tr>
              <Td>3.1(a) Outward taxable supplies</Td>
              <Td className="text-right">{paise(g.outward.taxable, 2)}</Td>
              <Td className="text-right">{paise(g.outward.tax, 2)}</Td>
            </tr>
            <tr>
              <Td>4(A) ITC – purchase bills</Td>
              <Td className="text-right">{paise(g.itc.billsTaxable, 2)}</Td>
              <Td className="text-right">{paise(g.itc.bills, 2)}</Td>
            </tr>
            <tr>
              <Td>4(A) ITC – raw material purchases</Td>
              <Td className="text-right">{paise(g.itc.materialsTaxable, 2)}</Td>
              <Td className="text-right">{paise(g.itc.materials, 2)}</Td>
            </tr>
            <tr>
              <Td>4(A) ITC – expenses</Td>
              <Td className="text-right">{paise(g.itc.expensesTaxable, 2)}</Td>
              <Td className="text-right">{paise(g.itc.expenses, 2)}</Td>
            </tr>
            <tr className="font-semibold">
              <Td>Net tax payable (output − ITC)</Td>
              <Td>{""}</Td>
              <Td className="text-right">{paise(g.netPayable, 2)}</Td>
            </tr>
          </Table>
        </Card>
      </div>
    </>
  );
}
