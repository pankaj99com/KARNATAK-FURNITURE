import { desc, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { Card, Field, Kpi, PageHeader, Select, Table, Td, dateStr, money, num, paise } from "@/components/ui";
import { saveWorker } from "@/server/actions/production";
import { workerLedger } from "@/server/finance";
import { lookups } from "@/server/lookups";

export default async function WorkerLedgerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage();
  const id = Number((await params).id);
  // Admin sees any worker; a worker sees only their own ledger.
  if (!(user.role === "admin" || (user.role === "worker" && user.workerId === id))) redirect("/admin/production?denied=1");
  const db = await getDb();
  const [row] = await workerLedger(db, id);
  if (!row) notFound();
  const L = await lookups();
  const jobs = await db
    .select({ st: s.productionStages, o: s.orders })
    .from(s.productionStages)
    .leftJoin(s.orders, eq(s.productionStages.orderId, s.orders.id))
    .where(eq(s.productionStages.workerId, id))
    .orderBy(desc(s.productionStages.id))
    .limit(200);
  const pays = await db.select().from(s.workerPayments).where(eq(s.workerPayments.workerId, id)).orderBy(desc(s.workerPayments.date));
  const w = row.worker;

  return (
    <>
      <PageHeader title={w.name} subtitle={`Piece-rate ledger · main stage ${L.stageName(w.primaryStageId)}`} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Sq ft done" value={num(row.sqFt)} />
        <Kpi label="Earned" value={money(row.earned)} />
        <Kpi label="Paid + advances" value={money(row.paid + row.advances)} />
        <Kpi label="Balance due" value={money(row.balance)} tone={row.balance < 0 ? "bad" : "default"} hint={row.balance < 0 ? "Advance to recover" : undefined} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Work done">
          <Table head={["Order", "Stage", "Completed", "Sq ft", "Rate", "Earned"]} empty="No work recorded.">
            {jobs.map(({ st, o }) => (
              <tr key={st.id}>
                <Td>{o?.code}</Td>
                <Td>
                  {L.stageName(st.stageId)}
                  {st.reworkOf != null ? " (rework)" : ""}
                </Td>
                <Td>{st.completedAt ? dateStr(st.completedAt) : "in progress"}</Td>
                <Td>{st.sqFtCompleted ? num(st.sqFtCompleted) : "-"}</Td>
                <Td>{paise(st.ratePaiseSnapshot, 2)}</Td>
                <Td>{paise(st.earnedPaise)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Payments">
          <Table head={["Date", "Type", "Mode", "Amount", "Note"]} empty="No payments yet.">
            {pays.map((p) => (
              <tr key={p.id}>
                <Td>{dateStr(p.date)}</Td>
                <Td>{p.type}</Td>
                <Td>{p.mode}</Td>
                <Td>{paise(p.amountPaise)}</Td>
                <Td>{p.note ?? ""}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        {user.role === "admin" && (
          <Card title="Edit worker">
            <ActionForm action={saveWorker} resetOnSuccess={false}>
              <input type="hidden" name="id" value={w.id} />
              <Field label="Name">
                <input name="name" defaultValue={w.name} required className="input" />
              </Field>
              <Field label="Mobile">
                <input name="mobile" defaultValue={w.mobile ?? ""} className="input" />
              </Field>
              <Field label="Main stage">
                <Select name="primaryStageId" defaultValue={w.primaryStageId ?? ""} options={L.stages.map((st) => ({ value: st.id, label: st.name }))} />
              </Field>
              <Field label="Skill level">
                <Select
                  name="skillLevel"
                  defaultValue={w.skillLevel}
                  options={[
                    { value: "skilled", label: "Skilled" },
                    { value: "semiSkilled", label: "Semi-skilled" },
                    { value: "unskilled", label: "Unskilled" },
                  ]}
                />
              </Field>
              <Field label="Join date">
                <input name="joinDate" type="date" defaultValue={w.joinDate ?? ""} className="input" />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="active" defaultChecked={w.active} className="h-5 w-5" /> Active
              </label>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
