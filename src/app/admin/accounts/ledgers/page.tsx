import Link from "next/link";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ActionForm } from "@/components/ActionForm";
import { AccountsTabs, LedgerFields, drcr } from "@/components/accounts";
import { Card, PageHeader, Table, Td } from "@/components/ui";
import { saveLedger } from "@/server/actions/accounts";
import { allGroups, movements } from "@/server/accounts";
import { schema as s } from "@/db";

export const metadata = { title: "Ledgers" };

export default async function LedgersPage({ searchParams }: { searchParams: Promise<{ q?: string; group?: string; page?: string }> }) {
  const user = await requirePage("accounts.view");
  const sp = await searchParams;
  const db = await getDb();
  const groups = await allGroups(db);
  const groupId = sp.group ? Number(sp.group) : null;
  const ids = new Set<number>();
  if (groupId) {
    ids.add(groupId);
    let grew = true;
    while (grew) {
      grew = false;
      for (const g of groups)
        if (g.parentId != null && ids.has(g.parentId) && !ids.has(g.id)) {
          ids.add(g.id);
          grew = true;
        }
    }
  }
  const q = sp.q?.trim().toLowerCase();
  const all = await db.select().from(s.ledgers);
  const mv = await movements(db);
  const filtered = all
    .filter((l) => (!groupId || ids.has(l.groupId)) && (!q || `${l.name} ${l.mobile ?? ""} ${l.gstin ?? ""}`.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const page = Math.max(1, Number(sp.page ?? 1));
  const per = 100;
  const rows = filtered.slice((page - 1) * per, page * per);
  const gname = new Map(groups.map((g) => [g.id, g.name]));
  const qs = (p: number) => `?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.group ? { group: sp.group } : {}), page: String(p) })}`;

  return (
    <>
      <PageHeader title="Ledgers" subtitle={`${all.length} ledgers. Customers, suppliers and workers get their own ledger automatically.`} />
      <AccountsTabs active="/admin/accounts/ledgers" />
      <div className="grid gap-4 xl:grid-cols-[1fr_400px]">
        <Card>
          <form className="mb-3 flex flex-wrap items-end gap-2">
            <input name="q" defaultValue={sp.q} placeholder="Search name, mobile, GSTIN" className="input max-w-xs" />
            <select name="group" defaultValue={sp.group ?? ""} className="input max-w-xs" aria-label="Group">
              <option value="">All groups</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.parentId ? "— " : ""}
                  {g.name}
                </option>
              ))}
            </select>
            <button className="btn-secondary">Filter</button>
          </form>
          <Table head={["Ledger", "Group", "GSTIN", "Closing balance"]} empty="No ledgers match.">
            {rows.map((l) => (
              <tr key={l.id}>
                <Td>
                  <Link href={`/admin/accounts/ledgers/${l.id}`} className="link">
                    {l.name}
                  </Link>
                  {!l.active && <span className="ml-2 text-xs text-slate-500">(inactive)</span>}
                  {l.system && <span className="ml-2 text-xs text-slate-500">(auto)</span>}
                </Td>
                <Td>{gname.get(l.groupId)}</Td>
                <Td>{l.gstin ?? "-"}</Td>
                <Td className="text-right tabular-nums">{drcr(l.openingPaise + (mv.get(l.id) ?? 0))}</Td>
              </tr>
            ))}
          </Table>
          {filtered.length > per && (
            <div className="mt-3 flex items-center gap-3 text-sm">
              {page > 1 && (
                <Link href={qs(page - 1)} className="link">
                  ← Previous
                </Link>
              )}
              <span>
                Page {page} of {Math.ceil(filtered.length / per)} ({filtered.length} ledgers)
              </span>
              {page * per < filtered.length && (
                <Link href={qs(page + 1)} className="link">
                  Next →
                </Link>
              )}
            </div>
          )}
        </Card>
        {can(user.role, "accounts.manage") && (
          <Card title="Create ledger">
            <ActionForm action={saveLedger} submitLabel="Create ledger">
              <LedgerFields groups={groups} />
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
