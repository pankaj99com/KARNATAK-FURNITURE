import { desc, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ActionForm } from "@/components/ActionForm";
import { A, Card, Field, PageHeader, Pill, Select, Table, Td, dateStr, num, paise } from "@/components/ui";
import { createStockJob } from "@/server/actions/production";
import { paidOnOrder } from "@/server/orders";
import { lookups } from "@/server/lookups";

export const metadata = { title: "Orders" };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requirePage("orders.view");
  const { status } = await searchParams;
  const db = await getDb();
  const L = await lookups();
  const q = db.select({ o: s.orders, c: s.customers }).from(s.orders).leftJoin(s.customers, eq(s.orders.customerId, s.customers.id));
  const rows = await (status ? q.where(eq(s.orders.status, status as "open")) : q).orderBy(desc(s.orders.id)).limit(200);
  const paid = new Map(await Promise.all(rows.map(async ({ o }) => [o.id, await paidOnOrder(db, o.id)] as const)));
  const statuses = ["", "open", "in_production", "ready", "dispatched", "cancelled"];
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PageHeader title="Orders" subtitle="Custom orders, store orders, ready-stock sales and make-to-stock jobs" />
      <div className="mb-3 flex flex-wrap gap-2">
        {statuses.map((st) => (
          <a key={st} href={st ? `?status=${st}` : "?"} className={`rounded-full px-3 py-1.5 text-sm ${status === st || (!status && !st) ? "bg-brand text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>
            {st ? st.replace("_", " ") : "all"}
          </a>
        ))}
      </div>
      <Table head={["Order", "Type", "Customer", "Product", "Sq ft", "Stage", "Due", "Total", "Paid", "Balance", "Status"]} empty="No orders yet.">
        {rows.map(({ o, c }) => {
          const late = o.dueDate && o.dueDate < today && ["open", "in_production"].includes(o.status);
          const bal = o.grandTotalPaise - (paid.get(o.id) ?? 0);
          return (
            <tr key={o.id}>
              <Td>
                <A href={`/admin/orders/${o.id}`}>{o.code}</A>
              </Td>
              <Td>{o.kind}</Td>
              <Td>{c?.name ?? "-"}</Td>
              <Td>{L.productTypes.find((p) => p.id === o.productTypeId)?.name}</Td>
              <Td>{num(o.chargedSqFt || o.rawSqFt)}</Td>
              <Td>{L.stageName(o.currentStage)}</Td>
              <Td className={late ? "font-semibold text-red-700" : ""}>
                {dateStr(o.dueDate)}
                {late ? " (late)" : ""}
              </Td>
              <Td>{o.kind === "stock" ? "-" : paise(o.grandTotalPaise)}</Td>
              <Td>{o.kind === "stock" ? "-" : paise(paid.get(o.id) ?? 0)}</Td>
              <Td>{o.kind === "stock" ? "-" : paise(bal)}</Td>
              <Td>
                <Pill status={o.status} />
              </Td>
            </tr>
          );
        })}
      </Table>
      {can(user.role, "finance.manage") && (
        <div className="mt-5 max-w-2xl">
          <Card title="Make-to-stock job (for ready stock / showroom)">
            <ActionForm action={createStockJob} submitLabel="Create stock job">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Product type">
                  <Select name="productTypeId" options={L.productTypes.map((p) => ({ value: p.id, label: p.name }))} />
                </Field>
                <Field label="Material">
                  <Select name="materialId" options={L.boards.map((m) => ({ value: m.id, label: m.name }))} />
                </Field>
                <Field label="Width (ft)">
                  <input name="width" type="number" step="0.01" required className="input" />
                </Field>
                <Field label="Height (ft)">
                  <input name="height" type="number" step="0.01" required className="input" />
                </Field>
                <Field label="Sides">
                  <Select name="sides" options={[{ value: 1, label: "Single" }, { value: 2, label: "Double" }]} />
                </Field>
                <Field label="Quantity">
                  <input name="qty" type="number" min="1" defaultValue={1} className="input" />
                </Field>
                <Field label="Target date">
                  <input name="dueDate" type="date" className="input" />
                </Field>
                <Field label="Notes">
                  <input name="notes" className="input" />
                </Field>
              </div>
            </ActionForm>
          </Card>
        </div>
      )}
    </>
  );
}
