import Link from "next/link";
import { getDb } from "@/db";
import { VOUCHER_TYPES } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { AccountsTabs, DateRange } from "@/components/accounts";
import { Card, PageHeader, Table, Td, dateStr, paise } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";
import { dayBook } from "@/server/accounts";
import { VOUCHER_LABEL } from "@/server/ledger";
import { today } from "@/server/core";

export const metadata = { title: "Day Book" };

export default async function DayBookPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; type?: string }> }) {
  await requirePage("accounts.view");
  const sp = await searchParams;
  const t = today();
  const from = sp.from ?? t;
  const to = sp.to ?? t;
  const type = VOUCHER_TYPES.includes(sp.type as never) ? sp.type : undefined;
  const db = await getDb();
  const rows = await dayBook(db, from, to, type);
  const total = rows.reduce((a, v) => a + v.amountPaise, 0);

  return (
    <>
      <PageHeader title="Day Book" subtitle="Every voucher in the period, newest first" actions={<PrintButton />} />
      <AccountsTabs active="/admin/accounts/daybook" />
      <DateRange
        base="/admin/accounts/daybook"
        from={from}
        to={to}
        extra={
          <label className="text-sm">
            <span className="mb-1 block font-medium">Type</span>
            <select name="type" defaultValue={type ?? ""} className="input">
              <option value="">All</option>
              {VOUCHER_TYPES.map((v) => (
                <option key={v} value={v}>
                  {VOUCHER_LABEL[v]}
                </option>
              ))}
            </select>
          </label>
        }
      />
      <Card title={`${rows.length} vouchers · ${paise(total, 2)}`}>
        <Table head={["Date", "Type", "No.", "Particulars", "Narration", "Debit", "Credit"]} empty="No vouchers in this period.">
          {rows.map((v) => (
            <tr key={v.id}>
              <Td>{dateStr(v.date)}</Td>
              <Td>{VOUCHER_LABEL[v.type]}</Td>
              <Td>
                <Link href={`/admin/accounts/vouchers/${v.id}`} className="link">
                  {v.number}
                </Link>
              </Td>
              <Td>
                {v.entries.map((e, i) => (
                  <div key={i} className={e.cr ? "pl-4 text-slate-600" : ""}>
                    {e.cr ? "To " : "By "}
                    {e.name}
                  </div>
                ))}
              </Td>
              <Td className="max-w-xs whitespace-normal text-xs text-slate-600">{v.narration}</Td>
              <Td className="text-right tabular-nums">
                {v.entries.map((e, i) => (
                  <div key={i}>{e.dr ? paise(e.dr, 2) : "\u00a0"}</div>
                ))}
              </Td>
              <Td className="text-right tabular-nums">
                {v.entries.map((e, i) => (
                  <div key={i}>{e.cr ? paise(e.cr, 2) : "\u00a0"}</div>
                ))}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
