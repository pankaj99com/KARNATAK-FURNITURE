import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { loadConfig } from "@/lib/config";
import { ActionForm } from "@/components/ActionForm";
import { AccountsTabs, DateRange, LedgerFields, drcr, fyStart } from "@/components/accounts";
import { Card, PageHeader, Table, Td, dateStr, paise } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";
import { deleteLedger, saveLedger } from "@/server/actions/accounts";
import { allGroups, ledgerStatement } from "@/server/accounts";
import { VOUCHER_LABEL } from "@/server/ledger";
import { today } from "@/server/core";

export const metadata = { title: "Ledger" };

export default async function LedgerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await requirePage("accounts.view");
  const id = Number((await params).id);
  const sp = await searchParams;
  const t = today();
  const to = sp.to ?? t;
  const from = sp.from ?? fyStart(to, loadConfig().business.financialYearStartMonth);
  const db = await getDb();
  const st = await ledgerStatement(db, id, from, to);
  if (!st) notFound();
  const groups = await allGroups(db);
  const group = groups.find((g) => g.id === st.ledger.groupId);
  const l = st.ledger;

  return (
    <>
      <PageHeader
        title={l.name}
        subtitle={`${group?.name ?? ""}${l.gstin ? ` · GSTIN ${l.gstin}` : ""}${l.mobile ? ` · ${l.mobile}` : ""}`}
        actions={
          <>
            {l.customerId && can(user.role, "billing.sale") && (
              <Link href={`/admin/billing/new?kind=sale&party=${l.id}`} className="btn-secondary">
                New sale bill
              </Link>
            )}
            {l.supplierId && can(user.role, "billing.purchase") && (
              <Link href={`/admin/billing/new?kind=purchase&party=${l.id}`} className="btn-secondary">
                New purchase bill
              </Link>
            )}
            <PrintButton />
          </>
        }
      />
      <AccountsTabs active="/admin/accounts/ledgers" />
      <DateRange base={`/admin/accounts/ledgers/${id}`} from={from} to={to} />
      <Card title={`Ledger account: ${dateStr(from)} to ${dateStr(to)}`}>
        <Table head={["Date", "Particulars", "Type", "No.", "Bill ref", "Debit", "Credit", "Balance"]}>
          <tr className="bg-slate-50 font-medium">
            <Td>{dateStr(from)}</Td>
            <Td>Opening balance</Td>
            <Td>{""}</Td>
            <Td>{""}</Td>
            <Td>{""}</Td>
            <Td>{""}</Td>
            <Td>{""}</Td>
            <Td className="text-right tabular-nums">{drcr(st.opening)}</Td>
          </tr>
          {st.lines.map((x, i) => (
            <tr key={i}>
              <Td>{dateStr(x.voucher.date)}</Td>
              <Td>
                {x.particulars}
                {x.voucher.narration && <div className="max-w-md whitespace-normal text-xs text-slate-500">{x.voucher.narration}</div>}
              </Td>
              <Td>{VOUCHER_LABEL[x.voucher.type]}</Td>
              <Td>
                <Link href={`/admin/accounts/vouchers/${x.voucher.id}`} className="link">
                  {x.voucher.number}
                </Link>
              </Td>
              <Td>{x.billRef ?? ""}</Td>
              <Td className="text-right tabular-nums">{x.dr ? paise(x.dr, 2) : ""}</Td>
              <Td className="text-right tabular-nums">{x.cr ? paise(x.cr, 2) : ""}</Td>
              <Td className="text-right tabular-nums">{drcr(x.balance)}</Td>
            </tr>
          ))}
          <tr className="bg-slate-50 font-semibold">
            <Td>{dateStr(to)}</Td>
            <Td>Closing balance</Td>
            <Td>{""}</Td>
            <Td>{""}</Td>
            <Td>{""}</Td>
            <Td className="text-right tabular-nums">{paise(st.totalDr, 2)}</Td>
            <Td className="text-right tabular-nums">{paise(st.totalCr, 2)}</Td>
            <Td className="text-right tabular-nums">{drcr(st.closing)}</Td>
          </tr>
        </Table>
      </Card>
      {can(user.role, "accounts.manage") && (
        <div className="no-print mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
          <Card title="Edit ledger">
            <ActionForm action={saveLedger} resetOnSuccess={false}>
              <input type="hidden" name="id" value={l.id} />
              <LedgerFields l={l} groups={groups} />
              {l.system && <p className="text-xs text-slate-500">The app posts to this ledger automatically; it can be renamed but not deleted.</p>}
              {(l.customerId || l.supplierId) && <p className="text-xs text-slate-500">Changes are copied to the linked {l.customerId ? "customer" : "supplier"} record.</p>}
            </ActionForm>
          </Card>
          {!l.system && (
            <Card title="Delete ledger">
              <p className="mb-2 text-sm text-slate-600">Only ledgers with no entries and no linked customer/supplier can be deleted.</p>
              <ActionForm action={deleteLedger} submitLabel="Delete" submitClass="btn-danger" confirm={`Delete ledger ${l.name}?`}>
                <input type="hidden" name="id" value={l.id} />
              </ActionForm>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
