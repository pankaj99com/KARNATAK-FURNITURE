import { desc, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { A, Card, Field, PageHeader, Pill, Select, Table, Td, dateStr, maskMobile } from "@/components/ui";
import { createEnquiry } from "@/server/actions/sales";
import { lookups } from "@/server/lookups";

export const metadata = { title: "Enquiries" };

export default async function EnquiriesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requirePage("sales.manage");
  const { status } = await searchParams;
  const db = await getDb();
  const L = await lookups();
  const users = new Map((await db.select().from(s.users)).map((u) => [u.id, u.name]));
  const q = db.select({ e: s.enquiries, c: s.customers }).from(s.enquiries).leftJoin(s.customers, eq(s.enquiries.customerId, s.customers.id));
  const rows = await (status ? q.where(eq(s.enquiries.status, status as "new")) : q).orderBy(desc(s.enquiries.createdAt)).limit(200);
  const statuses = ["", "new", "contacted", "quoted", "converted", "lost"];

  return (
    <>
      <PageHeader title="Enquiries" subtitle="Every lead, its next action and owner" />
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {statuses.map((st) => (
              <a key={st} href={st ? `?status=${st}` : "?"} className={`rounded-full px-3 py-1.5 text-sm ${status === st || (!status && !st) ? "bg-brand text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>
                {st || "all"}
              </a>
            ))}
          </div>
          <Table head={["#", "Customer", "Mobile", "Interest", "Status", "Next action", "Owner", ""]} empty="No enquiries yet. Add the first one on the right.">
            {rows.map(({ e, c }) => (
              <tr key={e.id}>
                <Td>{e.id}</Td>
                <Td>{c?.name}</Td>
                <Td>{maskMobile(c?.mobile)}</Td>
                <Td>{L.productTypes.find((p) => p.id === e.productTypeId)?.name ?? "-"}</Td>
                <Td>
                  <Pill status={e.status} />
                </Td>
                <Td>{dateStr(e.nextActionAt)}</Td>
                <Td>{users.get(e.ownerId ?? 0) ?? "-"}</Td>
                <Td>
                  <A href={`/admin/enquiries/${e.id}`}>Open</A>
                </Td>
              </tr>
            ))}
          </Table>
        </div>
        <Card title="New enquiry">
          <ActionForm action={createEnquiry} submitLabel="Save enquiry">
            <Field label="Customer name">
              <input name="name" required className="input" />
            </Field>
            <Field label="Mobile">
              <input name="mobile" required inputMode="tel" className="input" />
            </Field>
            <Field label="Email (optional)">
              <input name="email" type="email" className="input" />
            </Field>
            <Field label="Address (optional)">
              <input name="address" className="input" />
            </Field>
            <Field label="State code" hint="GST state code; leave blank for your own state">
              <input name="stateCode" className="input" maxLength={4} />
            </Field>
            <Field label="Source">
              <Select name="source" options={["walk-in", "website", "social", "referral", "other"].map((x) => ({ value: x, label: x }))} />
            </Field>
            <Field label="Interested in">
              <Select name="productTypeId" options={[{ value: "", label: "—" }, ...L.productTypes.map((p) => ({ value: p.id, label: p.name }))]} />
            </Field>
            <Field label="Notes">
              <textarea name="notes" rows={3} className="input" />
            </Field>
            <Field label="Next action date">
              <input name="nextActionAt" type="date" className="input" />
            </Field>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
