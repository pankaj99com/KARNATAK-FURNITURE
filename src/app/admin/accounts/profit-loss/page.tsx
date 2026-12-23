import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { loadConfig } from "@/lib/config";
import { AccountsTabs, DateRange, TStatement, fyStart } from "@/components/accounts";
import { Kpi, PageHeader, dateStr, paise } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";
import { profitLossReport } from "@/server/accounts";
import { today } from "@/server/core";
import type { StatementLine } from "@/lib/calc/accounts";

export const metadata = { title: "Profit & Loss" };

export default async function ProfitLossPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePage("accounts.view");
  const sp = await searchParams;
  const to = sp.to ?? today();
  const from = sp.from ?? fyStart(to, loadConfig().business.financialYearStartMonth);
  const db = await getDb();
  const pl = await profitLossReport(db, from, to);
  const sum = (l: StatementLine[]) => l.reduce((a, x) => a + x.amount, 0);
  const gp = pl.grossProfit;
  const tradingDr: StatementLine[] = [...pl.trading.debit, ...(gp > 0 ? [{ name: "Gross Profit c/o", amount: gp }] : [])];
  const tradingCr: StatementLine[] = [...pl.trading.credit, ...(gp < 0 ? [{ name: "Gross Loss c/o", amount: -gp }] : [])];
  const plDr: StatementLine[] = [...(gp < 0 ? [{ name: "Gross Loss b/f", amount: -gp }] : []), ...pl.pl.debit, ...(pl.netProfit > 0 ? [{ name: "Net Profit", amount: pl.netProfit }] : [])];
  const plCr: StatementLine[] = [...(gp > 0 ? [{ name: "Gross Profit b/f", amount: gp }] : []), ...pl.pl.credit, ...(pl.netProfit < 0 ? [{ name: "Net Loss", amount: -pl.netProfit }] : [])];

  return (
    <>
      <PageHeader title="Profit & Loss A/c" subtitle={`${dateStr(from)} to ${dateStr(to)}`} actions={<PrintButton />} />
      <AccountsTabs active="/admin/accounts/profit-loss" />
      <DateRange base="/admin/accounts/profit-loss" from={from} to={to} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi label="Sales" value={paise(pl.sales)} />
        <Kpi label="Gross profit" value={paise(gp)} tone={gp >= 0 ? "good" : "bad"} hint={pl.sales ? `${((gp / pl.sales) * 100).toFixed(1)}% of sales` : undefined} />
        <Kpi label="Net profit" value={paise(pl.netProfit)} tone={pl.netProfit >= 0 ? "good" : "bad"} />
      </div>
      <h2 className="mb-2 font-semibold text-slate-700">Trading account</h2>
      <TStatement leftTitle="Particulars (Dr)" rightTitle="Particulars (Cr)" left={tradingDr} right={tradingCr} leftTotal={sum(tradingDr)} rightTotal={sum(tradingCr)} />
      <h2 className="mt-6 mb-2 font-semibold text-slate-700">Profit & loss account</h2>
      <TStatement leftTitle="Particulars (Dr)" rightTitle="Particulars (Cr)" left={plDr} right={plCr} leftTotal={sum(plDr)} rightTotal={sum(plCr)} />
      <p className="mt-3 text-xs text-slate-500">
        Closing stock = raw materials + trading items at average cost (from Materials & stock and Items). Material used in production is the difference between purchases and the change in stock.
      </p>
    </>
  );
}
