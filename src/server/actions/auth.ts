"use server";

import bcrypt from "bcryptjs";
import { and, eq, gte, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema as s } from "@/db";
import { audit } from "@/lib/audit";
import { getCurrentUser, homeFor } from "@/lib/auth";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from "@/lib/session";
import { form, run, type ActionState } from "../action";

const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60 * 1000;

async function setSessionCookie(uid: number, v: number) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, await signSession({ uid, v }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function login(_: ActionState, fd: FormData): Promise<ActionState> {
  const f = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(form(fd));
  if (!f.success) return { ok: false, error: "Enter your email and password.", at: Date.now() };
  const email = f.data.email.toLowerCase();
  const db = await getDb();
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(s.loginAttempts)
    .where(and(eq(s.loginAttempts.email, email), eq(s.loginAttempts.success, false), gte(s.loginAttempts.at, new Date(Date.now() - WINDOW_MS))));
  if (n >= MAX_FAILS) return { ok: false, error: "Too many failed attempts. Try again in 15 minutes.", at: Date.now() };
  const [u] = await db.select().from(s.users).where(eq(s.users.email, email));
  const ok = !!u && u.active && (await bcrypt.compare(f.data.password, u.passwordHash));
  await db.insert(s.loginAttempts).values({ email, success: ok });
  if (!ok) return { ok: false, error: "Wrong email or password.", at: Date.now() };
  await setSessionCookie(u.id, u.sessionVersion);
  await audit(db, u.id, "login", "user", u.id);
  redirect(u.mustChangePassword ? "/change-password" : homeFor(u.role));
}

export async function logout() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}

export async function changePassword(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  let home = "/admin";
  const res = await run(async () => {
    const f = z
      .object({ current: z.string().min(1), next: z.string().min(10, "at least 10 characters"), confirm: z.string() })
      .refine((x) => x.next === x.confirm, { message: "passwords do not match", path: ["confirm"] })
      .parse(form(fd));
    const db = await getDb();
    const [row] = await db.select().from(s.users).where(eq(s.users.id, u.id));
    if (!(await bcrypt.compare(f.current, row.passwordHash))) throw new Error("Current password is wrong");
    const v = row.sessionVersion + 1;
    await db
      .update(s.users)
      .set({ passwordHash: await bcrypt.hash(f.next, 10), mustChangePassword: false, sessionVersion: v })
      .where(eq(s.users.id, u.id));
    await setSessionCookie(u.id, v);
    await audit(db, u.id, "update", "user", u.id, null, { passwordChanged: true });
    home = homeFor(row.role);
  });
  if (res?.ok) redirect(home);
  return res;
}
