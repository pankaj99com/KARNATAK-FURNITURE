import Link from "next/link";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { AccountsTabs } from "@/components/accounts";
import { Card, Kpi, PageHeader, Table, Td, dateStr, paise } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";
import { partyOutstanding, pendingBills } from "@/server/accounts";
import { today } from "@/server/core";

export const metadata = { title: "Outstandings" };

export default async function OutstandingPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  await requirePage("accounts.view");
  const kind = (await searchParams).kind === "payable" ? "payable" : "receivable";
  const db = await getDb();
  const t = today();
  const [parties, bills] = await Promise.all([partyOutstanding(db, kind, t), pendingBills(db, kind)]);
  const total = parties.reduce((a, p) => a + Math.max(p.balance, 0), 0);
  const advances = parties.reduce((a, p) => a + Math.max(-p.balance, 0), 0);
  const bucket = (d: number) => (d <= 30 ? "0–30" : d <= 60 ? "31–60" : d <= 90 ? "61–90" : "90+");
  const ageing = ["0–30", "31–60", "61–90", "90+"].map((b) => ({ b, v: bills.filter((x) => bucket(x.days) === b).reduce((a, x) => a + x.due, 0) }));

  return (
    <>
      <PageHeader title="Outstandings" subtitle={kind === "receivable" ? "Money customers owe you" : "Money you owe suppliers"} actions={<PrintButton />} />
      <AccountsTabs active="/admin/accounts/outstanding" />
      <div className="no-print mb-4 flex gap-2">
        <Link href="?kind=receivable" className={kind === "receivable" ? "btn" : "btn-secondary"}>
          Receivables
        </Link>
        <Link href="?kind=payable" className={kind === "payable" ? "btn" : "btn-secondary"}>
          Payables
        </Link>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label={kind === "receivable" ? "Total to receive" : "Total to pay"} value={paise(total)} />
        <Kpi label={kind === "receivable" ? "Advances from customers" : "Advances to suppliers"} value={paise(advances)} />
        {ageing.map((a) => (
          <Kpi key={a.b} label={`${a.b} days`} value={paise(a.v)} tone={a.b === "90+" && a.v > 0 ? "bad" : "default"} />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Party-wise (ledger balance)">
          <Table head={["Party", "Mobile", "Balance"]} empty="Nothing outstanding.">
            {parties.map((p) => (
              <tr key={p.ledger.id}>
                <Td>
                  <Link href={`/admin/accounts/ledgers/${p.ledger.id}`} className="link">
                    {p.ledger.name}
                  </Link>
                </Td>
                <Td>{p.ledger.mobile ?? "-"}</Td>
                <Td className={`text-right tabular-nums ${p.balance < 0 ? "text-emerald-700" : ""}`}>
                  {paise(Math.abs(p.balance), 2)} {p.balance < 0 ? "(advance)" : ""}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Bill-wise (oldest first)">
          <Table head={["Bill", "Party", "Date", "Total", "Due", "Days"]} empty="No pending bills.">
            {bills.map((b) => (
              <tr key={`${b.ref}-${b.href}`}>
                <Td>
                  <Link href={b.href} className="link">
                    {b.ref}
                  </Link>
                </Td>
                <Td>{b.party}</Td>
                <Td>{dateStr(b.date)}</Td>
                <Td className="text-right tabular-nums">{paise(b.total, 2)}</Td>
                <Td className="text-right font-semibold tabular-nums">{paise(b.due, 2)}</Td>
                <Td className={b.days > 90 ? "font-semibold text-red-700" : ""}>{b.days}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
