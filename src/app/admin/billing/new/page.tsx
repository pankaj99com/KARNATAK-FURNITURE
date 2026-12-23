import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { BILL_KINDS, type BillKind } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { loadConfig } from "@/lib/config";
import { stateOptions } from "@/lib/gst-states";
import { PageHeader } from "@/components/ui";
import { BillForm } from "@/components/BillForm";
import { saveBill } from "@/server/actions/billing";
import { BILL_LABEL } from "@/server/billing";
import { itemStock, ledgersUnder } from "@/server/accounts";
import { today } from "@/server/core";

export const metadata = { title: "New bill" };

export default async function NewBillPage({ searchParams }: { searchParams: Promise<{ kind?: string; party?: string }> }) {
  const sp = await searchParams;
  const kind: BillKind = BILL_KINDS.includes(sp.kind as BillKind) ? (sp.kind as BillKind) : "sale";
  const isSale = kind === "sale" || kind === "sale_return";
  await requirePage(isSale ? "billing.sale" : "billing.purchase");
  const db = await getDb();
  const ledgers = (await ledgersUnder(db, isSale ? "Sundry Debtors" : "Sundry Creditors")).filter((l) => l.active && l.system !== "walkin");
  const parties = ledgers.map((l) => ({ id: l.id, name: l.name, stateCode: l.stateCode, gstin: l.gstin, mobile: l.mobile }));
  const items = (await itemStock(db))
    .filter((r) => r.item.active)
    .map((r) => ({ id: r.item.id, sku: r.item.sku, name: r.item.name, unit: r.item.unit, hsn: r.item.hsnCode, gst: r.item.gstRatePercent, sale: r.item.salePricePaise, purchase: r.item.purchasePricePaise, onHand: r.onHand }));
  const materials = isSale
    ? []
    : (await db.select().from(s.materials).where(eq(s.materials.active, true)).orderBy(asc(s.materials.name))).map((m) => ({ id: m.id, name: m.name, unit: m.unit, gst: m.gstRatePercent, cost: m.avgCostPaise }));
  const c = loadConfig();
  const defaultParty = sp.party ? (parties.find((p) => p.id === Number(sp.party)) ?? null) : null;

  return (
    <>
      <PageHeader
        title={`New ${BILL_LABEL[kind]}`}
        subtitle={isSale ? "Pick items, the customer and how they paid. Stock, ledgers and GST update on save." : "Enter the supplier's bill. Items and raw materials go into stock and the supplier balance updates."}
        actions={
          <Link href="/admin/billing" className="btn-secondary">
            Back to bills
          </Link>
        }
      />
      <BillForm
        kind={kind}
        action={saveBill}
        parties={parties}
        items={items}
        materials={materials}
        modes={c.paymentModes}
        states={stateOptions()}
        businessState={c.business.stateCode}
        today={today()}
        defaultParty={defaultParty}
      />
    </>
  );
}
