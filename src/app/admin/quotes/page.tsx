import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { A, PageHeader, Pill, Table, Td, dateStr, num, paise } from "@/components/ui";

export const metadata = { title: "Quotes" };

export default async function QuotesPage() {
  await requirePage("sales.manage");
  const db = await getDb();
  const rows = await db
    .select({ q: s.quotes, c: s.customers, p: s.productTypes })
    .from(s.quotes)
    .leftJoin(s.customers, eq(s.quotes.customerId, s.customers.id))
    .leftJoin(s.productTypes, eq(s.quotes.productTypeId, s.productTypes.id))
    .orderBy(desc(s.quotes.id))
    .limit(200);
  return (
    <>
      <PageHeader
        title="Quotes"
        actions={
          <Link href="/admin/quotes/new" className="btn">
            New quote
          </Link>
        }
      />
      <Table head={["Quote", "Customer", "Product", "Sq ft", "Total", "Status", "Approval", "Valid until"]} empty="No quotes yet.">
        {rows.map(({ q, c, p }) => (
          <tr key={q.id}>
            <Td>
              <A href={`/admin/quotes/${q.id}`}>
                {q.code} v{q.version}
              </A>
            </Td>
            <Td>{c?.name}</Td>
            <Td>{p?.name}</Td>
            <Td>{num(q.chargedSqFt)}</Td>
            <Td>{paise(q.grandTotalPaise)}</Td>
            <Td>
              <Pill status={q.status} />
            </Td>
            <Td>{q.approvalStatus === "none" ? "-" : <Pill status={q.approvalStatus === "pending" ? "pending" : "ok"} label={q.approvalStatus} />}</Td>
            <Td>{dateStr(q.validUntil)}</Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
