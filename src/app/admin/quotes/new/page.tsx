import { desc, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { getBrand } from "@/lib/config";
import { Card, Notice, PageHeader, Select } from "@/components/ui";
import { QuoteBuilder } from "@/components/QuoteBuilder";
import { lookups } from "@/server/lookups";

export const metadata = { title: "New quote" };

export default async function NewQuotePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePage("sales.manage");
  const sp = await searchParams;
  const db = await getDb();
  const L = await lookups();
  const b = getBrand();
  const customerId = Number(sp.customerId);
  const [customer] = customerId ? await db.select().from(s.customers).where(eq(s.customers.id, customerId)) : [];
  let initial: Record<string, string> = { productTypeId: sp.productTypeId ?? "" };
  if (sp.reviseOf) {
    const [old] = await db.select().from(s.quotes).where(eq(s.quotes.id, Number(sp.reviseOf)));
    if (old)
      initial = {
        productTypeId: old.productTypeId,
        materialId: old.materialId,
        width: String(old.width),
        height: String(old.height),
        sides: String(old.sides),
        qty: String(old.qty),
        discountPercent: String(old.discountPercent),
        deliveryCharge: String((old.breakdown as { deliveryCharge?: number }).deliveryCharge ?? 0),
        installationCharge: String((old.breakdown as { installationCharge?: number }).installationCharge ?? 0),
        finishNote: old.finishNote,
      };
  }
  if (!initial.productTypeId) delete initial.productTypeId;

  if (!customer) {
    const customers = await db.select().from(s.customers).orderBy(desc(s.customers.createdAt)).limit(200);
    return (
      <>
        <PageHeader title="New quote" />
        <Card title="Choose the customer">
          {customers.length === 0 ? (
            <Notice>Create an enquiry first – it creates the customer.</Notice>
          ) : (
            <form className="flex flex-wrap items-end gap-2">
              <Select name="customerId" options={customers.map((c) => ({ value: c.id, label: `${c.name} (${c.mobile.slice(-4)})` }))} />
              <button className="btn">Continue</button>
            </form>
          )}
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title={sp.reviseOf ? "Revise quote" : "New quote"} subtitle="Prices come from the Price master and this month's overhead rate" />
      <QuoteBuilder
        productTypes={L.productTypes.map((p) => ({ id: p.id, name: p.name, minSqFt: p.minSqFt, sizeRule: p.sizeRule }))}
        materials={L.boards.map((m) => ({ id: m.id, name: m.name }))}
        customer={{ id: customer.id, name: customer.name, stateCode: customer.stateCode }}
        enquiryId={sp.enquiryId ? Number(sp.enquiryId) : undefined}
        reviseOf={sp.reviseOf ? Number(sp.reviseOf) : undefined}
        initial={initial}
        fmt={{ numberLocale: b.numberLocale, currencySymbol: b.currencySymbol }}
        areaUnit={b.areaUnit}
      />
    </>
  );
}
