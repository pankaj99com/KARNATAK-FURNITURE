import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { getBrand } from "@/lib/config";
import { storeRatePerSqFt } from "@/lib/calc/pricing";
import { money } from "@/components/ui";
import { costInputs, getOverheadRate, getPricingSettings, thisMonth } from "@/server/core";

export default async function StoreHome() {
  const b = getBrand();
  const db = await getDb();
  const products = await db
    .select()
    .from(s.productTypes)
    .where(and(eq(s.productTypes.active, true), eq(s.productTypes.showOnStore, true)));
  const boards = await db
    .select()
    .from(s.materials)
    .where(and(eq(s.materials.active, true), eq(s.materials.kind, "board")));
  const oh = await getOverheadRate(db, thisMonth());
  const { settings } = await getPricingSettings(db);
  const cards = await Promise.all(
    products.map(async (p) => {
      const rates = await Promise.all(
        boards.map(async (m) => {
          const ci = await costInputs(db, p.id, m.id);
          return storeRatePerSqFt(ci.materialPerSqFt + ci.labourPerSqFt + oh.rate, settings);
        }),
      );
      return { p, from: rates.length ? Math.min(...rates) : null };
    }),
  );

  return (
    <>
      <section className="mb-8 rounded-xl bg-brand p-6 text-white">
        <h1 className="text-2xl font-bold sm:text-3xl">{b.tagline || b.name}</h1>
        <p className="mt-2 max-w-2xl text-white/90">Made in our own workshop. Enter your size and see the exact price instantly — you pay only for the square feet you need.</p>
      </section>
      <h2 className="mb-3 text-xl font-bold">Made to order</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(({ p, from }) => (
          <Link key={p.id} href={`/products/${p.id}`} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm hover:border-brand">
            <div className="text-lg font-semibold">{p.name}</div>
            {p.description && <p className="mt-1 text-sm text-slate-600">{p.description}</p>}
            <div className="mt-3 text-sm text-slate-600">
              from <span className="text-lg font-bold text-brand-dark">{from ? money(from) : "-"}</span> / sq ft
            </div>
            <div className="text-xs text-slate-500">Delivery in {p.leadTimeWeeks} weeks</div>
          </Link>
        ))}
        {!cards.length && <p className="text-slate-500">Products are coming soon.</p>}
      </div>
    </>
  );
}
