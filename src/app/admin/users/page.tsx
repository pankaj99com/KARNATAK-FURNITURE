import { asc } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { getBrand, brandId } from "@/lib/config";
import { ActionForm } from "@/components/ActionForm";
import { Card, Field, PageHeader, Pill, Select, Table, Td } from "@/components/ui";
import { saveUser } from "@/server/actions/settings";
import { lookups } from "@/server/lookups";
import { ROLES as ALL_ROLES } from "@/lib/permissions";

export const metadata = { title: "Users & settings" };

const ROLES = ALL_ROLES.map((r) => ({ value: r, label: r }));

export default async function UsersPage() {
  const me = await requirePage("users.manage");
  const db = await getDb();
  const L = await lookups();
  const users = await db.select().from(s.users).orderBy(asc(s.users.name));
  const b = getBrand();
  const workerOpts = [{ value: "", label: "— (not a worker)" }, ...L.workers.map((w) => ({ value: w.id, label: w.name }))];
  const stageHint = `Supervisor stage ids, comma separated: ${[...L.stages.map((x) => x.id), "qc"].join(", ")}`;

  return (
    <>
      <PageHeader title="Users & settings" />
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <Card title="Users">
          <Table head={["Name", "Email", "Role", "Stages", "Status", "Edit"]}>
            {users.map((u) => (
              <tr key={u.id}>
                <Td>{u.name}</Td>
                <Td>{u.email}</Td>
                <Td>{u.role}</Td>
                <Td>{u.stageIds.join(", ") || "-"}</Td>
                <Td>
                  <Pill status={u.active ? "ok" : "cancelled"} label={u.active ? "active" : "disabled"} />
                </Td>
                <Td>
                  <details>
                    <summary className="link cursor-pointer">Edit</summary>
                    <div className="mt-2 w-72">
                      <ActionForm action={saveUser} resetOnSuccess={false}>
                        <input type="hidden" name="id" value={u.id} />
                        <input name="name" defaultValue={u.name} className="input" aria-label="Name" />
                        <input name="email" type="email" defaultValue={u.email} className="input" aria-label="Email" />
                        <Select name="role" defaultValue={u.role} options={ROLES} />
                        <input name="stageIds" defaultValue={u.stageIds.join(", ")} className="input" aria-label="Stages" placeholder="stages (supervisors)" />
                        <Select name="workerId" defaultValue={u.workerId ?? ""} options={workerOpts} />
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="active" defaultChecked={u.active} disabled={u.id === me.id} className="h-5 w-5" /> Active
                          {u.id === me.id && <input type="hidden" name="active" value="on" />}
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="resetPassword" className="h-5 w-5" /> Reset password
                        </label>
                      </ActionForm>
                    </div>
                  </details>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Add user">
          <ActionForm action={saveUser} submitLabel="Create user">
            <Field label="Name">
              <input name="name" required className="input" />
            </Field>
            <Field label="Email">
              <input name="email" type="email" required className="input" />
            </Field>
            <Field label="Role">
              <Select name="role" options={ROLES} />
            </Field>
            <Field label="Stages" hint={stageHint}>
              <input name="stageIds" className="input" />
            </Field>
            <Field label="Linked worker (worker logins)">
              <Select name="workerId" options={workerOpts} />
            </Field>
          </ActionForm>
        </Card>
      </div>
      <div className="mt-4">
        <Card title="Brand & features (from brand.config.json – read only)">
          <dl className="grid gap-y-1.5 text-sm sm:grid-cols-2">
            <dt className="text-slate-500">Brand folder (BRAND_ID)</dt>
            <dd>{brandId()}</dd>
            <dt className="text-slate-500">Business</dt>
            <dd>{b.name}</dd>
            <dt className="text-slate-500">Currency</dt>
            <dd>
              {b.currency} ({b.currencySymbol})
            </dd>
            {Object.entries(b.features).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-slate-500">{k}</dt>
                <dd>{String(v)}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </>
  );
}
