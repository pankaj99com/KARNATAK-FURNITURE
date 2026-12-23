import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { Card, Field, Kpi, PageHeader, Pill, Select, Table, Td, num, paise } from "@/components/ui";
import { itemStockEntry, saveItem } from "@/server/actions/billing";
import { itemStock, stockValue } from "@/server/accounts";
import { getDb } from "@/db";
import { today } from "@/server/core";

export const metadata = { title: "Items & stock" };

const GST = [0, 5, 12, 18, 28].map((r) => ({ value: r, label: `${r}%` }));

function ItemFields({ i }: { i?: { sku: string; name: string; category: string; unit: string; hsnCode: string; gstRatePercent: number; salePricePaise: number; purchasePricePaise: number; reorderLevel: number } }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label="SKU / code">
        <input name="sku" defaultValue={i?.sku} required className="input" />
      </Field>
      <Field label="Name">
        <input name="name" defaultValue={i?.name} required className="input" />
      </Field>
      <Field label="Category">
        <input name="category" defaultValue={i?.category ?? "General"} className="input" />
      </Field>
      <Field label="Unit">
        <input name="unit" defaultValue={i?.unit ?? "pcs"} className="input" />
      </Field>
      <Field label="HSN code">
        <input name="hsnCode" defaultValue={i?.hsnCode ?? "9403"} className="input" />
      </Field>
      <Field label="GST rate">
        <Select name="gstRatePercent" defaultValue={i?.gstRatePercent ?? 18} options={GST} />
      </Field>
      <Field label="Selling rate (before GST)">
        <input name="salePrice" inputMode="decimal" defaultValue={i ? i.salePricePaise / 100 : ""} required className="input" />
      </Field>
      <Field label="Purchase rate">
        <input name="purchasePrice" inputMode="decimal" defaultValue={i ? i.purchasePricePaise / 100 : ""} className="input" />
      </Field>
      <Field label="Reorder level">
        <input name="reorderLevel" inputMode="decimal" defaultValue={i?.reorderLevel ?? 0} className="input" />
      </Field>
    </div>
  );
}

export default async function ItemsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requirePage("items.manage");
  const q = (await searchParams).q?.trim().toLowerCase();
  const db = await getDb();
  const all = await itemStock(db);
  const rows = q ? all.filter((r) => `${r.item.sku} ${r.item.name} ${r.item.category}`.toLowerCase().includes(q)) : all;
  const sv = await stockValue(db, today());
  const low = all.filter((r) => r.item.active && r.onHand < r.item.reorderLevel);

  return (
    <>
      <PageHeader title="Items & stock" subtitle="Ready-made furniture and accessories sold at the counter. Stock moves automatically with sale and purchase bills." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi label="Item stock value" value={paise(sv.items)} hint="at average cost" />
        <Kpi label="Raw material stock value" value={paise(sv.materials)} hint="from Materials & stock" />
        <Kpi label="Below reorder level" value={String(low.length)} tone={low.length ? "bad" : "good"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <Card title="Items">
          <form className="mb-3 flex gap-2">
            <input name="q" defaultValue={q} placeholder="Search SKU, name, category" className="input" />
            <button className="btn-secondary">Search</button>
          </form>
          <Table head={["SKU", "Name", "HSN / GST", "Rate", "Avg cost", "On hand", "Value", "Edit / stock"]} empty="No items yet. Add your first item on the right.">
            {rows.map(({ item: i, onHand, value }) => (
              <tr key={i.id}>
                <Td>{i.sku}</Td>
                <Td>
                  {i.name}
                  <div className="text-xs text-slate-500">{i.category}</div>
                  {!i.active && <Pill status="cancelled" label="inactive" />}
                </Td>
                <Td>
                  {i.hsnCode || "-"} · {i.gstRatePercent}%
                </Td>
                <Td className="text-right">{paise(i.salePricePaise, 2)}</Td>
                <Td className="text-right">{paise(i.avgCostPaise, 2)}</Td>
                <Td className={`text-right ${onHand < i.reorderLevel ? "font-semibold text-red-700" : ""}`}>
                  {num(onHand, 2)} {i.unit}
                </Td>
                <Td className="text-right">{paise(value)}</Td>
                <Td>
                  <details>
                    <summary className="link cursor-pointer">Open</summary>
                    <div className="mt-2 w-80 space-y-4">
                      <ActionForm action={saveItem} resetOnSuccess={false}>
                        <input type="hidden" name="id" value={i.id} />
                        <ItemFields i={i} />
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="active" defaultChecked={i.active} className="h-5 w-5" /> Active
                        </label>
                      </ActionForm>
                      <ActionForm action={itemStockEntry} submitLabel="Update stock">
                        <input type="hidden" name="itemId" value={i.id} />
                        <Select
                          name="type"
                          options={[
                            { value: "opening", label: "Opening stock (add)" },
                            { value: "adjustment", label: "Adjustment (+/−, e.g. damage)" },
                          ]}
                        />
                        <input name="quantity" inputMode="decimal" placeholder="Quantity (use − to reduce)" required className="input" aria-label="Quantity" />
                        <input name="unitCost" inputMode="decimal" placeholder="Unit cost (opening only)" className="input" aria-label="Unit cost" />
                        <input name="note" placeholder="Reason" required className="input" aria-label="Reason" />
                      </ActionForm>
                    </div>
                  </details>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Add item">
          <ActionForm action={saveItem} submitLabel="Add item">
            <ItemFields />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
