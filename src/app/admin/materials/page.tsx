import { desc, eq, sql } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { Card, Field, PageHeader, Pill, Select, Table, Td, dateStr, money, num, paise } from "@/components/ui";
import { addPurchase, paySupplier, stockAdjustment } from "@/server/actions/production";
import { payables } from "@/server/finance";
import { lookups } from "@/server/lookups";

export const metadata = { title: "Materials & stock" };

export default async function MaterialsPage() {
  await requirePage("materials.manage");
  const db = await getDb();
  const L = await lookups();
  const onHand = await db
    .select({ id: s.stockMovements.materialId, q: sql<number>`coalesce(sum(${s.stockMovements.quantity}),0)::float8` })
    .from(s.stockMovements)
    .groupBy(s.stockMovements.materialId);
  const qty = new Map(onHand.map((r) => [r.id, Number(r.q)]));
  const moves = await db
    .select({ m: s.stockMovements, o: s.orders })
    .from(s.stockMovements)
    .leftJoin(s.orders, eq(s.stockMovements.orderId, s.orders.id))
    .orderBy(desc(s.stockMovements.id))
    .limit(50);
  const due = await payables(db);
  const matOpts = L.materials.map((m) => ({ value: m.id, label: `${m.name} (${m.unit})` }));
  const totalValue = L.materials.reduce((t, m) => t + (qty.get(m.id) ?? 0) * m.avgCostPaise, 0);

  return (
    <>
      <PageHeader title="Materials & stock" subtitle={`Weighted-average costing · stock value ${paise(totalValue)}`} />
      <Table head={["Material", "Kind", "On hand", "Reorder at", "Avg cost", "Stock value", "Wastage %", "Status"]} empty="No materials. Add them in the Price master.">
        {L.materials.map((m) => {
          const q = qty.get(m.id) ?? 0;
          const low = q < m.reorderLevel;
          return (
            <tr key={m.id}>
              <Td>{m.name}</Td>
              <Td>{m.kind}</Td>
              <Td className={low ? "font-semibold text-red-700" : ""}>
                {num(q)} {m.unit}
              </Td>
              <Td>{num(m.reorderLevel)}</Td>
              <Td>{paise(m.avgCostPaise, 2)}</Td>
              <Td>{paise(q * m.avgCostPaise)}</Td>
              <Td>{m.wastagePercent}%</Td>
              <Td>
                <Pill status={low ? "warning" : "ok"} label={low ? "reorder" : "ok"} />
              </Td>
            </tr>
          );
        })}
      </Table>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Record a purchase">
          <ActionForm action={addPurchase} submitLabel="Save purchase">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Material">
                <Select name="materialId" options={matOpts} />
              </Field>
              <Field label="Supplier">
                <input name="supplierName" className="input" />
              </Field>
              <Field label="Quantity">
                <input name="quantity" type="number" step="0.01" min="0.01" required className="input" />
              </Field>
              <Field label="Unit cost (excl. GST)">
                <input name="unitCost" type="number" step="0.01" min="0" required className="input" />
              </Field>
              <Field label="GST %">
                <input name="gstPercent" type="number" step="0.01" defaultValue={18} className="input" />
              </Field>
              <Field label="Invoice ref">
                <input name="invoiceRef" className="input" />
              </Field>
              <Field label="Purchase date">
                <input name="date" type="date" className="input" />
              </Field>
              <Field label="Payment due date">
                <input name="dueDate" type="date" className="input" />
              </Field>
              <Field label="Paid now">
                <input name="paid" type="number" step="1" min="0" defaultValue={0} className="input" />
              </Field>
              <Field label="Mode">
                <Select name="mode" options={L.paymentModes} />
              </Field>
            </div>
          </ActionForm>
        </Card>
        <Card title="Wastage / stock adjustment">
          <ActionForm action={stockAdjustment} submitLabel="Save adjustment">
            <Field label="Material">
              <Select name="materialId" options={matOpts} />
            </Field>
            <Field label="Type">
              <Select name="type" options={[{ value: "wastage", label: "Wastage (reduces stock)" }, { value: "adjustment", label: "Count adjustment (+/−)" }]} />
            </Field>
            <Field label="Quantity" hint="For adjustments use negative to reduce">
              <input name="quantity" type="number" step="0.01" required className="input" />
            </Field>
            <Field label="Reason">
              <input name="note" required className="input" />
            </Field>
          </ActionForm>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Supplier payables">
          <Table head={["Date", "Supplier", "Material", "Total", "Paid", "Due", "Due date", "Pay"]} empty="Nothing owed to suppliers.">
            {due.map((p) => (
              <tr key={p.purchaseId}>
                <Td>{dateStr(p.date)}</Td>
                <Td>{p.supplier}</Td>
                <Td>{p.material}</Td>
                <Td>{money(p.total)}</Td>
                <Td>{money(p.paid)}</Td>
                <Td className="font-semibold">{money(p.due)}</Td>
                <Td>{dateStr(p.dueDate)}</Td>
                <Td>
                  <ActionForm action={paySupplier} submitLabel="Pay" submitClass="btn-secondary" inline>
                    <input type="hidden" name="purchaseId" value={p.purchaseId} />
                    <input name="amount" type="number" min="1" step="1" defaultValue={Math.round(p.due)} className="input w-28" aria-label="Amount" />
                    <Select name="mode" options={L.paymentModes} />
                  </ActionForm>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Recent stock movements">
          <Table head={["Date", "Material", "Type", "Qty", "Value", "Order / note"]} empty="No movements yet.">
            {moves.map(({ m, o }) => (
              <tr key={m.id}>
                <Td>{dateStr(m.date)}</Td>
                <Td>{L.materials.find((x) => x.id === m.materialId)?.name ?? m.materialId}</Td>
                <Td>{m.type}</Td>
                <Td>{num(m.quantity)}</Td>
                <Td>{paise(m.valuePaise)}</Td>
                <Td>{o?.code ?? m.note ?? ""}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
