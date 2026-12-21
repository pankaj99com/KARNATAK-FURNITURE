import "server-only";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { isRedirectError } from "next/dist/client/components/redirect-error";

export type ActionState = { ok: boolean; error?: string; message?: string; at: number; data?: unknown } | null;

/** Runs a server action body, converting thrown errors (Zod, Forbidden, business rules) into a form message. */
export async function run(fn: () => Promise<string | void | { message: string; data?: unknown }>, revalidate: string | string[] = []): Promise<ActionState> {
  try {
    const r = await fn();
    for (const p of Array.isArray(revalidate) ? revalidate : [revalidate]) revalidatePath(p);
    if (r && typeof r === "object") return { ok: true, message: r.message, data: r.data, at: Date.now() };
    return { ok: true, message: r || "Saved", at: Date.now() };
  } catch (e) {
    if (isRedirectError(e)) throw e;
    if (e instanceof z.ZodError) {
      const first = e.issues[0];
      return { ok: false, error: `${first.path.join(".") || "Input"}: ${first.message}`, at: Date.now() };
    }
    const msg = e instanceof Error ? e.message : "Something went wrong";
    if (process.env.NODE_ENV !== "production" || !(e instanceof Error)) console.error(e);
    return { ok: false, error: msg, at: Date.now() };
  }
}

/** FormData → plain object (empty strings become undefined). */
export function form(fd: FormData) {
  const o: Record<string, string | undefined> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") o[k] = v.trim() === "" ? undefined : v.trim();
  return o;
}

export const zNum = z.coerce.number().finite();
export const zPos = z.coerce.number().finite().positive();
export const zNonNeg = z.coerce.number().finite().min(0);
export const zId = z.coerce.number().int().positive();
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use a valid date");
