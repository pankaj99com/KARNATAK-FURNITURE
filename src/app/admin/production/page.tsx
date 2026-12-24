import { and, inArray, isNull } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { canMoveStage } from "@/lib/permissions";
import { ActionForm } from "@/components/ActionForm";
import { A, PageHeader, Select, dateStr, num } from "@/components/ui";
import { assignWorker, completeStage, qcDecision, startProduction } from "@/server/actions/production";
import { lookups } from "@/server/lookups";
import { getT } from "@/lib/lang";

export const metadata = { title: "Production board" };

export default async function ProductionPage() {
  const user = await requirePage("production.view");
  const t = await getT();
  const db = await getDb();
  const L = await lookups();
  const orders = await db
    .select()
    .from(s.orders)
    .where(inArray(s.orders.status, ["open", "in_production", "ready"]));
  const openRecs = orders.length
    ? await db
        .select()
        .from(s.productionStages)
        .where(
          and(
            isNull(s.productionStages.completedAt),
            inArray(
              s.productionStages.orderId,
              orders.map((o) => o.id),
            ),
          ),
        )
    : [];
  const recByOrder = new Map(openRecs.map((r) => [r.orderId, r]));
  const today = new Date().toISOString().slice(0, 10);
  const workerOpts = L.workers.map((w) => ({ value: w.id, label: w.name }));
  const isWorker = user.role === "worker";

  const columns = [
    { id: "__open", name: "Not started" },
    ...L.stages.map((st) => ({ id: st.id, name: st.name })),
    { id: "qc", name: "QC" },
    { id: "dispatch", name: "Ready / dispatch" },
  ];
  const colOf = (o: (typeof orders)[number]) => (o.status === "open" ? "__open" : (o.currentStage ?? "__open"));
  const visible = isWorker ? orders.filter((o) => recByOrder.get(o.id)?.workerId === user.workerId && user.workerId != null) : orders;

  return (
    <>
      <PageHeader title="Production board" subtitle={isWorker ? "Your assigned jobs" : "Move jobs through each stage; workers are paid per sq ft when a stage is completed"} />
      <div className="flex gap-3 overflow-x-auto pb-4">
        {columns.map((col) => {
          const cards = visible.filter((o) => colOf(o) === col.id);
          if (isWorker && !cards.length) return null;
          return (
            <section key={col.id} className="w-72 shrink-0 rounded-xl border-t-4 border-t-accent bg-slate-100/90 p-2 shadow-sm" aria-label={col.name}>
              <h2 className="mb-2 flex justify-between px-1 text-sm font-semibold text-slate-700">
                {t(col.name)} <span className="rounded-full bg-white px-2 text-xs">{cards.length}</span>
              </h2>
              <div className="space-y-2">
                {cards.map((o) => {
                  const rec = recByOrder.get(o.id);
                  const late = o.dueDate && o.dueDate < today && o.status !== "ready";
                  const mayMove = rec && canMoveStage(user, rec);
                  const mayAssign = rec && (user.role === "admin" || (user.role === "supervisor" && user.stageIds.includes(rec.stageId)));
                  const mayQc = col.id === "qc" && (user.role === "admin" || (user.role === "supervisor" && user.stageIds.includes("qc")));
                  const firstStage = ((o.costSnapshot as { stages?: string[] } | null)?.stages ?? [])[0];
                  const mayStart = o.status === "open" && (user.role === "admin" || (user.role === "supervisor" && user.stageIds.includes(firstStage)));
                  return (
                    <article key={o.id} className={`rounded-md border bg-white p-3 text-sm shadow-sm ${late ? "border-red-400" : "border-slate-200"}`}>
                      <div className="flex justify-between">
                        {isWorker ? <strong>{o.code}</strong> : <A href={`/admin/orders/${o.id}`}>{o.code}</A>}
                        <span className="text-xs text-slate-500">{o.kind}</span>
                      </div>
                      <div className="text-slate-700">
                        {L.productTypes.find((p) => p.id === o.productTypeId)?.name} · {L.materials.find((m) => m.id === o.materialId)?.name}
                      </div>
                      <div className="text-slate-600">
                        {num(o.rawSqFt)} sq ft · due {dateStr(o.dueDate)}
                        {late && <span className="ml-1 font-semibold text-red-700">LATE</span>}
                      </div>
                      {rec && (
                        <div className="text-slate-600">
                          Worker: <strong>{rec.workerId ? L.workers.find((w) => w.id === rec.workerId)?.name : "unassigned"}</strong>
                          {rec.reworkOf != null && <span className="ml-1 text-amber-700">(rework)</span>}
                        </div>
                      )}
                      <div className="mt-2 space-y-2">
                        {mayStart && (
                          <ActionForm action={startProduction} submitLabel="Start (issue material)" submitClass="btn w-full">
                            <input type="hidden" name="orderId" value={o.id} />
                            <Select name="workerId" label={`Worker for ${o.code}`} options={[{ value: "", label: "Assign worker later" }, ...workerOpts]} />
                          </ActionForm>
                        )}
                        {mayAssign && !rec.workerId && (
                          <ActionForm action={assignWorker} submitLabel="Assign" submitClass="btn-secondary" inline>
                            <input type="hidden" name="stageRecordId" value={rec.id} />
                            <Select name="workerId" label={`Assign worker to ${o.code}`} options={workerOpts} />
                          </ActionForm>
                        )}
                        {mayMove && rec.workerId && (
                          <ActionForm action={completeStage} submitLabel="Complete stage →" submitClass="btn w-full">
                            <input type="hidden" name="stageRecordId" value={rec.id} />
                            <label className="block text-xs text-slate-600">
                              Sq ft done
                              <input name="sqFt" type="number" step="0.1" defaultValue={o.rawSqFt} className="input" />
                            </label>
                          </ActionForm>
                        )}
                        {mayQc && (
                          <>
                            <ActionForm action={qcDecision} submitLabel="QC pass ✓" submitClass="btn w-full">
                              <input type="hidden" name="orderId" value={o.id} />
                              <input type="hidden" name="decision" value="pass" />
                            </ActionForm>
                            <ActionForm action={qcDecision} submitLabel="QC fail → rework" submitClass="btn-secondary w-full">
                              <input type="hidden" name="orderId" value={o.id} />
                              <input type="hidden" name="decision" value="fail" />
                              <Select
                                name="reworkStageId"
                                label={`Stage to redo for ${o.code}`}
                                options={((o.costSnapshot as { stages?: string[] } | null)?.stages ?? []).map((x) => ({ value: x, label: `Redo ${L.stageName(x)}` }))}
                              />
                            </ActionForm>
                          </>
                        )}
                        {col.id === "dispatch" && !isWorker && (
                          <A href={o.kind === "stock" ? "/admin/ready-stock" : `/admin/orders/${o.id}`}>{o.kind === "stock" ? "In ready stock →" : "Dispatch & invoice →"}</A>
                        )}
                      </div>
                    </article>
                  );
                })}
                {!cards.length && <p className="px-1 py-4 text-center text-xs text-slate-600">{t("Empty")}</p>}
              </div>
            </section>
          );
        })}
        {isWorker && !visible.length && <p className="text-sm text-slate-500">No jobs are assigned to you right now.</p>}
      </div>
    </>
  );
}
