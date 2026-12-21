import "dotenv/config";
import path from "node:path";
import { closeDb, getDb } from "@/db";
import { seedBase } from "@/db/seed";

/** Applies migrations, then seeds the client's base data if the database is empty. Runs on every Vercel build. */
async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.VERCEL && !url) {
    console.warn("DATABASE_URL not set; skipping migrations.");
    return;
  }
  const db = await getDb();
  const migrationsFolder = path.join(process.cwd(), "drizzle");
  if (/^postgres(ql)?:\/\//.test(url)) {
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(db as never, { migrationsFolder });
  } else {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(db as never, { migrationsFolder });
  }
  console.log("Migrations applied.");
  await seedBase(db);
  await closeDb();
  process.exit(0);
}

main().catch(async (e) => {
  console.error(e);
  await closeDb().catch(() => {});
  process.exit(1);
});
