import Image from "next/image";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/ui";
import { getBrand } from "@/lib/config";
import { getCurrentUser, homeFor } from "@/lib/auth";
import { login } from "@/server/actions/auth";
import { InstallApp } from "@/components/InstallApp";

export const metadata = { title: "Sign in", manifest: "/app.webmanifest" };

export default async function LoginPage() {
  const u = await getCurrentUser();
  if (u) redirect(u.mustChangePassword ? "/change-password" : homeFor(u.role));
  const b = getBrand();
  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-dark/5 p-4">
      <div className="w-full max-w-sm">
        <InstallApp appName={b.name} />
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-md">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <Image src={b.logo} alt={`${b.name} logo`} width={72} height={72} unoptimized />
          <h1 className="text-xl font-bold text-brand-dark">{b.name}</h1>
          <p className="text-sm text-slate-600">{b.tagline}</p>
        </div>
        <ActionForm action={login} submitLabel="Sign in" submitClass="btn w-full" resetOnSuccess={false}>
          <Field label="Email">
            <input name="email" type="email" autoComplete="username" required className="input" />
          </Field>
          <Field label="Password">
            <input name="password" type="password" autoComplete="current-password" required className="input" />
          </Field>
        </ActionForm>
      </div>
      </div>
    </main>
  );
}
