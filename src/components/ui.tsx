import Link from "next/link";
import { getBrand } from "@/lib/config";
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

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="text-sm text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, children, className = "", actions }: { title?: string; children: React.ReactNode; className?: string; actions?: React.ReactNode }) {
  return (
    <section className={`rounded-lg border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-semibold text-slate-800">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, hint, tone = "default" }: { label: string; value: string; hint?: string; tone?: "default" | "good" | "bad" }) {
  const color = tone === "good" ? "text-emerald-700" : tone === "bad" ? "text-red-700" : "text-slate-900";
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${color}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

const PILL: Record<string, string> = {
  new: "bg-sky-100 text-sky-800",
  contacted: "bg-indigo-100 text-indigo-800",
  quoted: "bg-amber-100 text-amber-800",
  converted: "bg-emerald-100 text-emerald-800",
  lost: "bg-slate-200 text-slate-700",
  draft: "bg-slate-100 text-slate-700",
  sent: "bg-sky-100 text-sky-800",
  accepted: "bg-emerald-100 text-emerald-800",
  rejected: "bg-red-100 text-red-800",
  expired: "bg-slate-200 text-slate-700",
  superseded: "bg-slate-200 text-slate-600",
  pending: "bg-amber-100 text-amber-900",
  open: "bg-sky-100 text-sky-800",
  in_production: "bg-indigo-100 text-indigo-800",
  ready: "bg-emerald-100 text-emerald-800",
  dispatched: "bg-slate-200 text-slate-800",
  cancelled: "bg-red-100 text-red-800",
  in_stock: "bg-sky-100 text-sky-800",
  published: "bg-emerald-100 text-emerald-800",
  reserved: "bg-amber-100 text-amber-900",
  sold: "bg-slate-200 text-slate-800",
  warning: "bg-red-100 text-red-800",
  ok: "bg-emerald-100 text-emerald-800",
};

export function Pill({ status, label }: { status: string; label?: string }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${PILL[status] ?? "bg-slate-100 text-slate-700"}`}>{label ?? status.replace(/_/g, " ")}</span>;
}

export function Table({ head, children, empty = "Nothing here yet." }: { head: React.ReactNode[]; children: React.ReactNode; empty?: string }) {
  const rows = Array.isArray(children) ? children.flat().filter(Boolean) : children ? [children] : [];
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="min-w-full divide-y divide-slate-200 text-sm">
        <thead className="bg-slate-50">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className="whitespace-nowrap px-3 py-2 text-left font-semibold text-slate-700">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length ? (
            children
          ) : (
            <tr>
              <td colSpan={head.length} className="px-3 py-8 text-center text-slate-500">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Td({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <td className={`whitespace-nowrap px-3 py-2 align-top ${className}`}>{children}</td>;
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Select({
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
  return (
    <select id={id} name={name} defaultValue={defaultValue} required={required} aria-label={label} className="input">
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function MonthPicker({ month, base }: { month: string; base: string }) {
  return (
    <form action={base} className="flex items-end gap-2">
      <Field label="Month">
        <input type="month" name="month" defaultValue={month} className="input" />
      </Field>
      <button className="btn-secondary">Show</button>
    </form>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error"; children: React.ReactNode }) {
  const c = tone === "error" ? "border-red-300 bg-red-50 text-red-800" : tone === "warn" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-sky-200 bg-sky-50 text-sky-900";
  return <div className={`rounded-md border px-3 py-2 text-sm ${c}`}>{children}</div>;
}

export function A({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="link">
      {children}
    </Link>
  );
}
