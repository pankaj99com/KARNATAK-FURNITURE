import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { A, Card, Field, PageHeader, Pill, Select, Table, Td, money, num, paise } from "@/components/ui";
import { payWorker, saveWorker } from "@/server/actions/production";
import { workerLedger } from "@/server/finance";
import { lookups } from "@/server/lookups";

export const metadata = { title: "Workers & pay" };

export default async function WorkersPage() {
  await requirePage("workers.manage");
  const db = await getDb();
  const L = await lookups();
  const ledger = await workerLedger(db);
  const skill = [
    { value: "skilled", label: "Skilled" },
    { value: "semiSkilled", label: "Semi-skilled" },
    { value: "unskilled", label: "Unskilled" },
  ];
  return (
    <>
      <PageHeader title="Workers & piece-rate pay" subtitle="Earned = sq ft completed × stage rate × product complexity, snapshotted when the stage starts" />
      <Card title="Stage rates (edit in Price master)">
        <div className="flex flex-wrap gap-2 text-sm">
          {L.stages.map((st) => (
            <span key={st.id} className="rounded bg-slate-100 px-3 py-1.5">
              {st.name}: <strong>{paise(st.ratePaise)}</strong>/sq ft
            </span>
          ))}
        </div>
      </Card>
      <div className="mt-4">
        <Table head={["Worker", "Stage", "Sq ft done", "Earned", "Paid", "Advances", "Balance", "Status", ""]} empty="Add your first worker below.">
          {ledger.map((r) => (
            <tr key={r.worker.id}>
              <Td>{r.worker.name}</Td>
              <Td>{L.stageName(r.worker.primaryStageId)}</Td>
              <Td>{num(r.sqFt)}</Td>
              <Td>{money(r.earned)}</Td>
              <Td>{money(r.paid)}</Td>
              <Td>{money(r.advances)}</Td>
              <Td className={r.balance < 0 ? "font-semibold text-amber-700" : "font-semibold"}>{money(r.balance)}</Td>
              <Td>
                <Pill status={r.worker.active ? "ok" : "cancelled"} label={r.worker.active ? "active" : "inactive"} />
              </Td>
              <Td>
                <A href={`/admin/workers/${r.worker.id}`}>Ledger</A>
              </Td>
            </tr>
          ))}
        </Table>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Pay a worker">
          <ActionForm action={payWorker} submitLabel="Record payment">
            <Field label="Worker">
              <Select name="workerId" options={L.workers.map((w) => ({ value: w.id, label: w.name }))} />
            </Field>
            <Field label="Type">
              <Select name="type" options={[{ value: "payment", label: "Payment against earnings" }, { value: "advance", label: "Advance" }]} />
            </Field>
            <Field label="Amount">
              <input name="amount" type="number" min="1" step="1" required className="input" />
            </Field>
            <Field label="Mode">
              <Select name="mode" options={L.paymentModes} />
            </Field>
            <Field label="Date">
              <input name="date" type="date" className="input" />
            </Field>
            <Field label="Note">
              <input name="note" className="input" />
            </Field>
          </ActionForm>
        </Card>
        <Card title="Add worker">
          <ActionForm action={saveWorker} submitLabel="Add worker">
            <Field label="Name">
              <input name="name" required className="input" />
            </Field>
            <Field label="Mobile">
              <input name="mobile" className="input" inputMode="tel" />
            </Field>
            <Field label="Main stage">
              <Select name="primaryStageId" options={L.stages.map((st) => ({ value: st.id, label: st.name }))} />
            </Field>
            <Field label="Skill level">
              <Select name="skillLevel" options={skill} />
            </Field>
            <Field label="Join date">
              <input name="joinDate" type="date" className="input" />
            </Field>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
