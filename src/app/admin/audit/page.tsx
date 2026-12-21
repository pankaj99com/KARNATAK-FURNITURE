import { and, desc, eq, type SQL } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { PageHeader, Select, Table, Td } from "@/components/ui";

export const metadata = { title: "Audit log" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ user?: string; entity?: string }> }) {
  await requirePage("users.manage");
  const sp = await searchParams;
  const db = await getDb();
  const users = await db.select().from(s.users);
  const names = new Map(users.map((u) => [u.id, u.name]));
  const where: SQL[] = [];
  if (sp.user) where.push(eq(s.auditLog.userId, Number(sp.user)));
  if (sp.entity) where.push(eq(s.auditLog.entity, sp.entity));
  const rows = await db
    .select()
    .from(s.auditLog)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(s.auditLog.id))
    .limit(300);
  const entities = ["", "order", "quote", "enquiry", "customer", "customer_payment", "expense", "staff", "worker", "worker_payment", "material", "material_purchase", "stock_movement", "settings", "user", "backup"];

  return (
    <>
      <PageHeader title="Audit log" subtitle="Every create, update, delete, approval and stage move" />
      <form className="mb-3 flex flex-wrap items-end gap-2">
        <Select name="user" defaultValue={sp.user ?? ""} options={[{ value: "", label: "All users" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
        <Select name="entity" defaultValue={sp.entity ?? ""} options={entities.map((e) => ({ value: e, label: e || "All entities" }))} />
        <button className="btn-secondary">Filter</button>
      </form>
      <Table head={["When", "User", "Action", "Entity", "Id", "Change"]} empty="No activity.">
        {rows.map((r) => (
          <tr key={r.id}>
            <Td>{r.at.toISOString().replace("T", " ").slice(0, 16)}</Td>
            <Td>{names.get(r.userId ?? 0) ?? "system"}</Td>
            <Td>{r.action}</Td>
            <Td>{r.entity}</Td>
            <Td>{r.entityId ?? ""}</Td>
            <Td className="max-w-lg whitespace-normal break-all text-xs text-slate-600">{r.after ? JSON.stringify(r.after).slice(0, 240) : ""}</Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
