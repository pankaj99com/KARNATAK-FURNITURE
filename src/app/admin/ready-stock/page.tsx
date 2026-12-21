import { desc } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getBrand } from "@/lib/config";
import { ActionForm } from "@/components/ActionForm";
import { A, Field, PageHeader, Pill, Select, Table, Td, dateStr, num, paise } from "@/components/ui";
import { sellReadyStockInStore, setReadyStockStatus } from "@/server/actions/settings";
import { lookups } from "@/server/lookups";

export const metadata = { title: "Ready stock" };

export default async function ReadyStockPage() {
  const user = await requirePage("store.manage");
  const db = await getDb();
  const L = await lookups();
  const b = getBrand();
  const items = await db.select().from(s.readyStock).orderBy(desc(s.readyStock.createdAt)).limit(200);
  const customers = await db.select().from(s.customers).orderBy(desc(s.customers.createdAt)).limit(200);
  const showCost = can(user.role, "costs.view");

  return (
    <>
      <PageHeader title="Ready stock" subtitle="Finished make-to-stock items. Price = actual cost × markup (set in Price master); it cannot be edited by hand." />
      <Table head={["Item", "Sq ft", ...(showCost ? ["Actual cost"] : []), "Price", "In stock since", "Status", "Actions"]} empty="No ready stock. Create a make-to-stock job from Orders.">
        {items.map((i) => (
          <tr key={i.id}>
            <Td>
              {i.name}
              <div className="text-xs">
                <A href={`/admin/orders/${i.orderId}`}>job</A>
              </div>
            </Td>
            <Td>{num(i.sqFt)}</Td>
            {showCost && <Td>{paise(i.actualCostPaise)}</Td>}
            <Td className="font-semibold">{paise(i.finalPricePaise)}</Td>
            <Td>{dateStr(i.createdAt)}</Td>
            <Td>
              <Pill status={i.status} />
            </Td>
            <Td>
              {(i.status === "in_stock" || i.status === "published") && (
                <div className="flex flex-col gap-2">
                  {b.features.onlineStore && b.features.readyStockStore && (
                    <ActionForm action={setReadyStockStatus} submitLabel={i.status === "published" ? "Hide from store" : "Publish to store"} submitClass="btn-secondary">
                      <input type="hidden" name="id" value={i.id} />
                      <input type="hidden" name="status" value={i.status === "published" ? "in_stock" : "published"} />
                    </ActionForm>
                  )}
                  <details>
                    <summary className="link cursor-pointer text-sm">Sell in showroom</summary>
                    <div className="mt-2 w-64">
                      <ActionForm action={sellReadyStockInStore} submitLabel="Create sale order">
                        <input type="hidden" name="itemId" value={i.id} />
                        <Field label="Customer">
                          <Select name="customerId" options={customers.map((c) => ({ value: c.id, label: `${c.name} (${c.mobile.slice(-4)})` }))} />
                        </Field>
                        <Field label="Paid now">
                          <input name="amount" type="number" min="0" step="1" defaultValue={0} className="input" />
                        </Field>
                        <Field label="Mode">
                          <Select name="mode" options={L.paymentModes} />
                        </Field>
                      </ActionForm>
                    </div>
                  </details>
                </div>
              )}
              {i.saleOrderId && <A href={`/admin/orders/${i.saleOrderId}`}>Sale order</A>}
            </Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
