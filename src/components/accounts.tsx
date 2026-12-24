import Link from "next/link";
import { Field, Select, paise } from "@/components/ui";
import { stateOptions } from "@/lib/gst-states";
import type { schema as s } from "@/db";
import type { StatementLine } from "@/lib/calc/accounts";
import { getT } from "@/lib/lang";

export const ACCOUNTS_TABS = [
  { href: "/admin/accounts", label: "Overview" },
  { href: "/admin/accounts/daybook", label: "Day Book" },
  { href: "/admin/accounts/ledgers", label: "Ledgers" },
  { href: "/admin/accounts/trial-balance", label: "Trial Balance" },
  { href: "/admin/accounts/profit-loss", label: "Profit & Loss" },
  { href: "/admin/accounts/balance-sheet", label: "Balance Sheet" },
  { href: "/admin/accounts/outstanding", label: "Outstandings" },
  { href: "/admin/accounts/gst", label: "GST" },
  { href: "/admin/accounts/groups", label: "Groups" },
  { href: "/admin/accounts/import", label: "Import data" },
  { href: "/admin/accounts/settings", label: "Settings" },
];

export async function AccountsTabs({ active }: { active: string }) {
  const tr = await getT();
  return (
    <nav className="no-print mb-5 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm" aria-label="Accounts">
      {ACCOUNTS_TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.href === active ? "page" : undefined}
          className={`shrink-0 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap ${t.href === active ? "bg-brand text-white shadow-sm" : "text-slate-700 hover:bg-slate-100"}`}
        >
          {tr(t.label)}
        </Link>
      ))}
    </nav>
  );
}

/** Dr/Cr amount, Tally style: "1,200.00 Dr". */
export function drcr(p: number) {
  if (!p) return "-";
  return `${paise(Math.abs(p), 2)} ${p > 0 ? "Dr" : "Cr"}`;
}

export async function DateRange({ base, from, to, extra, single }: { base: string; from?: string; to: string; extra?: React.ReactNode; single?: boolean }) {
  return (
    <form action={base} className="no-print mb-4 flex flex-wrap items-end gap-2">
      {!single && (
        <Field label="From">
          <input type="date" name="from" defaultValue={from} className="input" />
        </Field>
      )}
      <Field label={single ? "As on" : "To"}>
        <input type="date" name="to" defaultValue={to} className="input" />
      </Field>
      {extra}
      <button className="btn-secondary">{(await getT())("Show")}</button>
    </form>
  );
}

/** Financial-year start for a date (April by default). */
export function fyStart(date: string, startMonth = 4) {
  const [y, m] = date.split("-").map(Number);
  const year = m >= startMonth ? y : y - 1;
  return `${year}-${String(startMonth).padStart(2, "0")}-01`;
}

function Line({ l, depth }: { l: StatementLine; depth: number }) {
  const href = l.ledgerId ? `/admin/accounts/ledgers/${l.ledgerId}` : l.groupId ? `/admin/accounts/ledgers?group=${l.groupId}` : null;
  return (
    <>
      <div className={`flex justify-between gap-3 py-1 ${depth === 0 ? "font-semibold" : "pl-4 text-slate-600"}`}>
        <span>{href ? <Link href={href} className="hover:underline">{l.name}</Link> : l.name}</span>
        <span className="tabular-nums">{paise(l.amount, 2)}</span>
      </div>
      {depth === 0 && l.children?.map((c, i) => <Line key={i} l={c} depth={1} />)}
    </>
  );
}

/** Two-column (T-shaped) statement as Tally prints P&L and balance sheets. */
export async function TStatement({ leftTitle, rightTitle, left, right, leftTotal, rightTotal }: { leftTitle: string; rightTitle: string; left: StatementLine[]; right: StatementLine[]; leftTotal: number; rightTotal: number }) {
  const t = await getT();
  const total = Math.max(leftTotal, rightTotal);
  return (
    <div className="card grid overflow-hidden text-sm md:grid-cols-2">
      {[
        { title: leftTitle, lines: left },
        { title: rightTitle, lines: right },
      ].map((side, i) => (
        <div key={i} className={`flex flex-col p-4 ${i === 0 ? "border-b md:border-r md:border-b-0" : ""} border-slate-200`}>
          <div className="-mx-4 -mt-4 mb-3 bg-slate-100 px-4 py-2.5 text-xs font-bold tracking-wide text-slate-800 uppercase">{t(side.title)}</div>
          <div className="flex-1">
            {side.lines.map((l, j) => (
              <Line key={j} l={l} depth={0} />
            ))}
          </div>
          <div className="mt-3 flex justify-between border-t-2 border-slate-300 pt-2 text-base font-bold">
            <span>{t("Total")}</span>
            <span className="tabular-nums">{paise(total, 2)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

type LedgerRow = typeof s.ledgers.$inferSelect;

export function LedgerFields({ l, groups }: { l?: LedgerRow; groups: { id: number; name: string }[] }) {
  const opening = l?.openingPaise ?? 0;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label="Name">
        <input name="name" defaultValue={l?.name} required className="input" />
      </Field>
      <Field label="Under group">
        <Select name="groupId" defaultValue={l?.groupId} options={groups.map((g) => ({ value: g.id, label: g.name }))} />
      </Field>
      <Field label="Opening balance">
        <input name="opening" inputMode="decimal" defaultValue={Math.abs(opening) / 100 || ""} className="input" />
      </Field>
      <Field label="Dr / Cr">
        <Select name="openingSide" defaultValue={opening < 0 ? "Cr" : "Dr"} options={[{ value: "Dr", label: "Dr (asset / they owe us)" }, { value: "Cr", label: "Cr (liability / we owe)" }]} />
      </Field>
      <Field label="Mobile">
        <input name="mobile" defaultValue={l?.mobile ?? ""} className="input" />
      </Field>
      <Field label="GSTIN">
        <input name="gstin" defaultValue={l?.gstin ?? ""} className="input" />
      </Field>
      <Field label="Address">
        <input name="address" defaultValue={l?.address ?? ""} className="input" />
      </Field>
      <Field label="State">
        <Select name="stateCode" defaultValue={l?.stateCode ?? "29"} options={[{ value: "", label: "—" }, ...stateOptions()]} />
      </Field>
      <Field label="PIN code">
        <input name="pincode" defaultValue={l?.pincode ?? ""} className="input" />
      </Field>
      <Field label="Email">
        <input name="email" type="email" defaultValue={l?.email ?? ""} className="input" />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="billwise" defaultChecked={l?.billwise ?? false} className="h-5 w-5" /> Maintain bill-by-bill
      </label>
      {l && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={l.active} className="h-5 w-5" /> Active
        </label>
      )}
    </div>
  );
}

