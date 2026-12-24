"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ActionState } from "@/server/action";
import { useT } from "./LangProvider";

export type LedgerOpt = { id: number; name: string; group: string; cashBank: boolean };
type Kind = "receipt" | "payment" | "contra" | "journal";
type Line = { key: number; ledger: string; dr: string; cr: string; billRef: string };

let seq = 1;
const HELP: Record<Kind, string> = {
  receipt: "Money received: Dr the cash/bank ledger, Cr the customer or income ledger.",
  payment: "Money paid: Dr the supplier or expense ledger, Cr the cash/bank ledger.",
  contra: "Cash deposited/withdrawn or bank-to-bank transfer: both sides are cash or bank ledgers.",
  journal: "Adjustments with no cash: depreciation, write-offs, opening corrections, etc.",
};

export function VoucherForm({
  type,
  ledgers,
  action,
  today,
  initial,
}: {
  type: Kind;
  ledgers: LedgerOpt[];
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  today: string;
  initial?: { voucherId: number; date: string; narration: string; lines: { ledgerId: number; dr: number; cr: number; billRef: string | null }[] };
}) {
  const router = useRouter();
  const t = useT();
  const [state, formAction, pending] = useActionState(action, null);
  const byName = useMemo(() => new Map(ledgers.map((l) => [l.name, l])), [ledgers]);
  const nameOf = (id: number) => ledgers.find((l) => l.id === id)?.name ?? "";
  const firstCash = (ledgers.find((l) => l.group === "Cash-in-Hand") ?? ledgers.find((l) => l.cashBank))?.name ?? "";
  const [date, setDate] = useState(initial?.date ?? today);
  const [narration, setNarration] = useState(initial?.narration ?? "");
  const [lines, setLines] = useState<Line[]>(
    initial
      ? initial.lines.map((l) => ({ key: seq++, ledger: nameOf(l.ledgerId), dr: l.dr ? String(l.dr / 100) : "", cr: l.cr ? String(l.cr / 100) : "", billRef: l.billRef ?? "" }))
      : type === "receipt"
        ? [
            { key: seq++, ledger: firstCash, dr: "", cr: "", billRef: "" },
            { key: seq++, ledger: "", dr: "", cr: "", billRef: "" },
          ]
        : type === "payment"
          ? [
              { key: seq++, ledger: "", dr: "", cr: "", billRef: "" },
              { key: seq++, ledger: firstCash, dr: "", cr: "", billRef: "" },
            ]
          : [
              { key: seq++, ledger: "", dr: "", cr: "", billRef: "" },
              { key: seq++, ledger: "", dr: "", cr: "", billRef: "" },
            ],
  );

  useEffect(() => {
    if (state?.ok && state.data && typeof state.data === "object" && "id" in state.data) router.push(`/admin/accounts/vouchers/${(state.data as { id: number }).id}`);
  }, [state, router]);

  const n = (s: string) => Math.round((Number(s) || 0) * 100);
  const dr = lines.reduce((a, l) => a + n(l.dr), 0);
  const cr = lines.reduce((a, l) => a + n(l.cr), 0);
  const unknown = lines.filter((l) => l.ledger && !byName.has(l.ledger));
  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  // Simple two-line receipts/payments: typing one amount fills the other side.
  function amount(key: number, side: "dr" | "cr", v: string) {
    setLines((ls) => {
      const next = ls.map((l) => (l.key === key ? { ...l, [side]: v, [side === "dr" ? "cr" : "dr"]: "" } : l));
      if (next.length === 2) {
        const other = next.find((l) => l.key !== key)!;
        const opp = side === "dr" ? "cr" : "dr";
        return next.map((l) => (l.key === other.key ? { ...l, [opp]: v, [side]: "" } : l));
      }
      return next;
    });
  }

  const payload = JSON.stringify({
    voucherId: initial?.voucherId ?? null,
    type,
    date,
    narration,
    lines: lines.filter((l) => l.ledger).map((l) => ({ ledgerId: byName.get(l.ledger)?.id ?? 0, dr: Number(l.dr) || 0, cr: Number(l.cr) || 0, billRef: l.billRef || null })),
  });
  const fmt = (p: number) => (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 });

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="payload" value={payload} />
      <p className="text-sm text-slate-600">{t(HELP[type])}</p>
      <datalist id="ledger-list">
        {ledgers.map((l) => (
          <option key={l.id} value={l.name}>
            {l.group}
          </option>
        ))}
      </datalist>
      <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
        <label className="text-sm">
          <span className="mb-1 block font-medium">{t("Date")}</span>
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">{t("Narration")}</span>
          <input className="input" value={narration} onChange={(e) => setNarration(e.target.value)} maxLength={500} />
        </label>
      </div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-slate-50 text-left">
            <tr>
              <th className="p-2">{t("Ledger")}</th>
              <th className="w-40 p-2">{t("Debit")}</th>
              <th className="w-40 p-2">{t("Credit")}</th>
              <th className="w-40 p-2">{t("Against bill no.")}</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.key} className="border-t border-slate-100">
                <td className="p-2">
                  <input className="input" list="ledger-list" value={l.ledger} onChange={(e) => set(l.key, { ledger: e.target.value })} placeholder={t("Type to search ledgers")} aria-label={`Line ${i + 1} ledger`} />
                  {l.ledger && byName.get(l.ledger) && <span className="text-xs text-slate-500">{byName.get(l.ledger)!.group}</span>}
                </td>
                <td className="p-2">
                  <input className="input" inputMode="decimal" value={l.dr} onChange={(e) => amount(l.key, "dr", e.target.value)} aria-label="Debit" />
                </td>
                <td className="p-2">
                  <input className="input" inputMode="decimal" value={l.cr} onChange={(e) => amount(l.key, "cr", e.target.value)} aria-label="Credit" />
                </td>
                <td className="p-2">
                  <input className="input" value={l.billRef} onChange={(e) => set(l.key, { billRef: e.target.value })} aria-label="Bill reference" />
                </td>
                <td className="p-2">
                  <button type="button" className="btn-secondary px-3" onClick={() => setLines((ls) => (ls.length > 2 ? ls.filter((x) => x.key !== l.key) : ls))} aria-label="Remove line">
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t font-semibold">
              <td className="p-2">
                <button type="button" className="link" onClick={() => setLines((ls) => [...ls, { key: seq++, ledger: "", dr: "", cr: "", billRef: "" }])}>
                  {t("+ Add line")}
                </button>
              </td>
              <td className="p-2 tabular-nums">{fmt(dr)}</td>
              <td className="p-2 tabular-nums">{fmt(cr)}</td>
              <td className={`p-2 ${dr === cr ? "text-emerald-700" : "text-red-700"}`} colSpan={2}>
                {dr === cr ? t("Balanced") : `${t("Difference")} ${fmt(Math.abs(dr - cr))}`}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {unknown.length > 0 && <p className="text-sm text-red-700">Unknown ledger: {unknown.map((u) => u.ledger).join(", ")} – pick from the list or create it under Ledgers.</p>}
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending || dr !== cr || dr === 0 || unknown.length > 0}>
          {pending ? t("Saving…") : t(initial ? "Save changes" : "Save voucher")}
        </button>
        {state?.error && (
          <span role="alert" className="text-sm font-medium text-red-700">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}
