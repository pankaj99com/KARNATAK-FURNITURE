import Link from "next/link";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { loadConfig } from "@/lib/config";
import { ActionForm } from "@/components/ActionForm";
import { AccountsTabs, fyStart } from "@/components/accounts";
import { Card, Kpi, PageHeader, Table, Td, dateStr, paise } from "@/components/ui";
import { rebuildBooksAction } from "@/server/actions/accounts";
import { cashBankBalances, dayBook, gstReport, partyOutstanding, profitLossReport } from "@/server/accounts";
import { VOUCHER_LABEL } from "@/server/ledger";
import { today } from "@/server/core";

export const metadata = { title: "Accounts" };

export default async function AccountsPage() {
  const user = await requirePage("accounts.view");
  const db = await getDb();
  const t = today();
  const from = fyStart(t, loadConfig().business.financialYearStartMonth);
  const [cb, recv, pay, pl, gst, recent] = await Promise.all([
    cashBankBalances(db, t),
    partyOutstanding(db, "receivable", t),
    partyOutstanding(db, "payable", t),
    profitLossReport(db, from, t),
    gstReport(db, `${t.slice(0, 7)}-01`, t),
    dayBook(db, `${t.slice(0, 4)}-01-01`, t),
  ]);
  const cash = cb.cash.reduce((a, x) => a + x.balance, 0);
  const bank = cb.bank.reduce((a, x) => a + x.balance, 0);
  const receivable = recv.reduce((a, r) => a + Math.max(r.balance, 0), 0);
  const payable = pay.reduce((a, r) => a + Math.max(r.balance, 0), 0);

  return (
    <>
      <PageHeader
        title="Accounts"
        subtitle="Tally-style books, kept up to date automatically from billing, orders, purchases, payments, expenses, salaries and production"
        actions={
          can(user.role, "accounts.manage") && (
            <>
              <Link href="/admin/accounts/vouchers/new?type=receipt" className="btn">
                Receipt
              </Link>
              <Link href="/admin/accounts/vouchers/new?type=payment" className="btn-secondary">
                Payment
              </Link>
              <Link href="/admin/accounts/vouchers/new?type=contra" className="btn-secondary">
                Contra
              </Link>
              <Link href="/admin/accounts/vouchers/new?type=journal" className="btn-secondary">
                Journal
              </Link>
            </>
          )
        }
      />
      <AccountsTabs active="/admin/accounts" />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Cash in hand" value={paise(cash)} tone={cash < 0 ? "bad" : "default"} hint={cb.cash.map((x) => x.ledger.name).join(", ")} />
        <Kpi label="Bank balance" value={paise(bank)} tone={bank < 0 ? "bad" : "default"} hint={`${cb.bank.length} account(s)`} />
        <Kpi label="To receive" value={paise(receivable)} hint={`${recv.filter((r) => r.balance > 0).length} customers`} />
        <Kpi label="To pay" value={paise(payable)} hint={`${pay.filter((r) => r.balance > 0).length} suppliers`} />
        <Kpi label={`Net profit (FY from ${dateStr(from)})`} value={paise(pl.netProfit)} tone={pl.netProfit >= 0 ? "good" : "bad"} hint={`Gross profit ${paise(pl.grossProfit)}`} />
        <Kpi label="GST payable this month" value={paise(gst.netPayable)} hint={`Output ${paise(gst.outward.tax)} − ITC ${paise(gst.inputTax)}`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card title="Latest entries" actions={<Link href="/admin/accounts/daybook" className="link text-sm">Day Book →</Link>}>
          <Table head={["Date", "Type", "No.", "Party / ledger", "Amount", "From"]} empty="No entries yet. Create a bill or record a payment.">
            {recent.slice(0, 15).map((v) => (
              <tr key={v.id}>
                <Td>{dateStr(v.date)}</Td>
                <Td>{VOUCHER_LABEL[v.type]}</Td>
                <Td>
                  <Link href={`/admin/accounts/vouchers/${v.id}`} className="link">
                    {v.number}
                  </Link>
                </Td>
                <Td>{v.party}</Td>
                <Td className="text-right tabular-nums">{paise(v.amountPaise, 2)}</Td>
                <Td className="text-xs text-slate-500">{v.sourceType ? v.sourceType.replace(/_/g, " ") : "manual"}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <div className="space-y-4">
          <Card title="Cash & bank">
            <ul className="space-y-1 text-sm">
              {[...cb.cash, ...cb.bank].map((x) => (
                <li key={x.ledger.id} className="flex justify-between">
                  <Link href={`/admin/accounts/ledgers/${x.ledger.id}`} className="link">
                    {x.ledger.name}
                  </Link>
                  <span className="tabular-nums">{paise(x.balance, 2)}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="How it updates">
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
              <li>Sale/purchase bills → Sales/Purchase vouchers, stock and GST</li>
              <li>Payments on bills and orders → Receipt/Payment vouchers</li>
              <li>Order dispatch → Sales invoice voucher</li>
              <li>Material purchases → Purchase voucher; supplier payments → Payment</li>
              <li>Expenses and salaries → Payment vouchers</li>
              <li>Production stage done → piece-rate wages journal; worker pay → Payment</li>
            </ul>
            {can(user.role, "accounts.manage") && (
              <div className="mt-3">
                <ActionForm action={rebuildBooksAction} submitLabel="Re-check & re-post all entries" submitClass="btn-secondary">
                  <p className="text-xs text-slate-500">Safe to run any time. Manual vouchers are not touched.</p>
                </ActionForm>
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
