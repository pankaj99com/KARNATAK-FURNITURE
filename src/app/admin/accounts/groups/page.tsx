import Link from "next/link";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { groupTotals } from "@/lib/calc/accounts";
import { ActionForm } from "@/components/ActionForm";
import { AccountsTabs, drcr } from "@/components/accounts";
import { Card, Field, PageHeader, Select } from "@/components/ui";
import { saveGroup } from "@/server/actions/accounts";
import { allGroups, closingBalances } from "@/server/accounts";
import { today } from "@/server/core";

export const metadata = { title: "Account groups" };

export default async function GroupsPage() {
  const user = await requirePage("accounts.view");
  const db = await getDb();
  const groups = await allGroups(db);
  const totals = groupTotals(groups, await closingBalances(db, today()));
  const tree = (parentId: number | null, depth: number): React.ReactNode =>
    groups
      .filter((g) => g.parentId === parentId)
      .map((g) => (
        <div key={g.id}>
          <div className="flex justify-between border-b border-slate-100 py-1.5" style={{ paddingLeft: depth * 20 }}>
            <Link href={`/admin/accounts/ledgers?group=${g.id}`} className={depth ? "hover:underline" : "font-semibold hover:underline"}>
              {g.name}
              <span className="ml-2 text-xs font-normal text-slate-400">{g.nature}</span>
            </Link>
            <span className="tabular-nums">{drcr(totals.get(g.id) ?? 0)}</span>
          </div>
          {tree(g.id, depth + 1)}
        </div>
      ));

  return (
    <>
      <PageHeader title="Account groups" subtitle="Tally's standard groups plus any groups imported from your Tally data" />
      <AccountsTabs active="/admin/accounts/groups" />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card>{tree(null, 0)}</Card>
        {can(user.role, "accounts.manage") && (
          <Card title="Add sub-group">
            <ActionForm action={saveGroup} submitLabel="Create group">
              <Field label="Name">
                <input name="name" required className="input" />
              </Field>
              <Field label="Under">
                <Select name="parentId" options={groups.map((g) => ({ value: g.id, label: g.name }))} />
              </Field>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
