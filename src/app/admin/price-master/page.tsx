import { desc } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ActionForm } from "@/components/ActionForm";
import { Card, Field, Notice, PageHeader, Select, Table, Td, dateStr, money, num, paise } from "@/components/ui";
import { recomputeOverhead, saveBomLine, saveLabourRate, saveMaterial, savePricing, saveProductType } from "@/server/actions/settings";
import { costInputs, getOverheadRate, getPricingSettings, thisMonth } from "@/server/core";
import { storeRatePerSqFt } from "@/lib/calc/pricing";
import { lookups } from "@/server/lookups";

export const metadata = { title: "Price master" };

export default async function PriceMasterPage() {
  const user = await requirePage("price.view");
  const edit = can(user.role, "price.edit");
  const showCost = can(user.role, "costs.view");
  const db = await getDb();
  const L = await lookups();
  const { pricing, tax, settings } = await getPricingSettings(db);
  const oh = await getOverheadRate(db, thisMonth());
  const bom = await db.select().from(s.bomLines);
  const history = await db.select().from(s.priceRules).orderBy(desc(s.priceRules.id)).limit(30);

  // Store rate matrix: product type × board material.
  const matrix = await Promise.all(
    L.productTypes.map(async (p) => ({
      p,
      rates: await Promise.all(
        L.boards.map(async (m) => {
          const ci = await costInputs(db, p.id, m.id);
          const cost = ci.materialPerSqFt + ci.labourPerSqFt + oh.rate;
          return { m, cost, rate: storeRatePerSqFt(cost, settings), labour: ci.labourPerSqFt };
        }),
      ),
    })),
  );

  return (
    <>
      <PageHeader title="Price master" subtitle="All rates, markup and overhead that drive quotes and store prices" />
      {oh.source === "default" && (
        <div className="mb-4">
          <Notice tone="warn">
            Overhead is using the default {money(oh.rate)}/sq ft because last month has no delivered sq ft yet. Once salaries, expenses and completed jobs are recorded, the real rate is used
            automatically.
          </Notice>
        </div>
      )}

      <Card title={`Store rate per sq ft (this month, overhead ${money(oh.rate, 2)} – ${oh.source})`}>
        <Table head={["Product", "Complexity", "Min sq ft", ...L.boards.map((b) => b.name)]}>
          {matrix.map(({ p, rates }) => (
            <tr key={p.id}>
              <Td>{p.name}</Td>
              <Td>{p.complexity}</Td>
              <Td>{p.minSqFt}</Td>
              {rates.map((r) => (
                <Td key={r.m.id}>
                  <strong>{money(r.rate)}</strong>
                  {showCost && <div className="text-xs text-slate-500">cost {money(r.cost, 0)}</div>}
                </Td>
              ))}
            </tr>
          ))}
        </Table>
      </Card>

      {edit && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card title="Pricing & tax">
            <ActionForm action={savePricing} resetOnSuccess={false}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Method">
                  <Select
                    name="method"
                    defaultValue={pricing.method}
                    options={[
                      { value: "markupOnCost", label: "Markup on cost" },
                      { value: "marginOnPrice", label: "Margin on price" },
                    ]}
                  />
                </Field>
                <Field label="Markup %">
                  <input name="markupPercent" type="number" step="0.1" defaultValue={pricing.markupPercent} className="input" />
                </Field>
                <Field label="Target margin %">
                  <input name="targetMarginPercent" type="number" step="0.1" defaultValue={pricing.targetMarginPercent} className="input" />
                </Field>
                <Field label="Minimum margin % (guard)">
                  <input name="minMarginPercent" type="number" step="0.1" defaultValue={pricing.minMarginPercent} className="input" />
                </Field>
                <Field label="Round rate to">
                  <input name="roundTo" type="number" step="1" min="1" defaultValue={pricing.roundTo} className="input" />
                </Field>
                <Field label="Sales max discount %">
                  <input name="salesMaxDiscount" type="number" step="0.5" defaultValue={pricing.maxDiscountPercent.sales ?? 0} className="input" />
                </Field>
                <Field label="Overhead mode">
                  <Select
                    name="overheadMode"
                    defaultValue={pricing.overheadMode}
                    options={[
                      { value: "previousMonthAllocation", label: "Actual (last months)" },
                      { value: "fixed", label: "Fixed default" },
                    ]}
                  />
                </Field>
                <Field label="Default overhead / sq ft">
                  <input name="defaultOverheadPerSqFt" type="number" step="0.01" defaultValue={pricing.defaultOverheadPerSqFt} className="input" />
                </Field>
                <Field label="Overhead look-back (months)">
                  <input name="overheadLookbackMonths" type="number" min="1" max="12" defaultValue={pricing.overheadLookbackMonths} className="input" />
                </Field>
                <Field label="Advance %">
                  <input name="advancePercent" type="number" step="1" defaultValue={pricing.advancePercent} className="input" />
                </Field>
                <Field label="Quote valid (days)">
                  <input name="quoteValidDays" type="number" min="1" defaultValue={pricing.quoteValidDays} className="input" />
                </Field>
                <Field label="GST rate %" hint="Confirm with your accountant">
                  <input name="gstRatePercent" type="number" step="0.01" defaultValue={tax.gstRatePercent} className="input" />
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="gstEnabled" defaultChecked={tax.gstEnabled} className="h-5 w-5" /> Charge GST
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="priceIncludesGst" defaultChecked={tax.priceIncludesGst} className="h-5 w-5" /> Prices include GST
              </label>
            </ActionForm>
          </Card>
          <Card title="Overhead allocation">
            <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
              <dt className="text-slate-500">Month</dt>
              <dd>{oh.month}</dd>
              <dt className="text-slate-500">Source</dt>
              <dd>{oh.source}</dd>
              <dt className="text-slate-500">Overheads used</dt>
              <dd>{money(oh.overheads)}</dd>
              <dt className="text-slate-500">Sq ft delivered</dt>
              <dd>{num(oh.sqFt)}</dd>
              <dt className="font-semibold">Overhead / sq ft</dt>
              <dd className="font-semibold">{money(oh.rate, 2)}</dd>
            </dl>
            <p className="my-3 text-xs text-slate-500">Overheads = salaries (pro-rated) + expenses + depreciation + gateway fees of the previous month(s), divided by sq ft that became ready.</p>
            <ActionForm action={recomputeOverhead} submitLabel="Recalculate now" submitClass="btn-secondary">
              <span />
            </ActionForm>
          </Card>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {showCost && (
        <Card title="Labour rates per sq ft">
          <Table head={["Stage", "Rate", ...(edit ? ["Edit"] : [])]}>
            {L.stages.map((st) => (
              <tr key={st.id}>
                <Td>{st.name}</Td>
                <Td>{paise(st.ratePaise)}</Td>
                {edit && (
                  <Td>
                    <ActionForm action={saveLabourRate} submitLabel="Save" submitClass="btn-secondary" inline resetOnSuccess={false}>
                      <input type="hidden" name="id" value={st.id} />
                      <input type="hidden" name="name" value={st.name} />
                      <input name="rate" type="number" step="0.01" defaultValue={st.ratePaise / 100} className="input w-28" aria-label={`${st.name} rate`} />
                    </ActionForm>
                  </Td>
                )}
              </tr>
            ))}
          </Table>
          {edit && (
            <details className="mt-3">
              <summary className="link cursor-pointer text-sm">Add a stage</summary>
              <ActionForm action={saveLabourRate} submitLabel="Add stage">
                <Field label="Id (e.g. lamination)">
                  <input name="id" required pattern="[a-z0-9-]+" className="input" />
                </Field>
                <Field label="Name">
                  <input name="name" required className="input" />
                </Field>
                <Field label="Rate per sq ft">
                  <input name="rate" type="number" step="0.01" required className="input" />
                </Field>
              </ActionForm>
            </details>
          )}
        </Card>
        )}

        {showCost && (
          <Card title="Materials and fittings">
            <Table head={["Material", "Unit", "Avg cost", "Wastage", "GST", ...(edit ? ["Edit"] : [])]}>
              {L.materials.map((m) => (
                <tr key={m.id}>
                  <Td>
                    {m.name}
                    <div className="text-xs text-slate-500">{m.kind}</div>
                  </Td>
                  <Td>{m.unit}</Td>
                  <Td>{paise(m.avgCostPaise, 2)}</Td>
                  <Td>{m.wastagePercent}%</Td>
                  <Td>{m.gstRatePercent}%</Td>
                  {edit && (
                    <Td>
                      <details>
                        <summary className="link cursor-pointer">Edit</summary>
                        <div className="mt-2 w-64">
                          <MaterialForm m={m} />
                        </div>
                      </details>
                    </Td>
                  )}
                </tr>
              ))}
            </Table>
            {edit && (
              <details className="mt-3">
                <summary className="link cursor-pointer text-sm">Add material / fitting kit</summary>
                <MaterialForm />
              </details>
            )}
          </Card>
        )}
      </div>

      <div className="mt-4">
        <Card title="Product types">
          <Table head={["Product", "Stages", "Complexity", ...(showCost ? ["Labour/sq ft"] : []), "Min sq ft", "Lead time", "HSN", "Extra BOM", ...(edit ? ["Edit"] : [])]}>
            {matrix.map(({ p, rates }) => (
              <tr key={p.id}>
                <Td>{p.name}</Td>
                <Td>{p.stages.map((x) => L.stageName(x)).join(" → ")}</Td>
                <Td>{p.complexity}</Td>
                {showCost && <Td>{money(rates[0]?.labour ?? 0)}</Td>}
                <Td>{p.minSqFt}</Td>
                <Td>{p.leadTimeWeeks} wk</Td>
                <Td>{p.hsnCode || <span className="text-amber-700">set HSN</span>}</Td>
                <Td>
                  {bom
                    .filter((b) => b.productTypeId === p.id)
                    .map((b) => `${L.materials.find((m) => m.id === b.materialId)?.name ?? b.materialId} ×${b.quantity} ${b.basis === "perItem" ? "/item" : "/sq ft"}`)
                    .join(", ") || "-"}
                </Td>
                {edit && (
                  <Td>
                    <details>
                      <summary className="link cursor-pointer">Edit</summary>
                      <div className="mt-2 w-72">
                        <ProductForm p={p} />
                        <h4 className="mb-1 mt-3 text-sm font-semibold">BOM line (qty 0 removes)</h4>
                        <ActionForm action={saveBomLine} submitLabel="Save BOM line" submitClass="btn-secondary">
                          <input type="hidden" name="productTypeId" value={p.id} />
                          <Select name="materialId" options={L.materials.map((m) => ({ value: m.id, label: m.name }))} />
                          <Select
                            name="basis"
                            options={[
                              { value: "perItem", label: "per item" },
                              { value: "perSqFt", label: "per sq ft" },
                            ]}
                          />
                          <input name="quantity" type="number" step="0.001" min="0" defaultValue={1} className="input" aria-label="Quantity" />
                        </ActionForm>
                      </div>
                    </details>
                  </Td>
                )}
              </tr>
            ))}
          </Table>
          {edit && (
            <details className="mt-3">
              <summary className="link cursor-pointer text-sm">Add product type</summary>
              <div className="max-w-md">
                <ProductForm />
              </div>
            </details>
          )}
        </Card>
      </div>

      {showCost && (
        <div className="mt-4">
          <Card title="Rate change history">
            <Table head={["When", "Setting", "Value"]}>
              {history.map((h) => (
                <tr key={h.id}>
                  <Td>{dateStr(h.effectiveFrom)}</Td>
                  <Td>{h.key}</Td>
                  <Td className="max-w-md truncate">{typeof h.value === "object" ? JSON.stringify(h.value).slice(0, 120) : String(h.value)}</Td>
                </tr>
              ))}
            </Table>
          </Card>
        </div>
      )}
    </>
  );
}

function MaterialForm({ m }: { m?: typeof s.materials.$inferSelect }) {
  return (
    <ActionForm action={saveMaterial} resetOnSuccess={!m}>
      <Field label="Id">
        <input name="id" defaultValue={m?.id} readOnly={!!m} required pattern="[a-z0-9-]+" className="input" />
      </Field>
      <Field label="Name">
        <input name="name" defaultValue={m?.name} required className="input" />
      </Field>
      <Field label="Unit">
        <input name="unit" defaultValue={m?.unit ?? "sq ft"} required className="input" />
      </Field>
      <Field label="Kind">
        <Select
          name="kind"
          defaultValue={m?.kind ?? "board"}
          options={[
            { value: "board", label: "Board (chosen per order)" },
            { value: "hardware", label: "Hardware / fittings" },
            { value: "consumable", label: "Consumable (glue, polish)" },
          ]}
        />
      </Field>
      <Field label="Cost per unit" hint="Purchases update this automatically (weighted average)">
        <input name="avgCost" type="number" step="0.01" defaultValue={m ? m.avgCostPaise / 100 : 0} className="input" />
      </Field>
      <Field label="Wastage %">
        <input name="wastagePercent" type="number" step="0.1" defaultValue={m?.wastagePercent ?? 0} className="input" />
      </Field>
      <Field label="Reorder level">
        <input name="reorderLevel" type="number" step="0.1" defaultValue={m?.reorderLevel ?? 0} className="input" />
      </Field>
      <Field label="GST %">
        <input name="gstRatePercent" type="number" step="0.01" defaultValue={m?.gstRatePercent ?? 18} className="input" />
      </Field>
      {m && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={m.active} className="h-5 w-5" /> Active
        </label>
      )}
    </ActionForm>
  );
}

