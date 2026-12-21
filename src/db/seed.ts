import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import type { DB } from "./index";
import * as s from "./schema";
import { loadConfig } from "@/lib/config";
import { toPaise } from "@/lib/money";

/** Seeds rates and settings from brand.config.json. Runs only when the database has no users. */
export async function seedBase(db: DB, log: (m: string) => void = console.log) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(s.users);
  if (n > 0) {
    log("Database already seeded; skipping base seed.");
    return false;
  }
  const c = loadConfig();

  await db.transaction(async (tx) => {
    const settings: [string, unknown][] = [
      ["pricing", { ...c.pricing, defaultOverheadPerSqFt: c.pricing.defaultOverheadPerSqFt }],
      ["tax", c.tax],
      ["salaryFloors", c.salaryFloors],
      ["alerts", c.alerts],
    ];
    for (const [key, value] of settings) {
      await tx.insert(s.settings).values({ key, value }).onConflictDoNothing();
      await tx.insert(s.priceRules).values({ key, value });
    }
    await tx.insert(s.labourStages).values(c.labourStages.map((l, i) => ({ id: l.id, name: l.name, ratePaise: toPaise(l.ratePerSqFt), sort: i })));
    await tx.insert(s.materials).values([
      ...c.materials.map((m) => ({
        id: m.id,
        name: m.name,
        unit: m.unit,
        kind: "board" as const,
        avgCostPaise: toPaise(m.costPerUnit),
        wastagePercent: m.wastagePercent,
        reorderLevel: m.reorderLevel,
        gstRatePercent: m.gstRatePercent,
        note: m.note ?? null,
      })),
      ...c.hardwareKits.map((k) => ({
        id: k.id,
        name: k.name,
        unit: "set",
        kind: "hardware" as const,
        avgCostPaise: toPaise(k.costPerItem),
        gstRatePercent: k.gstRatePercent,
        reorderLevel: 2,
      })),
    ]);
    await tx.insert(s.productTypes).values(
      c.productTypes.map((p) => ({
        id: p.id,
        name: p.name,
        sizeRule: p.sizeRule,
        complexity: p.complexity,
        minSqFt: p.minSqFt,
        leadTimeWeeks: p.leadTimeWeeks,
        hsnCode: p.hsnCode,
        stages: p.stages,
      })),
    );
    const bom = c.productTypes.filter((p) => p.hardwareKitId).map((p) => ({ productTypeId: p.id, materialId: p.hardwareKitId!, basis: "perItem" as const, quantity: 1 }));
    if (bom.length) await tx.insert(s.bomLines).values(bom);
    const assets = c.fixedAssets.filter((a) => a.cost > 0);
    if (assets.length)
      await tx.insert(s.fixedAssets).values(
        assets.map((a) => ({ name: a.name, costPaise: toPaise(a.cost), salvagePaise: toPaise(a.salvageValue), usefulLifeMonths: a.usefulLifeMonths, purchaseDate: a.purchaseDate })),
      );

    const email = (process.env.ADMIN_EMAIL || c.business.email).toLowerCase();
    const provided = process.env.ADMIN_PASSWORD;
    const password = provided || crypto.randomBytes(9).toString("base64url");
    await tx.insert(s.users).values({ name: "Owner", email, passwordHash: await bcrypt.hash(password, 10), role: "admin", mustChangePassword: true });
    log(`Admin user: ${email}`);
    if (!provided) log(`Temporary password (shown once, change at first login): ${password}`);
  });
  log(`Seeded rates and settings for "${c.business.name}".`);
  return true;
}
