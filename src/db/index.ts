import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
export { schema };

type Conn = { db: DB; close: () => Promise<void> };
const g = globalThis as unknown as { __conn?: Promise<Conn> };

/**
 * DATABASE_URL = postgres://... → Postgres (Neon/Supabase/any) via postgres-js.
 * Unset or "pglite:<dir>" → embedded PGlite for local development and tests.
 */
export async function getDb(): Promise<DB> {
  if (!g.__conn) g.__conn = connect();
  return (await g.__conn).db;
}

/** Flushes and closes the connection. Scripts must call this before exiting, or PGlite may lose writes. */
export async function closeDb() {
  if (!g.__conn) return;
  const c = await g.__conn;
  g.__conn = undefined;
  await c.close();
}

async function connect(): Promise<Conn> {
  const url = process.env.DATABASE_URL ?? "";
  if (/^postgres(ql)?:\/\//.test(url)) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const client = postgres(url, { max: Number(process.env.DB_POOL_MAX ?? 3), prepare: false });
    return { db: drizzle(client, { schema }) as unknown as DB, close: () => client.end() };
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL must be a postgres:// URL on Vercel.");
  const dir = url.startsWith("pglite:") ? url.slice(7) : "./.data/pglite";
  const fs = await import("node:fs");
  fs.mkdirSync(dir, { recursive: true });
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite(dir);
  // Local only: flush the embedded database when the dev server is stopped (Ctrl+C).
  for (const sig of ["SIGINT", "SIGTERM"] as const)
    process.once(sig, () => {
      client.close().finally(() => process.exit(0));
    });
  return { db: drizzle(client, { schema }) as unknown as DB, close: () => client.close() };
}
