import Image from "next/image";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { getBrand } from "@/lib/config";
import { dateStr, num, paise } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";
import { lookups } from "@/server/lookups";

export const metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("invoices.view");
  const id = Number((await params).id);
  const db = await getDb();
  const [inv] = await db.select().from(s.invoices).where(eq(s.invoices.id, id));
  if (!inv) notFound();
  const [o] = await db.select().from(s.orders).where(eq(s.orders.id, inv.orderId));
  const [c] = o.customerId ? await db.select().from(s.customers).where(eq(s.customers.id, o.customerId)) : [];
  const L = await lookups();
  const b = getBrand();
  const pt = L.productTypes.find((p) => p.id === o.productTypeId);
  const mat = L.materials.find((m) => m.id === o.materialId);

  return (
    <div data-no-translate className="mx-auto max-w-3xl bg-white p-6 text-sm print:p-0">
      <div className="no-print mb-4 flex justify-end">
        <PrintButton />
      </div>
      <header className="flex items-start justify-between border-b pb-4">
        <div className="flex gap-3">
          <Image src={b.logo} alt="" width={56} height={56} unoptimized />
          <div>
            <div className="text-lg font-bold">{b.legalName}</div>
            <div>{b.address}</div>
            <div>
              {b.phone} · {b.email}
            </div>
            {b.gstin && <div>GSTIN: {b.gstin}</div>}
          </div>
        </div>
        <div className="text-right">
          <div className="text-xl font-bold text-brand-dark">TAX INVOICE</div>
          <div>No. {inv.number}</div>
          <div>Date {dateStr(inv.date)}</div>
          <div>Order {o.code}</div>
        </div>
      </header>
      <section className="grid grid-cols-2 gap-4 border-b py-4">
        <div>
          <div className="font-semibold">Bill to</div>
          <div>{c?.name}</div>
          <div>{c?.address}</div>
          <div>{c?.mobile}</div>
          {c?.gstin && <div>GSTIN: {c.gstin}</div>}
        </div>
        <div className="text-right">
          <div>Place of supply (state code): {inv.placeOfSupply}</div>
        </div>
      </section>
      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr className="border-b bg-slate-50 text-left">
            <th className="p-2">Description</th>
            <th className="p-2">HSN</th>
            <th className="p-2 text-right">Qty</th>
            <th className="p-2 text-right">Taxable value</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b">
            <td className="p-2">
              {pt?.name} – {mat?.name}, {o.width} × {o.height} ft × {o.sides} side(s)
              {o.chargedSqFt > 0 && <div className="text-xs text-slate-500">{num(o.chargedSqFt)} sq ft charged</div>}
              {o.notes && <div className="text-xs text-slate-500">{o.notes}</div>}
            </td>
            <td className="p-2">{inv.hsnCode || "-"}</td>
            <td className="p-2 text-right">{o.qty}</td>
            <td className="p-2 text-right">{paise(inv.taxablePaise, 2)}</td>
          </tr>
        </tbody>
      </table>
      <div className="ml-auto mt-4 w-72 space-y-1">
        <div className="flex justify-between">
          <span>Taxable value</span>
          <span>{paise(inv.taxablePaise, 2)}</span>
        </div>
        {inv.igstPaise > 0 ? (
          <div className="flex justify-between">
            <span>IGST</span>
            <span>{paise(inv.igstPaise, 2)}</span>
          </div>
        ) : (
          <>
            <div className="flex justify-between">
              <span>CGST</span>
              <span>{paise(inv.cgstPaise, 2)}</span>
            </div>
            <div className="flex justify-between">
              <span>SGST</span>
              <span>{paise(inv.sgstPaise, 2)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between border-t pt-1 text-base font-bold">
          <span>Total</span>
          <span>{paise(inv.totalPaise, 2)}</span>
        </div>
      </div>
      <footer className="mt-10 text-xs text-slate-500">This is a computer-generated invoice.</footer>
    </div>
  );
}
