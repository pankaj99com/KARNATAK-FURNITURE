import { desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { A, Card, Field, PageHeader, Pill, Select, Table, Td, dateStr, paise } from "@/components/ui";
import { updateEnquiry } from "@/server/actions/sales";

export default async function EnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("sales.manage");
  const id = Number((await params).id);
  const db = await getDb();
  const [e] = await db.select().from(s.enquiries).where(eq(s.enquiries.id, id));
  if (!e) notFound();
  const [c] = await db.select().from(s.customers).where(eq(s.customers.id, e.customerId));
  const quotes = await db.select().from(s.quotes).where(eq(s.quotes.enquiryId, id)).orderBy(desc(s.quotes.id));

  return (
    <>
      <PageHeader
        title={`Enquiry #${e.id}`}
        subtitle={`${c.name} · ${c.mobile}`}
        actions={
          <a className="btn" href={`/admin/quotes/new?enquiryId=${e.id}&customerId=${c.id}${e.productTypeId ? `&productTypeId=${e.productTypeId}` : ""}`}>
            Create quote
          </a>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Update">
          <ActionForm action={updateEnquiry} resetOnSuccess={false}>
            <input type="hidden" name="id" value={e.id} />
            <Field label="Status">
              <Select name="status" defaultValue={e.status} options={["new", "contacted", "quoted", "converted", "lost"].map((x) => ({ value: x, label: x }))} />
            </Field>
            <Field label="Lost reason (required if lost)">
              <input name="lostReason" defaultValue={e.lostReason ?? ""} className="input" />
            </Field>
            <Field label="Next action date">
              <input name="nextActionAt" type="date" defaultValue={e.nextActionAt ?? ""} className="input" />
            </Field>
            <Field label="Notes">
              <textarea name="notes" rows={4} defaultValue={e.notes} className="input" />
            </Field>
          </ActionForm>
        </Card>
        <Card title="Details">
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-slate-500">Status</dt>
            <dd>
              <Pill status={e.status} />
            </dd>
            <dt className="text-slate-500">Created</dt>
            <dd>{dateStr(e.createdAt)}</dd>
            <dt className="text-slate-500">Last action</dt>
            <dd>{dateStr(e.lastActionAt)}</dd>
            <dt className="text-slate-500">Address</dt>
            <dd>{c.address ?? "-"}</dd>
            <dt className="text-slate-500">Source</dt>
            <dd>{c.source}</dd>
          </dl>
          <h3 className="mb-2 mt-4 font-semibold">Quotes</h3>
          <Table head={["Quote", "Version", "Total", "Status"]} empty="No quotes yet.">
            {quotes.map((q) => (
              <tr key={q.id}>
                <Td>
                  <A href={`/admin/quotes/${q.id}`}>{q.code}</A>
                </Td>
                <Td>v{q.version}</Td>
                <Td>{paise(q.grandTotalPaise)}</Td>
                <Td>
                  <Pill status={q.status} />
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
