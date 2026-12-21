import type { DB } from "@/db";
import { schema } from "@/db";

export async function audit(
  db: Pick<DB, "insert">,
  userId: number | null,
  action: "create" | "update" | "delete" | "login" | "approve" | "move" | "dispatch",
  entity: string,
  entityId: string | number | null,
  before: unknown = null,
  after: unknown = null,
) {
  await db.insert(schema.auditLog).values({
    userId,
    action,
    entity,
    entityId: entityId == null ? null : String(entityId),
    before: before as object | null,
    after: after as object | null,
  });
}
