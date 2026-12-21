import { desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb, schema as s } from "@/db";
import { getBrand } from "@/lib/config";
import { roundRupee } from "@/lib/money";
import { money, num } from "@/components/ui";
import { AddReadyToCart } from "@/components/store/Configurator";
import { getPricingSettings } from "@/server/core";

export default async function ReadyPage() {
  const b = getBrand();
  if (!b.features.readyStockStore) notFound();
  const db = await getDb();
  const { settings } = await getPricingSettings(db);
  const gross = (price: number) => (settings.priceIncludesGst || !settings.gstEnabled ? price : price + roundRupee((price * settings.gstRatePercent) / 100));
  const items = await db.select().from(s.readyStock).where(eq(s.readyStock.status, "published")).orderBy(desc(s.readyStock.createdAt));
  return (
    <>
      <h1 className="mb-4 text-2xl font-bold">Ready to deliver</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((i) => (
          <div key={i.id} className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <div className="font-semibold">{i.name}</div>
            <div className="text-sm text-slate-600">{num(i.sqFt)} sq ft · ready now</div>
            <div className="text-xl font-bold text-brand-dark">
              {money(gross(i.finalPricePaise / 100))} {settings.gstEnabled && <span className="text-xs font-normal text-slate-500">incl. GST</span>}
            </div>
            <AddReadyToCart id={i.id} label={i.name} price={gross(i.finalPricePaise / 100)} />
          </div>
        ))}
        {!items.length && <p className="text-slate-500">Nothing in stock right now – order made-to-measure instead.</p>}
      </div>
    </>
  );
}
