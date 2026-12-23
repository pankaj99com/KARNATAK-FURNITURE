import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requireAction, ForbiddenError } from "@/lib/auth";

const csv = (rows: (string | number)[][]) =>
  "\uFEFF" + rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(",")).join("\r\n") + "\r\n";

/** Fill-in templates for the uploads on Accounts → Import. "opening-balances" lists every ledger already in the app. */
export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  try {
    await requireAction("accounts.import");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof ForbiddenError ? 403 : 401 });
  }
  const { name } = await params;
  const db = await getDb();
  let body: string;
  if (name === "opening-balances.csv") {
    const groups = new Map((await db.select().from(s.accountGroups)).map((g) => [g.id, g.name]));
    const leds = await db.select().from(s.ledgers).orderBy(asc(s.ledgers.groupId), asc(s.ledgers.name));
    body = csv([
      ["Ledger", "Group", "Debit", "Credit"],
      ...leds.map((l) => [l.name, groups.get(l.groupId) ?? "", l.openingPaise > 0 ? l.openingPaise / 100 : "", l.openingPaise < 0 ? -l.openingPaise / 100 : ""]),
    ]);
  } else if (name === "stock.csv") {
    const items = await db.select().from(s.items).orderBy(asc(s.items.name));
    const mats = await db.select().from(s.materials).orderBy(asc(s.materials.name));
    const io = new Map((await db.select().from(s.itemMovements).where(eq(s.itemMovements.type, "opening"))).map((m) => [m.itemId, m]));
    const mo = new Map((await db.select().from(s.stockMovements).where(eq(s.stockMovements.type, "opening"))).map((m) => [m.materialId, m]));
    body = csv([
      ["Type", "SKU", "Name", "Category", "Unit", "HSN", "GST %", "Sale rate", "Purchase rate", "Opening qty", "Opening rate"],
      ...mats.map((m) => ["material", "", m.name, "", m.unit, "", m.gstRatePercent, "", "", mo.get(m.id)?.quantity ?? "", (mo.get(m.id)?.unitCostPaise ?? m.avgCostPaise) / 100 || ""]),
      ...items.map((i) => [
        "item",
        i.sku,
        i.name,
        i.category,
        i.unit,
        i.hsnCode,
        i.gstRatePercent,
        i.salePricePaise / 100,
        i.purchasePricePaise / 100,
        io.get(i.id)?.quantity ?? "",
        (io.get(i.id)?.unitCostPaise ?? i.avgCostPaise) / 100 || "",
      ]),
      ...(items.length ? [] : [["item", "SOFA-3S", "3 Seater Sofa (example - delete this row)", "Sofas", "pcs", "9401", 18, 25000, 16000, 2, 16000]]),
    ]);
  } else return NextResponse.json({ error: "Unknown template" }, { status: 404 });
  return new NextResponse(body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
