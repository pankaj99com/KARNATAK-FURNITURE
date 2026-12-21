import { redirect } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { changePassword } from "@/server/actions/auth";

export const metadata = { title: "Change password" };

export default async function ChangePasswordPage() {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-md">
        <h1 className="mb-1 text-xl font-bold">Change password</h1>
        <p className="mb-4 text-sm text-slate-600">{u.mustChangePassword ? "Set your own password before continuing." : "Choose a new password."}</p>
        <ActionForm action={changePassword} submitLabel="Update password" submitClass="btn w-full" resetOnSuccess={false}>
          <Field label="Current password">
            <input name="current" type="password" autoComplete="current-password" required className="input" />
          </Field>
          <Field label="New password" hint="At least 10 characters">
            <input name="next" type="password" autoComplete="new-password" required minLength={10} className="input" />
          </Field>
          <Field label="Confirm new password">
            <input name="confirm" type="password" autoComplete="new-password" required className="input" />
          </Field>
        </ActionForm>
      </div>
    </main>
  );
}
