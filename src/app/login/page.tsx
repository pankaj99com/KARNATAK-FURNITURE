import Image from "next/image";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/ui";
import { getBrand } from "@/lib/config";
import { getCurrentUser, homeFor } from "@/lib/auth";
import { getLang } from "@/lib/lang";
import { login } from "@/server/actions/auth";
import { InstallApp } from "@/components/InstallApp";
import { LanguageSwitch } from "@/components/LanguageSwitch";

export const metadata = { title: "Sign in", manifest: "/app.webmanifest" };

const COPY = {
  en: { welcome: "Welcome back", sub: "Sign in to billing, orders, production and accounts.", points: ["Web billing with GST", "Tally-style accounts, updated automatically", "Orders, production and stock in one place"] },
  kn: { welcome: "ಮತ್ತೆ ಸ್ವಾಗತ", sub: "ಬಿಲ್ಲಿಂಗ್, ಆರ್ಡರ್, ಉತ್ಪಾದನೆ ಮತ್ತು ಲೆಕ್ಕಪತ್ರಕ್ಕೆ ಲಾಗಿನ್ ಮಾಡಿ.", points: ["GST ಸಹಿತ ವೆಬ್ ಬಿಲ್ಲಿಂಗ್", "ತಾನಾಗಿಯೇ ನವೀಕರಿಸುವ Tally ಮಾದರಿಯ ಲೆಕ್ಕಪತ್ರ", "ಆರ್ಡರ್, ಉತ್ಪಾದನೆ ಮತ್ತು ಸ್ಟಾಕ್ ಒಂದೇ ಕಡೆ"] },
};

export default async function LoginPage() {
  const u = await getCurrentUser();
  if (u) redirect(u.mustChangePassword ? "/change-password" : homeFor(u.role));
  const b = getBrand();
  const lang = await getLang();
  const c = COPY[lang];

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-brand-dark p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="absolute inset-0 opacity-[0.07] [background:repeating-linear-gradient(100deg,#fff_0_2px,transparent_2px_26px)]" />
        <div aria-hidden className="absolute -right-24 -bottom-24 h-96 w-96 rounded-full bg-accent/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <Image src={b.logo} alt="" width={52} height={52} unoptimized className="rounded-xl shadow-lg" />
          <div>
            <div className="text-xl font-bold">{b.name}</div>
            <div className="text-sm text-white/75">{b.legalName}</div>
          </div>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-4xl leading-tight font-bold">{b.tagline}</h2>
          <ul className="mt-8 space-y-3 text-[15px] text-white/90">
            {c.points.map((p) => (
              <li key={p} className="flex items-center gap-3">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-accent text-xs font-bold text-brand-dark">✓</span>
                {p}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative text-xs text-white/60">© {new Date().getFullYear()} {b.legalName}</div>
      </section>

      <section className="flex flex-col p-4 sm:p-8">
        <div className="flex justify-end">
          <LanguageSwitch />
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm">
            <InstallApp appName={b.name} />
            <div className="mb-6 flex flex-col items-center gap-3 text-center lg:hidden">
              <Image src={b.logo} alt={`${b.name} logo`} width={64} height={64} unoptimized className="rounded-xl shadow" />
              <div className="text-lg font-bold text-brand-dark">{b.name}</div>
            </div>
            <div className="card p-6 sm:p-8">
              <h1 className="text-2xl font-bold text-slate-900">{c.welcome}</h1>
              <p className="mt-1 mb-6 text-sm text-slate-600">{c.sub}</p>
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
        </div>
      </section>
    </main>
  );
}
