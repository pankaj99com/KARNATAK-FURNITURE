import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { priceOnly, type QuoteBreakdown } from "@/lib/calc/pricing";
import { ActionForm } from "@/components/ActionForm";
import { A, Card, Field, Notice, PageHeader, Pill, Select, dateStr, money, num } from "@/components/ui";
import { acceptQuote, approveQuote, setQuoteStatus } from "@/server/actions/sales";
import { lookups } from "@/server/lookups";

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("sales.manage");
  const id = Number((await params).id);
  const db = await getDb();
  const [q] = await db.select().from(s.quotes).where(eq(s.quotes.id, id));
  if (!q) notFound();
  const [c] = await db.select().from(s.customers).where(eq(s.customers.id, q.customerId));
  const L = await lookups();
  const full = q.breakdown as QuoteBreakdown & { overheadSource?: string };
  const b = priceOnly(full);
  const showCost = can(user.role, "costs.view");
  const open = !["accepted", "superseded", "rejected"].includes(q.status);
  const [order] = q.status === "accepted" ? await db.select().from(s.orders).where(eq(s.orders.quoteId, q.id)) : [];

  const row = (k: string, v: string, strong = false) => (
    <div className={`flex justify-between border-b border-slate-100 py-1.5 text-sm ${strong ? "font-semibold" : ""}`}>
      <span className="text-slate-600">{k}</span>
      <span>{v}</span>
    </div>
  );

  return (
    <>
      <PageHeader
        title={`Quote ${q.code} v${q.version}`}
        subtitle={`${c.name} · valid until ${dateStr(q.validUntil)}`}
        actions={
          <>
            <Pill status={q.status} />
            {open && (
              <a className="btn-secondary" href={`/admin/quotes/new?customerId=${c.id}&reviseOf=${q.id}${q.enquiryId ? `&enquiryId=${q.enquiryId}` : ""}`}>
                Revise
              </a>
            )}
          </>
        }
      />
      {order && (
        <div className="mb-4">
          <Notice>
            Accepted → order <A href={`/admin/orders/${order.id}`}>{order.code}</A>
          </Notice>
        </div>
      )}
      {q.approvalStatus === "pending" && (
        <div className="mb-4">
          <Notice tone="warn">Discount or margin is outside the limit. An admin must approve before this quote can be sent or accepted.</Notice>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Price">
          {row("Product", L.productTypes.find((p) => p.id === q.productTypeId)?.name ?? q.productTypeId)}
          {row("Material", L.materials.find((m) => m.id === q.materialId)?.name ?? q.materialId)}
          {row("Size", `${q.width} × ${q.height} ft × ${q.sides} side(s) × ${q.qty}`)}
          {row("Actual / charged area", `${num(b.rawSqFt)} / ${num(b.chargedSqFt)} sq ft`)}
          {row("Rate per sq ft", money(b.storeRatePerSqFt))}
          {b.hardwarePrice > 0 && row("Fittings", money(b.hardwarePrice))}
          {row("List price", money(b.listPrice))}
          {b.discount > 0 && row(`Discount ${b.discountPercent}%`, `−${money(b.discount)}`)}
          {b.deliveryCharge > 0 && row("Delivery", money(b.deliveryCharge))}
          {b.installationCharge > 0 && row("Installation", money(b.installationCharge))}
          {row("Taxable value", money(b.taxable), true)}
          {b.igst > 0 ? row("IGST", money(b.igst, 2)) : row("CGST + SGST", `${money(b.cgst, 2)} + ${money(b.sgst, 2)}`)}
          {row("Grand total", money(b.grandTotal), true)}
          {row("Advance due", money(b.advanceDue))}
          {q.finishNote && <p className="mt-2 text-sm text-slate-600">Finish: {q.finishNote}</p>}
        </Card>
        <div className="space-y-4">
          {showCost && (
            <Card title="Cost & margin (admin only)">
              {row("Material / sq ft", money(full.materialPerSqFt, 2))}
              {row("Labour / sq ft", money(full.labourPerSqFt, 2))}
              {row(`Overhead / sq ft (${full.overheadSource ?? "-"})`, money(full.overheadPerSqFt, 2))}
              {row("Cost / sq ft", money(full.costPerSqFt, 2))}
              {row("Total cost", money(full.totalCost))}
              {row("Margin", `${full.marginPercent.toFixed(1)}%`, true)}
              {q.approvalStatus === "pending" && (
                <div className="mt-3">
                  <ActionForm action={approveQuote} submitLabel="Approve discount / margin">
                    <input type="hidden" name="id" value={q.id} />
                  </ActionForm>
                </div>
              )}
            </Card>
          )}
          {open && (
            <Card title="Next step">
              <div className="mb-4 flex flex-wrap gap-2">
                {q.status === "draft" && (
                  <ActionForm action={setQuoteStatus} submitLabel="Mark as sent" submitClass="btn-secondary" inline>
                    <input type="hidden" name="id" value={q.id} />
                    <input type="hidden" name="status" value="sent" />
                  </ActionForm>
                )}
                <ActionForm action={setQuoteStatus} submitLabel="Customer rejected" submitClass="btn-secondary" confirm="Mark this quote as rejected?" inline>
                  <input type="hidden" name="id" value={q.id} />
                  <input type="hidden" name="status" value="rejected" />
                </ActionForm>
              </div>
              <h3 className="mb-2 font-semibold">Customer accepted → create order</h3>
              <ActionForm action={acceptQuote} submitLabel="Accept & create order" resetOnSuccess={false}>
                <input type="hidden" name="id" value={q.id} />
                <Field label="Advance received">
                  <input name="advance" type="number" min="0" step="1" defaultValue={b.advanceDue} className="input" />
                </Field>
                <Field label="Payment mode">
                  <Select name="mode" options={L.paymentModes} />
                </Field>
                <Field label="Promised delivery date">
                  <input name="dueDate" type="date" className="input" />
                </Field>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
