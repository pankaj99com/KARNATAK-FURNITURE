import { asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import type { QuoteBreakdown } from "@/lib/calc/pricing";
import { ActionForm } from "@/components/ActionForm";
import { A, Card, Field, PageHeader, Pill, Select, Table, Td, dateStr, money, num, paise } from "@/components/ui";
import { addCustomerPayment, cancelOrder, dispatch } from "@/server/actions/production";
import { actualOrderCost, paidOnOrder } from "@/server/orders";
import { lookups } from "@/server/lookups";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("orders.view");
  const id = Number((await params).id);
  const db = await getDb();
  const [o] = await db.select().from(s.orders).where(eq(s.orders.id, id));
  if (!o) notFound();
  const L = await lookups();
  const [c] = o.customerId ? await db.select().from(s.customers).where(eq(s.customers.id, o.customerId)) : [];
  const stages = await db.select().from(s.productionStages).where(eq(s.productionStages.orderId, id)).orderBy(asc(s.productionStages.id));
  const payments = await db.select().from(s.customerPayments).where(eq(s.customerPayments.orderId, id)).orderBy(asc(s.customerPayments.id));
  const moves = await db.select().from(s.stockMovements).where(eq(s.stockMovements.orderId, o.sourceOrderId ?? id));
  const [inv] = await db.select().from(s.invoices).where(eq(s.invoices.orderId, id));
  const paid = await paidOnOrder(db, id);
  const balance = o.grandTotalPaise - paid;
  const showCost = can(user.role, "costs.view");
  const canEdit = can(user.role, "orders.edit");
  const actual = showCost ? await actualOrderCost(db, id) : null;
  const quoted = (o.costSnapshot as { breakdown?: QuoteBreakdown } | null)?.breakdown;
  const workers = new Map(L.workers.map((w) => [w.id, w.name]));

  const variance = (label: string, q: number | undefined, a: number) => {
    const over = q != null && q > 0 && a > q * 1.1;
    return (
      <tr key={label}>
        <Td>{label}</Td>
        <Td>{q != null ? money(q) : "-"}</Td>
        <Td className={over ? "font-semibold text-red-700" : ""}>
          {money(a)}
          {over ? " ▲ over" : ""}
        </Td>
      </tr>
    );
  };

  return (
    <>
      <PageHeader
        title={`Order ${o.code}`}
        subtitle={`${o.kind} · ${c?.name ?? "stock job"} · created ${dateStr(o.createdAt)}`}
        actions={
          <>
            <Pill status={o.status} />
            {inv && (
              <a className="btn-secondary" href={`/admin/invoices/${inv.id}`}>
                Invoice {inv.number}
              </a>
            )}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Job">
          <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
            <dt className="text-slate-500">Product</dt>
            <dd>{L.productTypes.find((p) => p.id === o.productTypeId)?.name}</dd>
            <dt className="text-slate-500">Material</dt>
            <dd>{L.materials.find((m) => m.id === o.materialId)?.name}</dd>
            <dt className="text-slate-500">Size</dt>
            <dd>
              {o.width} × {o.height} ft × {o.sides} side(s) × {o.qty}
            </dd>
            <dt className="text-slate-500">Actual / charged</dt>
            <dd>
              {num(o.rawSqFt)} / {num(o.chargedSqFt)} sq ft
            </dd>
            <dt className="text-slate-500">Current stage</dt>
            <dd>{L.stageName(o.currentStage)}</dd>
            <dt className="text-slate-500">Due</dt>
            <dd>{dateStr(o.dueDate)}</dd>
            {o.quoteId && (
              <>
                <dt className="text-slate-500">Quote</dt>
                <dd>
                  <A href={`/admin/quotes/${o.quoteId}`}>view</A>
                </dd>
              </>
            )}
            {o.notes && (
              <>
                <dt className="text-slate-500">Notes</dt>
                <dd>{o.notes}</dd>
              </>
            )}
          </dl>
          <div className="mt-3">
            <A href="/admin/production">Open production board →</A>
          </div>
        </Card>

        {o.kind !== "stock" && (
          <Card title="Money">
            <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
              <dt className="text-slate-500">Taxable value</dt>
              <dd>{paise(o.subtotalPaise)}</dd>
              <dt className="text-slate-500">GST</dt>
              <dd>{paise(o.gstPaise)}</dd>
              <dt className="font-semibold">Grand total</dt>
              <dd className="font-semibold">{paise(o.grandTotalPaise)}</dd>
              <dt className="text-slate-500">Paid</dt>
              <dd>{paise(paid)}</dd>
              <dt className="font-semibold">Balance</dt>
              <dd className={`font-semibold ${balance > 0 ? "text-red-700" : "text-emerald-700"}`}>{paise(balance)}</dd>
            </dl>
            <Table head={["Date", "Type", "Mode", "Amount"]} empty="No payments yet.">
              {payments.map((p) => (
                <tr key={p.id}>
                  <Td>{dateStr(p.date)}</Td>
                  <Td>{p.type}</Td>
                  <Td>{p.mode}</Td>
                  <Td>{paise(p.type === "refund" ? -p.amountPaise : p.amountPaise)}</Td>
                </tr>
              ))}
            </Table>
            {canEdit && o.status !== "cancelled" && (
              <div className="mt-3">
                <ActionForm action={addCustomerPayment} submitLabel="Record payment" inline>
                  <input type="hidden" name="orderId" value={o.id} />
                  <input name="amount" type="number" min="1" step="1" placeholder="Amount" required className="input w-32" aria-label="Amount" />
                  <Select name="type" options={["balance", "advance", "refund"].map((x) => ({ value: x, label: x }))} />
                  <Select name="mode" options={L.paymentModes} />
                </ActionForm>
              </div>
            )}
          </Card>
        )}

        {canEdit && o.status === "ready" && o.kind !== "stock" && (
          <Card title="Dispatch & invoice">
            <ActionForm action={dispatch} submitLabel="Dispatch and create GST invoice" confirm="Dispatch this order and issue the invoice?">
              <input type="hidden" name="orderId" value={o.id} />
              <Field label="Balance received now">
                <input name="amount" type="number" min="0" step="1" defaultValue={Math.max(0, Math.round(balance / 100))} className="input" />
              </Field>
              <Field label="Payment mode">
                <Select name="mode" options={L.paymentModes} />
              </Field>
            </ActionForm>
          </Card>
        )}

        {showCost && actual && (
          <Card title="Quoted vs actual cost (admin only)">
            <Table head={["Line", "Quoted", "Actual"]}>
              {variance("Material", quoted ? quoted.materialPerSqFt * quoted.chargedSqFt + quoted.hardwarePerItem * o.qty : undefined, actual.material)}
              {variance("Labour", quoted ? quoted.labourPerSqFt * quoted.chargedSqFt : undefined, actual.labour)}
              {variance("Overhead", quoted ? quoted.overheadPerSqFt * quoted.chargedSqFt : undefined, actual.overhead)}
              {actual.gateway > 0 && variance("Gateway fees", 0, actual.gateway)}
              {variance("Total cost", quoted?.totalCost, actual.total)}
            </Table>
            {o.kind !== "stock" && (
              <p className="mt-2 text-sm">
                Profit so far: <strong>{money(o.subtotalPaise / 100 - (quoted?.deliveryCharge ?? 0) - (quoted?.installationCharge ?? 0) - actual.total)}</strong>
                {quoted && <> (quoted {money(quoted.taxable - quoted.deliveryCharge - quoted.installationCharge - quoted.totalCost)})</>}
              </p>
            )}
          </Card>
        )}

        <Card title="Production history">
          <Table head={["Stage", "Worker", "Started", "Done", "Sq ft", "Rate", "Earned"]} empty="Not started.">
            {stages.map((st) => (
              <tr key={st.id}>
                <Td>
                  {L.stageName(st.stageId)}
                  {st.reworkOf != null ? " (rework)" : ""}
                </Td>
                <Td>{st.workerId ? workers.get(st.workerId) : "-"}</Td>
                <Td>{dateStr(st.startedAt)}</Td>
                <Td>{dateStr(st.completedAt)}</Td>
                <Td>{st.sqFtCompleted ? num(st.sqFtCompleted) : "-"}</Td>
                <Td>{paise(st.ratePaiseSnapshot, 2)}</Td>
                <Td>{paise(st.earnedPaise)}</Td>
              </tr>
            ))}
          </Table>
          {moves.length > 0 && (
            <>
              <h3 className="mb-2 mt-4 font-semibold">Material issued</h3>
              <Table head={["Material", "Type", "Qty", "Value"]}>
                {moves.map((m) => (
                  <tr key={m.id}>
                    <Td>{L.materials.find((x) => x.id === m.materialId)?.name ?? m.materialId}</Td>
                    <Td>{m.type}</Td>
                    <Td>{num(-m.quantity)}</Td>
                    <Td>{showCost ? paise(-m.valuePaise) : "-"}</Td>
                  </tr>
                ))}
              </Table>
            </>
          )}
        </Card>

        {user.role === "admin" && !["dispatched", "cancelled"].includes(o.status) && (
          <Card title="Cancel order">
            <ActionForm action={cancelOrder} submitLabel="Cancel order" submitClass="btn-danger" confirm="Cancel this order? This cannot be undone.">
              <input type="hidden" name="orderId" value={o.id} />
              <Field label="Return issued material to stock?">
                <Select name="returnStock" options={[{ value: "yes", label: "Yes, material is reusable" }, { value: "no", label: "No, it is wasted" }]} />
              </Field>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
