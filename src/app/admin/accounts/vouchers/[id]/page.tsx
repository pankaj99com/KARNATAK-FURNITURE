import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ActionForm } from "@/components/ActionForm";
import { AccountsTabs } from "@/components/accounts";
import { Card, PageHeader, Table, Td, dateStr, paise } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";
import { VoucherForm } from "@/components/VoucherForm";
import { deleteVoucherAction, saveVoucher } from "@/server/actions/accounts";
import { voucherLedgerOptions } from "@/server/accounts";
import { VOUCHER_LABEL } from "@/server/ledger";
import { today } from "@/server/core";

export const metadata = { title: "Voucher" };

const SOURCE_LINK: Record<string, (id: string) => string> = {
  bill: (id) => `/admin/billing/${id}`,
  invoice: (id) => `/admin/invoices/${id}`,
  expense: () => "/admin/expenses",
  salary_payment: () => "/admin/staff",
  material_purchase: () => "/admin/materials",
  supplier_payment: () => "/admin/materials",
  worker_payment: () => "/admin/workers",
  production_stage: () => "/admin/workers",
};

export default async function VoucherPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("accounts.view");
  const id = Number((await params).id);
  const db = await getDb();
  const [v] = await db.select().from(s.vouchers).where(eq(s.vouchers.id, id));
  if (!v) notFound();
  const entries = await db
    .select({ e: s.voucherEntries, name: s.ledgers.name })
    .from(s.voucherEntries)
    .innerJoin(s.ledgers, eq(s.ledgers.id, s.voucherEntries.ledgerId))
    .where(eq(s.voucherEntries.voucherId, id))
    .orderBy(asc(s.voucherEntries.id));
  const [by] = v.createdBy ? await db.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, v.createdBy)) : [];
  const editable = !v.sourceType && can(user.role, "accounts.manage") && ["receipt", "payment", "contra", "journal"].includes(v.type);
  const src = v.sourceType && v.sourceId ? SOURCE_LINK[v.sourceType] : undefined;
  const bill = v.sourceType === "bill_payment" && v.sourceId ? (await db.select({ billId: s.billPayments.billId }).from(s.billPayments).where(eq(s.billPayments.id, Number(v.sourceId))))[0] : undefined;

  return (
    <>
      <PageHeader
        title={`${VOUCHER_LABEL[v.type]} ${v.number}`}
        subtitle={`${dateStr(v.date)} · ${v.sourceType ? `created automatically from ${v.sourceType.replace(/_/g, " ")}` : `entered by ${by?.name ?? "user"}`}`}
        actions={
          <>
            {src && (
              <Link href={src(v.sourceId!)} className="btn-secondary">
                Open source record
              </Link>
            )}
            {bill && (
              <Link href={`/admin/billing/${bill.billId}`} className="btn-secondary">
                Open bill
              </Link>
            )}
            <PrintButton />
          </>
        }
      />
      <AccountsTabs active="/admin/accounts/daybook" />
      <Card>
        <Table head={["Particulars", "Bill ref", "Debit", "Credit"]}>
          {entries.map(({ e, name }) => (
            <tr key={e.id}>
              <Td>
                <Link href={`/admin/accounts/ledgers/${e.ledgerId}`} className="link">
                  {e.drPaise ? "By " : "To "}
                  {name}
                </Link>
              </Td>
              <Td>{e.billRef ?? ""}</Td>
              <Td className="text-right tabular-nums">{e.drPaise ? paise(e.drPaise, 2) : ""}</Td>
              <Td className="text-right tabular-nums">{e.crPaise ? paise(e.crPaise, 2) : ""}</Td>
            </tr>
          ))}
          <tr className="font-semibold">
            <Td>Total</Td>
            <Td>{""}</Td>
            <Td className="text-right tabular-nums">{paise(v.amountPaise, 2)}</Td>
            <Td className="text-right tabular-nums">{paise(v.amountPaise, 2)}</Td>
          </tr>
        </Table>
        {v.narration && <p className="mt-3 text-sm text-slate-700">Narration: {v.narration}</p>}
      </Card>
      {editable && (
        <div className="no-print mt-4 grid gap-4 lg:grid-cols-[1fr_300px]">
          <Card title="Alter voucher">
            <VoucherForm
              type={v.type as "receipt" | "payment" | "contra" | "journal"}
              ledgers={await voucherLedgerOptions(db)}
              action={saveVoucher}
              today={today()}
              initial={{ voucherId: v.id, date: v.date, narration: v.narration, lines: entries.map(({ e }) => ({ ledgerId: e.ledgerId, dr: e.drPaise, cr: e.crPaise, billRef: e.billRef })) }}
            />
          </Card>
          <Card title="Delete voucher">
            <ActionForm action={deleteVoucherAction} submitLabel="Delete" submitClass="btn-danger" confirm={`Delete ${v.number}?`}>
              <input type="hidden" name="id" value={v.id} />
            </ActionForm>
          </Card>
        </div>
      )}
    </>
  );
}
