import { NextResponse } from "next/server";
import { getDb, schema as s } from "@/db";
import { requireAction, ForbiddenError } from "@/lib/auth";
import { brandId } from "@/lib/config";
import { audit } from "@/lib/audit";

/** Admin-only JSON export of every table (password hashes excluded). */
export async function GET() {
  let user;
  try {
    user = await requireAction("users.manage");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof ForbiddenError ? 403 : 401 });
  }
  const db = await getDb();
  const tables = Object.entries(s).filter(([, t]) => typeof t === "object" && t && Symbol.for("drizzle:IsDrizzleTable") in (t as object));
  const out: Record<string, unknown[]> = {};
  for (const [name, table] of tables) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = await db.select().from(table as any);
    out[name] = name === "users" ? rows.map((r) => ({ ...(r as object), passwordHash: undefined })) : rows;
  }
  await audit(db, user.id, "create", "backup", null);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  return new NextResponse(JSON.stringify({ brand: brandId(), exportedAt: new Date().toISOString(), tables: out }), {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="backup-${brandId()}-${stamp}.json"`, "Cache-Control": "no-store" },
  });
}
