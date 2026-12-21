import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { getDb, schema as s } from "@/db";
import { getBrand, loadConfig } from "@/lib/config";
import { Configurator } from "@/components/store/Configurator";

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await getDb();
  const [p] = await db
    .select()
    .from(s.productTypes)
    .where(and(eq(s.productTypes.id, id), eq(s.productTypes.active, true), eq(s.productTypes.showOnStore, true)));
  if (!p) notFound();
  const boards = await db
    .select()
    .from(s.materials)
    .where(and(eq(s.materials.active, true), eq(s.materials.kind, "board")));
  const b = getBrand();
  const tax = loadConfig().tax;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <h1 className="text-2xl font-bold">{p.name}</h1>
        {p.description && <p className="mt-2 text-slate-700">{p.description}</p>}
        <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>Made to your exact size in our workshop</li>
          <li>Price is per square foot of {p.sizeRule}</li>
          <li>Delivery in {p.leadTimeWeeks} weeks after confirmation</li>
          <li>We confirm measurements with you before production starts</li>
        </ul>
      </div>
      <Configurator
        productType={{ id: p.id, name: p.name, minSqFt: p.minSqFt, sizeRule: p.sizeRule }}
        materials={boards.map((m) => ({ id: m.id, name: m.name }))}
        fmt={{ numberLocale: b.numberLocale, currencySymbol: b.currencySymbol }}
        gstNote={tax.priceIncludesGst ? "incl. GST" : "GST"}
      />
    </div>
  );
}
