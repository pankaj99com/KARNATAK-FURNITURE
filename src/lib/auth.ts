import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { SESSION_COOKIE, verifySession } from "./session";
import { can, type Permission, type Role } from "./permissions";
import { ForbiddenError, type CurrentUser } from "./errors";

export { ForbiddenError, type CurrentUser };

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const jar = await cookies();
  const claims = await verifySession(jar.get(SESSION_COOKIE)?.value);
  if (!claims) return null;
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, claims.uid));
  if (!u || !u.active || u.sessionVersion !== claims.v) return null;
  return { id: u.id, name: u.name, email: u.email, role: u.role, stageIds: u.stageIds, workerId: u.workerId, mustChangePassword: u.mustChangePassword };
});

/** For pages: redirects to login, or to the user's home when the permission is missing. */
export async function requirePage(p?: Permission): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  if (u.mustChangePassword) redirect("/change-password");
  if (p && !can(u.role, p)) redirect(homeFor(u.role) + "?denied=1");
  return u;
}

/** For server actions and route handlers: throws ForbiddenError. */
export async function requireAction(p?: Permission): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) throw new ForbiddenError("Please sign in again.");
  if (u.mustChangePassword) throw new ForbiddenError("Change your password before continuing.");
  if (p && !can(u.role, p)) throw new ForbiddenError();
  return u;
}

export function homeFor(role: Role) {
  switch (role) {
    case "admin":
      return "/admin";
    case "accounts":
      return "/admin/accounts";
    case "cashier":
      return "/admin/billing";
    case "sales":
      return "/admin/enquiries";
    case "store":
      return "/admin/materials";
    case "supervisor":
    case "worker":
      return "/admin/production";
  }
}
