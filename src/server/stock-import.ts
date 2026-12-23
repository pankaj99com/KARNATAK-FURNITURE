/**
 * Stock items and opening stock from Tally's Stock Summary (item-wise), Tally stock-item masters converted to Excel,
 * or our CSV template. Names that match a raw material go to Materials; everything else becomes a trading item.
 * Re-uploading replaces each item's opening stock instead of adding to it.
 */
import { and, eq } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import { locateColumns, norm, parseAmount, unitOf, type ColumnSpec, type Sheet } from "@/lib/table";

export type StockSummary = {
  sheet: string;
  itemsCreated: number;
  itemsUpdated: number;
  materialsUpdated: number;
  openingValue: number;
  skipped: string[];
  sample: { name: string; qty: number; rate: number; kind: "item" | "material" }[];
};

type Key = "name" | "sku" | "category" | "unit" | "hsn" | "gst" | "sale" | "purchase" | "qty" | "rate" | "value" | "type";
const SPEC: ColumnSpec<Key> = [
  { key: "sku", match: (l) => /^(sku|code|itemcode|partno|partnumber|alias)$/.test(l) || l.endsWith("partno") },
  { key: "sale", match: (l) => /salerate|saleprice|sellingrate|sellingprice|^mrp$|standardprice/.test(l) },
  { key: "purchase", match: (l) => /purchaserate|purchaseprice|costprice|standardcost/.test(l) },
  { key: "hsn", match: (l) => l.includes("hsn") },
  { key: "gst", match: (l) => /^(gst|gstrate|gstpercent|taxrate|gstratepercent)$/.test(l) || l.endsWith("gstrate") },
  { key: "type", match: (l) => l === "type" || l === "kind" },
  { key: "name", match: (l) => /particulars|itemname|stockitemname|dspdispname/.test(l) || l === "name" || l === "item" || l === "stockitem" },
  { key: "category", match: (l) => /^(category|group|stockgroup|under|parent)$/.test(l) || l.endsWith("parent") },
  { key: "unit", match: (l) => /^(unit|uom|units)$/.test(l) || l.endsWith("baseunits") },
  { key: "qty", match: (l) => /quantity|^qty|openingqty|closingqty|clqty|openingbalance$/.test(l) },
  { key: "rate", match: (l) => /rate$|openingrate|clrate/.test(l) },
  { key: "value", match: (l) => /value|amount|clamta?$/.test(l) },
];

class Rollback extends Error {}

/** Tally joins dated history with " | "; for rates take the highest (IGST = full rate). */
const lastNum = (v: unknown) => {
  const parts = String(v ?? "")
    .split(" | ")
    .map((p) => parseAmount(p)?.n)
    .filter((n): n is number => n != null);
  return parts.length ? Math.max(...parts) : null;
};

function skuFrom(name: string, taken: Set<string>) {
  const base =
    name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24) || "ITEM";
  let sku = base;
  for (let i = 2; taken.has(sku); i++) sku = `${base}-${i}`;
  taken.add(sku);
  return sku;
}

