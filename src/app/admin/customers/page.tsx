import Link from "next/link";
import { asc, desc, ilike, or, sql } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ActionForm } from "@/components/ActionForm";
import { drcr } from "@/components/accounts";
import { PageHeader, Select, Table, Td, dateStr, maskMobile } from "@/components/ui";
import { updateCustomer } from "@/server/actions/sales";
import { movements } from "@/server/accounts";

export const metadata = { title: "Customers" };

const PER = 100;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; sort?: string }> }) {
  const user = await requirePage();
  if (!can(user.role, "sales.manage") && !can(user.role, "accounts.view")) await requirePage("sales.manage");
  const sp = await searchParams;
  const q = sp.q?.trim();
  const page = Math.max(1, Number(sp.page ?? 1));
  const db = await getDb();
  const where = q ? or(ilike(s.customers.name, `%${q}%`), ilike(s.customers.mobile, `%${q}%`), ilike(s.customers.gstin, `%${q}%`), ilike(s.customers.address, `%${q}%`)) : undefined;
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.customers).where(where);
  const rows = await db
    .select({ c: s.customers, ledgerId: s.ledgers.id, opening: s.ledgers.openingPaise })
    .from(s.customers)
    .leftJoin(s.ledgers, sql`${s.ledgers.customerId} = ${s.customers.id}`)
    .where(where)
    .orderBy(sp.sort === "name" ? asc(s.customers.name) : desc(s.customers.createdAt))
    .limit(PER)
    .offset((page - 1) * PER);
  const mv = await movements(db);
  const canEdit = can(user.role, "sales.manage");
  const canBill = can(user.role, "billing.sale");
  const qs = (p: number) => `?${new URLSearchParams({ ...(q ? { q } : {}), ...(sp.sort ? { sort: sp.sort } : {}), page: String(p) })}`;

  return (
    <>
      <PageHeader title="Customers" subtitle={`${n} customers · from enquiries, the online store, billing and Tally import. Each has a ledger that updates automatically.`} />
      <form className="mb-3 flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search name, mobile, GSTIN, address" className="input max-w-sm" />
        <select name="sort" defaultValue={sp.sort ?? ""} className="input max-w-[180px]" aria-label="Sort">
          <option value="">Newest first</option>
          <option value="name">Name A–Z</option>
        </select>
        <button className="btn-secondary">Search</button>
      </form>
      <Table head={["Name", "Mobile", "State", "GSTIN", "Balance", "Since", "Actions"]} empty="No customers found.">
        {rows.map(({ c, ledgerId, opening }) => (
          <tr key={c.id}>
            <Td>{c.name}</Td>
            <Td>{maskMobile(c.mobile)}</Td>
            <Td>{c.stateCode ?? "-"}</Td>
            <Td>{c.gstin ?? "-"}</Td>
            <Td className="text-right tabular-nums">{ledgerId ? drcr((opening ?? 0) + (mv.get(ledgerId) ?? 0)) : "-"}</Td>
            <Td>{dateStr(c.createdAt)}</Td>
            <Td>
              <div className="flex flex-wrap items-start gap-3">
                {ledgerId && can(user.role, "accounts.view") && (
                  <Link href={`/admin/accounts/ledgers/${ledgerId}`} className="link">
                    Ledger
                  </Link>
                )}
                {ledgerId && canBill && (
                  <Link href={`/admin/billing/new?kind=sale&party=${ledgerId}`} className="link">
                    Bill
                  </Link>
                )}
                {canEdit && (
                  <details>
                    <summary className="link cursor-pointer">Edit</summary>
                    <div className="mt-2 w-72">
                      <ActionForm action={updateCustomer} resetOnSuccess={false}>
                        <input type="hidden" name="id" value={c.id} />
                        <input name="name" defaultValue={c.name} className="input" aria-label="Name" />
                        <input name="mobile" defaultValue={c.mobile} className="input" aria-label="Mobile" placeholder="Mobile" />
                        <input name="email" defaultValue={c.email ?? ""} className="input" aria-label="Email" placeholder="Email" />
                        <input name="address" defaultValue={c.address ?? ""} className="input" aria-label="Address" placeholder="Address" />
                        <input name="stateCode" defaultValue={c.stateCode ?? ""} className="input" aria-label="State code" placeholder="State code" />
                        <input name="gstin" defaultValue={c.gstin ?? ""} className="input" aria-label="GSTIN" placeholder="GSTIN" />
                        <Select name="source" defaultValue={c.source} options={["walk-in", "website", "social", "referral", "other"].map((x) => ({ value: x, label: x }))} />
                      </ActionForm>
                    </div>
                  </details>
                )}
              </div>
            </Td>
          </tr>
        ))}
      </Table>
      {n > PER && (
        <div className="mt-3 flex items-center gap-3 text-sm">
          {page > 1 && (
            <Link href={qs(page - 1)} className="link">
              ← Previous
            </Link>
          )}
          <span>
            Page {page} of {Math.ceil(n / PER)}
          </span>
          {page * PER < n && (
            <Link href={qs(page + 1)} className="link">
              Next →
            </Link>
          )}
        </div>
      )}
    </>
  );
}
