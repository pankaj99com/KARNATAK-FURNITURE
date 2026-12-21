import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { closeDb, getDb, schema as s } from "@/db";
import { brandId } from "@/lib/config";

/** CLI backup: writes every table to backups/backup-<brand>-<timestamp>.json (password hashes removed). */
async function main() {
  const db = await getDb();
  const out: Record<string, unknown[]> = {};
  for (const [name, table] of Object.entries(s)) {
    if (!(typeof table === "object" && table && Symbol.for("drizzle:IsDrizzleTable") in table)) continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = await db.select().from(table as any);
    out[name] = name === "users" ? rows.map((r) => ({ ...(r as object), passwordHash: undefined })) : rows;
  }
  const dir = path.join(process.cwd(), "backups");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `backup-${brandId()}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(file, JSON.stringify({ brand: brandId(), exportedAt: new Date().toISOString(), tables: out }));
  console.log(`Backup written to ${file}`);
  await closeDb();
  process.exit(0);
}

main().catch(async (e) => {
  console.error(e);
  await closeDb().catch(() => {});
  process.exit(1);
});