export async function importStock(db: DB, sheets: Sheet[], opts: { date: string; preview: boolean }): Promise<StockSummary> {
  let found: { sheet: Sheet; cols: Partial<Record<Key, number>>; dataStart: number } | null = null;
  for (const sheet of sheets) {
    const hit = locateColumns(sheet.rows, SPEC, ["name", "qty"]) ?? locateColumns(sheet.rows, SPEC, ["name", "sale"]);
    if (hit) {
      found = { sheet, ...hit };
      break;
    }
  }
  if (!found) throw new Error('Could not find the columns. The file needs an item name column ("Particulars" or "Name") and a Quantity column (or a Sale rate column for an item list without stock).');
  const { sheet, cols, dataStart } = found;
  const cell = (r: (string | null)[], k: Key) => (cols[k] == null ? null : r[cols[k]!]);
  const out: StockSummary = { sheet: sheet.name, itemsCreated: 0, itemsUpdated: 0, materialsUpdated: 0, openingValue: 0, skipped: [], sample: [] };

  try {
    await db.transaction(async (tx) => {
      const items = await tx.select().from(s.items);
      const itemByName = new Map(items.map((i) => [norm(i.name), i]));
      const itemBySku = new Map(items.map((i) => [i.sku.toUpperCase(), i]));
      const skus = new Set(items.map((i) => i.sku.toUpperCase()));
      const mats = await tx.select().from(s.materials);
      const matByKey = new Map(mats.flatMap((m) => [[norm(m.name), m] as const, [norm(m.id), m] as const]));

      for (const r of sheet.rows.slice(dataStart)) {
        const name = String(cell(r, "name") ?? "").trim();
        const key = norm(name);
        if (!key || /^(grandtotal|total)$/.test(key)) continue;
        const qtyRaw = cell(r, "qty");
        const qtySigned = parseAmount(qtyRaw)?.n ?? 0;
        if (qtySigned < 0) {
          out.skipped.push(`${name}: negative quantity (${qtyRaw}) – correct it in Tally`);
          continue;
        }
        const qty = qtySigned;
        const value = Math.abs(parseAmount(cell(r, "value"))?.n ?? 0);
        const rate = Math.abs(lastNum(cell(r, "rate")) ?? 0) || (qty > 0 && value > 0 ? value / qty : 0);
        const unit = String(cell(r, "unit") ?? "").trim() || unitOf(qtyRaw) || "pcs";
        const typeText = norm(cell(r, "type"));
        const mat = typeText === "item" ? undefined : matByKey.get(key);
        if (typeText === "material" && !mat) {
          out.skipped.push(`${name}: no raw material with this name (add it in Price master first)`);
          continue;
        }
        if (qty > 0 && rate <= 0) {
          out.skipped.push(`${name}: quantity without a rate or value`);
          continue;
        }
        const costPaise = Math.round(rate * 100);
        const valuePaise = Math.round(qty * costPaise);
        if (mat) {
          await tx.delete(s.stockMovements).where(and(eq(s.stockMovements.materialId, mat.id), eq(s.stockMovements.type, "opening")));
          if (qty > 0)
            await tx.insert(s.stockMovements).values({ materialId: mat.id, type: "opening", quantity: qty, unitCostPaise: costPaise, valuePaise, date: opts.date, note: "Opening stock (upload)" });
          if (costPaise > 0) await tx.update(s.materials).set({ avgCostPaise: costPaise }).where(eq(s.materials.id, mat.id));
          out.materialsUpdated++;
          out.openingValue += valuePaise;
          if (out.sample.length < 8) out.sample.push({ name: mat.name, qty, rate, kind: "material" });
          continue;
        }
        const skuIn = String(cell(r, "sku") ?? "").trim().toUpperCase();
        let item = (skuIn && itemBySku.get(skuIn)) || itemByName.get(key);
        const salePrice = parseAmount(cell(r, "sale"))?.n;
        const purchasePrice = parseAmount(cell(r, "purchase"))?.n;
        const gst = lastNum(cell(r, "gst"));
        const patch = {
          name,
          unit,
          ...(cell(r, "category") ? { category: String(cell(r, "category")).split(" | ").pop()!.trim() } : {}),
          ...(cell(r, "hsn") ? { hsnCode: String(cell(r, "hsn")).split(" | ").pop()!.trim() } : {}),
          ...(gst != null ? { gstRatePercent: gst } : {}),
          ...(salePrice != null ? { salePricePaise: Math.round(Math.abs(salePrice) * 100) } : {}),
          ...(purchasePrice != null ? { purchasePricePaise: Math.round(Math.abs(purchasePrice) * 100) } : costPaise ? { purchasePricePaise: costPaise } : {}),
          ...(costPaise ? { avgCostPaise: costPaise } : {}),
        };
        if (item) {
          await tx.update(s.items).set(patch).where(eq(s.items.id, item.id));
          out.itemsUpdated++;
        } else {
          const sku = skuIn && !skus.has(skuIn) ? skuIn : skuFrom(name, skus);
          skus.add(sku);
          [item] = await tx
            .insert(s.items)
            .values({ sku, ...patch })
            .returning();
          itemByName.set(key, item);
          itemBySku.set(sku, item);
          out.itemsCreated++;
        }
        await tx.delete(s.itemMovements).where(and(eq(s.itemMovements.itemId, item.id), eq(s.itemMovements.type, "opening")));
        if (qty > 0)
          await tx.insert(s.itemMovements).values({ itemId: item.id, type: "opening", quantity: qty, unitCostPaise: costPaise, valuePaise, date: opts.date, note: "Opening stock (upload)" });
        out.openingValue += valuePaise;
        if (out.sample.length < 8) out.sample.push({ name, qty, rate, kind: "item" });
      }
      if (opts.preview) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return out;
}
