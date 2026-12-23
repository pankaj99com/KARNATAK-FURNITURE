import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { AccountsTabs, DateRange, TStatement } from "@/components/accounts";
import { Notice, PageHeader, dateStr, paise } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";
import { balanceSheetReport } from "@/server/accounts";
import { today } from "@/server/core";

export const metadata = { title: "Balance Sheet" };

export default async function BalanceSheetPage({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  await requirePage("accounts.view");
  const to = (await searchParams).to ?? today();
  const db = await getDb();
  const bs = await balanceSheetReport(db, to);
  const diff = bs.totalAssets - bs.totalLiabilities;

  return (
    <>
      <PageHeader title="Balance Sheet" subtitle={`As on ${dateStr(to)}`} actions={<PrintButton />} />
      <AccountsTabs active="/admin/accounts/balance-sheet" />
      <DateRange base="/admin/accounts/balance-sheet" to={to} single />
      {diff !== 0 && (
        <div className="mb-3">
          <Notice tone="error">The balance sheet is out by {paise(Math.abs(diff), 2)}. Run “Re-check & re-post” on the Accounts overview.</Notice>
        </div>
      )}
      <TStatement leftTitle="Liabilities" rightTitle="Assets" left={bs.liabilities} right={bs.assets} leftTotal={bs.totalLiabilities} rightTotal={bs.totalAssets} />
      <p className="mt-3 text-xs text-slate-500">“Profit & Loss A/c (current)” is the profit since the books started. “Difference in opening balances” appears until all opening balances (capital, bank, parties, stock) are entered.</p>
    </>
  );
}
