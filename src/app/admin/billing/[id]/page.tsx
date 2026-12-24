import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { getBrand, loadConfig } from "@/lib/config";
import { can } from "@/lib/permissions";
import { GST_STATES } from "@/lib/gst-states";
import { rupeesInWords } from "@/lib/calc/billing";
import { ActionForm } from "@/components/ActionForm";
import { PrintButton } from "@/components/PrintButton";
import { Card, Field, Select, Table, Td, dateStr, num, paise } from "@/components/ui";
import { addPaymentToBill, cancelBillAction } from "@/server/actions/billing";
import { BILL_LABEL, billPaid } from "@/server/billing";
import { today } from "@/server/core";

export const metadata = { title: "Bill" };

export default async function BillPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage();
  const id = Number((await params).id);
  const db = await getDb();
  const [b] = await db.select().from(s.bills).where(eq(s.bills.id, id));
  if (!b) notFound();
  const isSale = b.kind === "sale" || b.kind === "sale_return";
  await requirePage(isSale ? "billing.sale" : "billing.purchase");
  const lines = await db.select().from(s.billLines).where(eq(s.billLines.billId, id)).orderBy(asc(s.billLines.id));
  const pays = await db.select().from(s.billPayments).where(eq(s.billPayments.billId, id)).orderBy(asc(s.billPayments.id));
  const [voucher] = await db
    .select({ id: s.vouchers.id })
    .from(s.vouchers)
    .where(and(eq(s.vouchers.sourceType, "bill"), eq(s.vouchers.sourceId, String(id))));
  const paid = await billPaid(db, id);
  const due = b.status === "active" ? b.totalPaise - paid : 0;
  const brand = getBrand();
  const c = loadConfig();
  const modes = c.paymentModes.map((m) => ({ value: m, label: m }));
  const hsn = new Map<string, { rate: number; taxable: number; cgst: number; sgst: number; igst: number }>();
  for (const l of lines) {
    const k = `${l.hsnCode || "-"}|${l.gstRatePercent}`;
    const e = hsn.get(k) ?? { rate: l.gstRatePercent, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    e.taxable += l.taxablePaise;
    e.cgst += l.cgstPaise;
    e.sgst += l.sgstPaise;
    e.igst += l.igstPaise;
    hsn.set(k, e);
  }

  return (
    <>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link href="/admin/billing" className="link">
          ← All bills
        </Link>
        <div className="flex flex-wrap gap-2">
          {voucher && can(user.role, "accounts.view") && (
            <Link href={`/admin/accounts/vouchers/${voucher.id}`} className="btn-secondary">
              Accounting entry
            </Link>
          )}
          {b.kind === "sale" && (
            <Link href={`/admin/billing/new?kind=sale`} className="btn-secondary">
              + Next bill
            </Link>
          )}
          <PrintButton />
        </div>
      </div>

      <article data-no-translate className="mx-auto max-w-4xl bg-white p-6 text-sm shadow-sm print:max-w-none print:p-0 print:shadow-none">
        {b.status === "cancelled" && <div className="mb-3 rounded border-2 border-red-600 p-2 text-center text-lg font-bold text-red-700">CANCELLED</div>}
        <header className="flex items-start justify-between gap-4 border-b pb-4">
          <div className="flex gap-3">
            <Image src={brand.logo} alt="" width={56} height={56} unoptimized />
            <div>
              <div className="text-lg font-bold">{brand.legalName}</div>
              <div className="whitespace-pre-line">{brand.address}</div>
              <div>
                {brand.phone} · {brand.email}
              </div>
              {brand.gstin && <div className="font-semibold">GSTIN: {brand.gstin}</div>}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xl font-bold uppercase text-brand-dark">{BILL_LABEL[b.kind]}</div>
            <div>No. {b.number}</div>
            <div>Date {dateStr(b.date)}</div>
            {b.refNumber && <div>{isSale ? "Ref" : "Supplier bill"}: {b.refNumber}</div>}
            {b.dueDate && <div>Due {dateStr(b.dueDate)}</div>}
          </div>
        </header>
        <section className="grid gap-4 border-b py-3 sm:grid-cols-2">
          <div>
            <div className="text-xs font-semibold uppercase text-slate-500">{isSale ? "Bill to" : "Supplier"}</div>
            <div className="font-semibold">{b.partyName}</div>
            {b.partyAddress && <div>{b.partyAddress}</div>}
            {b.partyMobile && <div>{b.partyMobile}</div>}
            {b.partyGstin ? <div>GSTIN: {b.partyGstin}</div> : <div className="text-slate-500">Unregistered</div>}
          </div>
          <div className="sm:text-right">
            <div>
              Place of supply: {b.placeOfSupply} – {GST_STATES[b.placeOfSupply] ?? ""}
            </div>
            <div>{b.interState ? "Inter-state supply (IGST)" : "Intra-state supply (CGST + SGST)"}</div>
            {b.ratesIncludeGst && <div className="text-slate-500">Rates are inclusive of GST</div>}
          </div>
        </section>
        <table className="mt-3 w-full border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="border-b bg-slate-50 text-left">
              <th className="p-1.5">#</th>
              <th className="p-1.5">Description</th>
              <th className="p-1.5">HSN</th>
              <th className="p-1.5 text-right">Qty</th>
              <th className="p-1.5 text-right">Rate</th>
              <th className="p-1.5 text-right">Disc</th>
              <th className="p-1.5 text-right">Taxable</th>
              <th className="p-1.5 text-right">GST</th>
              <th className="p-1.5 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.id} className="border-b">
                <td className="p-1.5">{i + 1}</td>
                <td className="p-1.5">{l.description}</td>
                <td className="p-1.5">{l.hsnCode || "-"}</td>
                <td className="p-1.5 text-right">
                  {num(l.quantity, 2)} {l.unit}
                </td>
                <td className="p-1.5 text-right">{paise(l.ratePaise, 2)}</td>
                <td className="p-1.5 text-right">{l.discountPercent ? `${l.discountPercent}%` : "-"}</td>
                <td className="p-1.5 text-right">{paise(l.taxablePaise, 2)}</td>
                <td className="p-1.5 text-right">{l.gstRatePercent}%</td>
                <td className="p-1.5 text-right">{paise(l.totalPaise, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 grid gap-4 sm:grid-cols-[1fr_280px]">
          <div>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b text-left">
                  <th className="p-1">HSN</th>
                  <th className="p-1 text-right">Taxable</th>
                  <th className="p-1 text-right">Rate</th>
                  {b.interState ? <th className="p-1 text-right">IGST</th> : (
                    <>
                      <th className="p-1 text-right">CGST</th>
                      <th className="p-1 text-right">SGST</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {[...hsn.entries()].map(([k, e]) => (
                  <tr key={k} className="border-b">
                    <td className="p-1">{k.split("|")[0]}</td>
                    <td className="p-1 text-right">{paise(e.taxable, 2)}</td>
                    <td className="p-1 text-right">{e.rate}%</td>
                    {b.interState ? <td className="p-1 text-right">{paise(e.igst, 2)}</td> : (
                      <>
                        <td className="p-1 text-right">{paise(e.cgst, 2)}</td>
                        <td className="p-1 text-right">{paise(e.sgst, 2)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 font-medium">{rupeesInWords(b.totalPaise)}</p>
            {b.notes && <p className="mt-2 text-slate-600">{b.notes}</p>}
          </div>
          <dl className="space-y-1">
            {b.discountPaise > 0 && (
              <div className="flex justify-between">
                <dt>Discount</dt>
                <dd>{paise(b.discountPaise, 2)}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt>Taxable value</dt>
              <dd>{paise(b.taxablePaise, 2)}</dd>
            </div>
            {b.interState ? (
              <div className="flex justify-between">
                <dt>IGST</dt>
                <dd>{paise(b.igstPaise, 2)}</dd>
              </div>
            ) : (
              <>
                <div className="flex justify-between">
                  <dt>CGST</dt>
                  <dd>{paise(b.cgstPaise, 2)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>SGST</dt>
                  <dd>{paise(b.sgstPaise, 2)}</dd>
                </div>
              </>
            )}
            {b.roundOffPaise !== 0 && (
              <div className="flex justify-between">
                <dt>Round off</dt>
                <dd>{paise(b.roundOffPaise, 2)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t pt-1 text-base font-bold">
              <dt>Total</dt>
              <dd>{paise(b.totalPaise, 2)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{isSale ? "Received" : "Paid"}</dt>
              <dd>{paise(paid, 2)}</dd>
            </div>
            <div className="flex justify-between font-semibold">
              <dt>Balance</dt>
              <dd>{paise(due, 2)}</dd>
            </div>
          </dl>
        </div>
        <footer className="mt-10 flex justify-between text-xs text-slate-500">
          <span>This is a computer-generated document.</span>
          <span className="text-right">
            For {brand.legalName}
            <br />
            <br />
            Authorised signatory
          </span>
        </footer>
      </article>

      <div className="no-print mx-auto mt-4 grid max-w-4xl gap-4 md:grid-cols-2">
        <Card title="Payments">
          <Table head={["Date", "Mode", "Ref", "Amount"]} empty="No payments yet.">
            {pays.map((p) => (
              <tr key={p.id}>
                <Td>{dateStr(p.date)}</Td>
                <Td>{p.mode}</Td>
                <Td>{p.ref ?? "-"}</Td>
                <Td className="text-right">{paise(p.amountPaise, 2)}</Td>
              </tr>
            ))}
          </Table>
          {due > 0 && (
            <div className="mt-3">
              <ActionForm action={addPaymentToBill} submitLabel={isSale ? "Record receipt" : "Record payment"}>
                <input type="hidden" name="billId" value={b.id} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Amount">
                    <input name="amount" inputMode="decimal" defaultValue={(due / 100).toFixed(2)} className="input" required />
                  </Field>
                  <Field label="Mode">
                    <Select name="mode" options={modes} />
                  </Field>
                  <Field label="Date">
                    <input type="date" name="date" defaultValue={today()} className="input" />
                  </Field>
                  <Field label="UTR / cheque ref">
                    <input name="ref" className="input" />
                  </Field>
                </div>
              </ActionForm>
            </div>
          )}
        </Card>
        {b.status === "active" && can(user.role, "billing.cancel") && (
          <Card title="Cancel bill">
            <p className="mb-2 text-sm text-slate-600">Reverses stock, removes payments and the accounting entries. The number stays in the series, marked cancelled.</p>
            <ActionForm action={cancelBillAction} submitLabel="Cancel this bill" submitClass="btn-danger" confirm={`Cancel ${b.number}? This cannot be undone.`}>
              <input type="hidden" name="billId" value={b.id} />
              <Field label="Reason">
                <input name="reason" className="input" required minLength={3} />
              </Field>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