function ProductForm({ p }: { p?: typeof s.productTypes.$inferSelect }) {
  return (
    <ActionForm action={saveProductType} resetOnSuccess={!p}>
      <Field label="Id">
        <input name="id" defaultValue={p?.id} readOnly={!!p} required pattern="[a-z0-9-]+" className="input" />
      </Field>
      <Field label="Name">
        <input name="name" defaultValue={p?.name} required className="input" />
      </Field>
      <Field label="How to measure">
        <input name="sizeRule" defaultValue={p?.sizeRule ?? "width x height"} className="input" />
      </Field>
      <Field label="Stages (comma separated ids, in order)">
        <input name="stages" defaultValue={p?.stages.join(", ") ?? "structure, fabrication, polishing"} required className="input" />
      </Field>
      <Field label="Complexity">
        <input name="complexity" type="number" step="0.05" defaultValue={p?.complexity ?? 1} className="input" />
      </Field>
      <Field label="Minimum sq ft">
        <input name="minSqFt" type="number" step="0.5" defaultValue={p?.minSqFt ?? 0} className="input" />
      </Field>
      <Field label="Lead time (weeks)">
        <input name="leadTimeWeeks" defaultValue={p?.leadTimeWeeks ?? ""} className="input" />
      </Field>
      <Field label="HSN code">
        <input name="hsnCode" defaultValue={p?.hsnCode ?? ""} className="input" />
      </Field>
      <Field label="Store description">
        <textarea name="description" rows={2} defaultValue={p?.description ?? ""} className="input" />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="showOnStore" defaultChecked={p?.showOnStore ?? true} className="h-5 w-5" /> Show on online store
      </label>
    </ActionForm>
  );
}
