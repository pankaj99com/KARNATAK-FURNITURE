import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { AccountsTabs } from "@/components/accounts";
import { Card, PageHeader } from "@/components/ui";
import { VoucherForm } from "@/components/VoucherForm";
import { saveVoucher } from "@/server/actions/accounts";
import { voucherLedgerOptions } from "@/server/accounts";
import { VOUCHER_LABEL } from "@/server/ledger";
import { today } from "@/server/core";

export const metadata = { title: "New voucher" };

const KINDS = ["receipt", "payment", "contra", "journal"] as const;

export default async function NewVoucherPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  await requirePage("accounts.manage");
  const t = (await searchParams).type;
  const type = KINDS.includes(t as never) ? (t as (typeof KINDS)[number]) : "receipt";
  const db = await getDb();
  const ledgers = await voucherLedgerOptions(db);
  return (
    <>
      <PageHeader title={`New ${VOUCHER_LABEL[type]} voucher`} />
      <AccountsTabs active="" />
      <Card>
        <VoucherForm type={type} ledgers={ledgers} action={saveVoucher} today={today()} />
      </Card>
    </>
  );
}
