import { Fragment } from "react";
import Link from "next/link";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { AccountsTabs, DateRange } from "@/components/accounts";
import { Card, Notice, PageHeader, dateStr, paise } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";
import { trialBalanceReport } from "@/server/accounts";
import { today } from "@/server/core";

export const metadata = { title: "Trial Balance" };

export default async function TrialBalancePage({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  await requirePage("accounts.view");
  const to = (await searchParams).to ?? today();
  const db = await getDb();
  const tb = await trialBalanceReport(db, to);
  const split = (p: number) => ({ dr: p > 0 ? p : 0, cr: p < 0 ? -p : 0 });

  return (
    <>
      <PageHeader title="Trial Balance" subtitle={`As on ${dateStr(to)}`} actions={<PrintButton />} />
      <AccountsTabs active="/admin/accounts/trial-balance" />
      <DateRange base="/admin/accounts/trial-balance" to={to} single />
      {tb.openingDiff !== 0 && (
        <div className="mb-3">
          <Notice tone="warn">
            Opening balances differ by {paise(Math.abs(tb.openingDiff), 2)} {tb.openingDiff > 0 ? "Dr" : "Cr"}. Enter the missing opening balances (usually capital) to clear the difference.
          </Notice>
        </div>
      )}
      <Card>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-slate-50 text-left">
              <th className="p-2">Particulars</th>
              <th className="p-2 text-right">Debit</th>
              <th className="p-2 text-right">Credit</th>
            </tr>
          </thead>
          <tbody>
            {tb.rows.map((r) => {
              const x = split(r.amount);
              return (
                <Fragment key={r.groupId}>
                  <tr className="border-b font-semibold">
                    <td className="p-2">
                      <Link href={`/admin/accounts/ledgers?group=${r.groupId}`} className="hover:underline">
                        {r.name}
                      </Link>
                    </td>
                    <td className="p-2 text-right tabular-nums">{x.dr ? paise(x.dr, 2) : ""}</td>
                    <td className="p-2 text-right tabular-nums">{x.cr ? paise(x.cr, 2) : ""}</td>
                  </tr>
                  {r.children?.map((c, i) => {
                    const y = split(c.amount);
                    return (
                      <tr key={i} className="text-slate-600">
                        <td className="p-1.5 pl-8">
                          <Link href={c.ledgerId ? `/admin/accounts/ledgers/${c.ledgerId}` : `/admin/accounts/ledgers?group=${c.groupId}`} className="hover:underline">
                            {c.name}
                          </Link>
                        </td>
                        <td className="p-1.5 text-right tabular-nums">{y.dr ? paise(y.dr, 2) : ""}</td>
                        <td className="p-1.5 text-right tabular-nums">{y.cr ? paise(y.cr, 2) : ""}</td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-400 font-bold">
              <td className="p-2">Grand total</td>
              <td className="p-2 text-right tabular-nums">{paise(tb.dr, 2)}</td>
              <td className="p-2 text-right tabular-nums">{paise(tb.cr, 2)}</td>
            </tr>
          </tfoot>
        </table>
      </Card>
    </>
  );
}
