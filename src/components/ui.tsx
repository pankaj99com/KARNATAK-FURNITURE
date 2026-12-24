import Link from "next/link";
import { getBrand } from "@/lib/config";
import { getT } from "@/lib/lang";
import { formatMoney, formatNumber } from "@/lib/money";

export function money(rupees: number, decimals = 0) {
  const b = getBrand();
  return formatMoney(rupees, b, decimals);
}
export function paise(p: number, decimals = 0) {
  return money(p / 100, decimals);
}
export function num(n: number, decimals = 1) {
  return formatNumber(n, getBrand().numberLocale, decimals);
}
export function sqft(n: number) {
  return `${num(n, 1)} ${getBrand().areaUnit}`;
}
export function maskMobile(m: string | null | undefined) {
  if (!m) return "-";
  const d = m.replace(/\D/g, "");
  if (d.length < 6) return "xxxx";
  return `${d.slice(-10, -8)}xxxx${d.slice(-4)}`;
}
export function dateStr(d: Date | string | null | undefined) {
  if (!d) return "-";
  const dt = typeof d === "string" ? new Date(d.length === 10 ? `${d}T00:00:00` : d) : d;
  return new Intl.DateTimeFormat(getBrand().numberLocale, { day: "2-digit", month: "short", year: "numeric", timeZone: getBrand().timezone }).format(dt);
}

const tr = async (v: React.ReactNode) => (typeof v === "string" ? (await getT())(v) : v);

export async function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  const t = await getT();
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">{t(title)}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-[15px] text-slate-600">{t(subtitle)}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export async function Card({ title, children, className = "", actions }: { title?: string; children: React.ReactNode; className?: string; actions?: React.ReactNode }) {
  const t = await getT();
  return (
    <section className={`card p-4 sm:p-5 ${className}`}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && (
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <span aria-hidden className="h-4 w-1 rounded-full bg-accent" />
              {t(title)}
            </h2>
          )}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export async function Kpi({ label, value, hint, tone = "default" }: { label: string; value: string; hint?: string; tone?: "default" | "good" | "bad" }) {
  const t = await getT();
  const color = tone === "good" ? "text-emerald-800" : tone === "bad" ? "text-red-700" : "text-slate-900";
  const bar = tone === "good" ? "bg-emerald-600" : tone === "bad" ? "bg-red-600" : "bg-accent";
  return (
    <div className="card relative overflow-hidden p-4">
      <span aria-hidden className={`absolute inset-x-0 top-0 h-1 ${bar}`} />
      <div className="text-xs font-semibold tracking-wide text-slate-600 uppercase">{t(label)}</div>
      <div className={`mt-1.5 text-2xl font-bold tabular-nums ${color}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-600">{t(hint)}</div>}
    </div>
  );
}

const PILL: Record<string, string> = {
  new: "bg-sky-100 text-sky-900 ring-sky-300",
  contacted: "bg-indigo-100 text-indigo-900 ring-indigo-300",
  quoted: "bg-amber-100 text-amber-900 ring-amber-300",
  converted: "bg-emerald-100 text-emerald-900 ring-emerald-300",
  lost: "bg-slate-200 text-slate-800 ring-slate-300",
  draft: "bg-slate-100 text-slate-800 ring-slate-300",
  sent: "bg-sky-100 text-sky-900 ring-sky-300",
  accepted: "bg-emerald-100 text-emerald-900 ring-emerald-300",
  rejected: "bg-red-100 text-red-900 ring-red-300",
  expired: "bg-slate-200 text-slate-800 ring-slate-300",
  superseded: "bg-slate-200 text-slate-700 ring-slate-300",
  pending: "bg-amber-100 text-amber-900 ring-amber-300",
  open: "bg-sky-100 text-sky-900 ring-sky-300",
  in_production: "bg-indigo-100 text-indigo-900 ring-indigo-300",
  ready: "bg-emerald-100 text-emerald-900 ring-emerald-300",
  dispatched: "bg-slate-200 text-slate-800 ring-slate-300",
  cancelled: "bg-red-100 text-red-900 ring-red-300",
  in_stock: "bg-sky-100 text-sky-900 ring-sky-300",
  published: "bg-emerald-100 text-emerald-900 ring-emerald-300",
  reserved: "bg-amber-100 text-amber-900 ring-amber-300",
  sold: "bg-slate-200 text-slate-800 ring-slate-300",
  warning: "bg-red-100 text-red-900 ring-red-300",
  ok: "bg-emerald-100 text-emerald-900 ring-emerald-300",
};

export async function Pill({ status, label }: { status: string; label?: string }) {
  const t = await getT();
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset ${PILL[status] ?? "bg-slate-100 text-slate-800 ring-slate-300"}`}>
      {t(label ?? status.replace(/_/g, " "))}
    </span>
  );
}

export async function Table({ head, children, empty = "Nothing here yet." }: { head: React.ReactNode[]; children: React.ReactNode; empty?: string }) {
  const t = await getT();
  const rows = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  const heads = await Promise.all(head.map(tr));
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-100">
          <tr>
            {heads.map((h, i) => (
              <th key={i} scope="col" className="px-3 py-2.5 text-left text-xs font-bold tracking-wide whitespace-nowrap text-slate-700 uppercase">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-slate-800 [&>tr:hover]:bg-amber-50/60 [&>tr:nth-child(even)]:bg-slate-50/70">
          {rows.length ? (
            children
          ) : (
            <tr>
              <td colSpan={head.length} className="px-3 py-10 text-center text-slate-600">
                {t(empty)}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Td({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <td className={`px-3 py-2.5 align-top whitespace-nowrap ${className}`}>{children}</td>;
}

export async function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  const t = await getT();
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block font-semibold text-slate-800">{t(label)}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-600">{t(hint)}</span>}
    </label>
  );
}

export async function Select({
  name,
  options,
  defaultValue,
  required,
  id,
  label,
}: {
  name: string;
  options: { value: string | number; label: string }[];
  defaultValue?: string | number;
  required?: boolean;
  id?: string;
  label?: string;
}) {
  const t = await getT();
  return (
    <select id={id} name={name} defaultValue={defaultValue} required={required} aria-label={label ? t(label) : undefined} className="input">
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {t(o.label)}
        </option>
      ))}
    </select>
  );
}

export async function MonthPicker({ month, base }: { month: string; base: string }) {
  const t = await getT();
  return (
    <form action={base} className="flex items-end gap-2">
      <Field label="Month">
        <input type="month" name="month" defaultValue={month} className="input" />
      </Field>
      <button className="btn-secondary">{t("Show")}</button>
    </form>
  );
}

export async function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error"; children: React.ReactNode }) {
  const c = tone === "error" ? "border-red-300 bg-red-50 text-red-900" : tone === "warn" ? "border-amber-300 bg-amber-50 text-amber-950" : "border-sky-200 bg-sky-50 text-sky-950";
  return <div className={`rounded-lg border px-3 py-2.5 text-sm ${c}`}>{await tr(children)}</div>;
}

export function A({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="link">
      {children}
    </Link>
  );
}
