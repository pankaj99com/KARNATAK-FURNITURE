import "server-only";
import { asc, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { loadConfig } from "@/lib/config";

export async function lookups() {
  const db = await getDb();
  const [productTypes, materials, stages, workers] = await Promise.all([
    db.select().from(s.productTypes).where(eq(s.productTypes.active, true)).orderBy(asc(s.productTypes.name)),
    db.select().from(s.materials).where(eq(s.materials.active, true)).orderBy(asc(s.materials.name)),
    db.select().from(s.labourStages).orderBy(asc(s.labourStages.sort)),
    db.select().from(s.workers).where(eq(s.workers.active, true)).orderBy(asc(s.workers.name)),
  ]);
  const c = loadConfig();
  return {
    productTypes,
    materials,
    boards: materials.filter((m) => m.kind === "board"),
    stages,
    workers,
    stageName: (id: string | null) =>
      !id ? "-" : id === "qc" ? "QC" : id === "dispatch" ? "Ready / dispatch" : (stages.find((x) => x.id === id)?.name ?? id),
    paymentModes: c.paymentModes.map((m) => ({ value: m, label: m })),
    expenseCategories: c.expenseCategories,
    staffRoles: c.staffRoles,
  };
}
