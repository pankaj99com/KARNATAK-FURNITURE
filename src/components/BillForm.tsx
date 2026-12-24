"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { computeBill } from "@/lib/calc/billing";
import type { ActionState } from "@/server/action";
import { useT } from "./LangProvider";

export type PartyOpt = { id: number; name: string; stateCode: string | null; gstin: string | null; mobile: string | null };
export type ItemOpt = { id: number; sku: string; name: string; unit: string; hsn: string; gst: number; sale: number; purchase: number; onHand: number };
export type MaterialOpt = { id: string; name: string; unit: string; gst: number; cost: number };
type Kind = "sale" | "purchase" | "sale_return" | "purchase_return";

type Line = { key: number; pick: string; itemId: number | null; materialId: string | null; description: string; hsnCode: string; unit: string; quantity: string; rate: string; discountPercent: string; gstRatePercent: string };
type Pay = { key: number; mode: string; amount: string; ref: string };

const GST_RATES = [0, 5, 12, 18, 28];
let seq = 1;
const blankLine = (): Line => ({ key: seq++, pick: "", itemId: null, materialId: null, description: "", hsnCode: "", unit: "pcs", quantity: "1", rate: "", discountPercent: "", gstRatePercent: "18" });

const fmt = (p: number) => (p / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function BillForm({
  kind,
  action,
  parties,
  items,
  materials,
  modes,
  states,
  businessState,
  today,
  defaultParty,
}: {
  kind: Kind;
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  parties: PartyOpt[];
  items: ItemOpt[];
  materials: MaterialOpt[];
  modes: string[];
  states: { value: string; label: string }[];
  businessState: string;
  today: string;
  defaultParty?: PartyOpt | null;
}) {
  const router = useRouter();
  const t = useT();
  const [state, formAction, pending] = useActionState(action, null);
  const isSale = kind === "sale" || kind === "sale_return";
  const [date, setDate] = useState(today);
  const [partyMode, setPartyMode] = useState<"walkin" | "ledger" | "new">(defaultParty ? "ledger" : isSale ? "walkin" : "ledger");
  const [partyText, setPartyText] = useState(defaultParty?.name ?? "");
  const [walkin, setWalkin] = useState({ name: "", mobile: "" });
  const [np, setNp] = useState({ name: "", mobile: "", address: "", stateCode: businessState, gstin: "" });
  const [pos, setPos] = useState<string>(defaultParty?.stateCode ?? businessState);
  const [inclusive, setInclusive] = useState(false);
  const [lines, setLines] = useState<Line[]>([blankLine()]);
  const [pays, setPays] = useState<Pay[]>(kind === "sale" ? [{ key: seq++, mode: modes.find((m) => /cash/i.test(m)) ?? modes[0], amount: "", ref: "" }] : []);
  const [refNumber, setRefNumber] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");

  const partyByLabel = useMemo(() => new Map(parties.map((p) => [label(p), p])), [parties]);
  const selectedParty = partyMode === "ledger" ? (partyByLabel.get(partyText) ?? parties.find((p) => p.name === partyText) ?? null) : null;

  useEffect(() => {
    if (state?.ok && state.data && typeof state.data === "object" && "id" in state.data) router.push(`/admin/billing/${(state.data as { id: number }).id}`);
  }, [state, router]);

  useEffect(() => {
    if (selectedParty) setPos(selectedParty.stateCode ?? businessState);
  }, [selectedParty, businessState]);
  useEffect(() => {
    if (partyMode === "new") setPos(np.gstin.length >= 2 && /^\d\d/.test(np.gstin) ? np.gstin.slice(0, 2) : np.stateCode || businessState);
    if (partyMode === "walkin") setPos(businessState);
  }, [partyMode, np.gstin, np.stateCode, businessState]);

  const interState = pos !== businessState;
  const totals = computeBill(
    lines.map((l) => ({ quantity: Number(l.quantity) || 0, ratePaise: Math.round((Number(l.rate) || 0) * 100), discountPercent: Number(l.discountPercent) || 0, gstRatePercent: Number(l.gstRatePercent) || 0 })),
    { interState, ratesIncludeGst: inclusive },
  );
  const paid = pays.reduce((a, p) => a + Math.round((Number(p.amount) || 0) * 100), 0);

  const pickOptions = useMemo(
    () => [
      ...items.map((i) => ({ key: `I:${i.id}`, label: `${i.sku} – ${i.name}${isSale ? ` (stock ${i.onHand})` : ""}` })),
      ...(isSale ? [] : materials.map((m) => ({ key: `M:${m.id}`, label: `Material – ${m.name}` }))),
    ],
    [items, materials, isSale],
  );

  function setLine(key: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  function pick(key: number, text: string) {
    const opt = pickOptions.find((o) => o.label === text);
    if (!opt) return setLine(key, { pick: text, itemId: null, materialId: null, description: text });
    if (opt.key.startsWith("I:")) {
      const it = items.find((i) => `I:${i.id}` === opt.key)!;
      setLine(key, { pick: text, itemId: it.id, materialId: null, description: it.name, hsnCode: it.hsn, unit: it.unit, rate: String((isSale ? it.sale : it.purchase) / 100 || ""), gstRatePercent: String(it.gst) });
    } else {
      const m = materials.find((x) => `M:${x.id}` === opt.key)!;
      setLine(key, { pick: text, itemId: null, materialId: m.id, description: m.name, hsnCode: "", unit: m.unit, rate: String(m.cost / 100 || ""), gstRatePercent: String(m.gst) });
    }
  }

  const payload = JSON.stringify({
    kind,
    date,
    party:
      partyMode === "walkin"
        ? { type: "walkin", name: walkin.name || undefined, mobile: walkin.mobile || undefined }
        : partyMode === "new"
          ? { type: "new", ...np, gstin: np.gstin || undefined, mobile: np.mobile || undefined, address: np.address || undefined }
          : { type: "ledger", ledgerId: selectedParty?.id ?? 0 },
    placeOfSupply: pos,
    ratesIncludeGst: inclusive,
    lines: lines
      .filter((l) => l.description.trim() || Number(l.rate))
      .map((l) => ({
        itemId: l.itemId,
        materialId: l.materialId,
        description: l.description,
        hsnCode: l.hsnCode,
        unit: l.unit,
        quantity: Number(l.quantity),
        rate: Number(l.rate) || 0,
        discountPercent: Number(l.discountPercent) || 0,
        gstRatePercent: Number(l.gstRatePercent),
      })),
    payments: pays.filter((p) => Number(p.amount) > 0).map((p) => ({ mode: p.mode, amount: Number(p.amount), ref: p.ref || undefined })),
    refNumber: refNumber || null,
    dueDate: dueDate || null,
    notes,
  });

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="payload" value={payload} />
      <section className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4">
        <label className="text-sm">
          <span className="mb-1 block font-medium">{t("Date")}</span>
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <div className="text-sm md:col-span-3">
          <span className="mb-1 block font-medium">{t(isSale ? "Customer" : "Supplier")}</span>
          <div className="mb-2 flex flex-wrap gap-3">
            {(isSale ? (["walkin", "ledger", "new"] as const) : (["ledger", "new"] as const)).map((m) => (
              <label key={m} className="flex items-center gap-1.5">
                <input type="radio" name="partyMode" checked={partyMode === m} onChange={() => setPartyMode(m)} className="h-4 w-4" />
                {t(m === "walkin" ? "Walk-in / cash" : m === "ledger" ? `Existing ${isSale ? "customer" : "supplier"}` : `New ${isSale ? "customer" : "supplier"}`)}
              </label>
            ))}
          </div>
          {partyMode === "walkin" && (
            <div className="grid gap-2 sm:grid-cols-2">
              <input className="input" placeholder={t("Customer name (optional)")} value={walkin.name} onChange={(e) => setWalkin({ ...walkin, name: e.target.value })} />
              <input className="input" placeholder={t("Mobile (optional)")} value={walkin.mobile} onChange={(e) => setWalkin({ ...walkin, mobile: e.target.value })} />
            </div>
          )}
          {partyMode === "ledger" && (
            <>
              <input className="input" list="party-list" placeholder={`${t("Search")}: ${parties.length} ${t(isSale ? "Customers" : "Suppliers")}…`} value={partyText} onChange={(e) => setPartyText(e.target.value)} required />
              <datalist id="party-list">
                {parties.map((p) => (
                  <option key={p.id} value={label(p)} />
                ))}
              </datalist>
              {partyText && !selectedParty && <p className="mt-1 text-xs text-red-700">{t("Pick a name from the list, or choose “New”.")}</p>}
              {selectedParty && (
                <p className="mt-1 text-xs text-slate-600">
                  {t("State")} {selectedParty.stateCode ?? "-"}
                  {selectedParty.gstin ? ` · GSTIN ${selectedParty.gstin}` : " · unregistered"}
                </p>
              )}
            </>
          )}
          {partyMode === "new" && (
            <div className="grid gap-2 sm:grid-cols-3">
              <input className="input" placeholder={t("Name *")} value={np.name} onChange={(e) => setNp({ ...np, name: e.target.value })} required />
              <input className="input" placeholder={t("Mobile")} value={np.mobile} onChange={(e) => setNp({ ...np, mobile: e.target.value })} />
              <input className="input" placeholder={t("GSTIN (if registered)")} value={np.gstin} onChange={(e) => setNp({ ...np, gstin: e.target.value.toUpperCase() })} />
              <input className="input sm:col-span-2" placeholder={t("Address")} value={np.address} onChange={(e) => setNp({ ...np, address: e.target.value })} />
              <select className="input" value={np.stateCode} onChange={(e) => setNp({ ...np, stateCode: e.target.value })} aria-label="State">
                {states.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <label className="text-sm">
          <span className="mb-1 block font-medium">{t("Place of supply")}</span>
          <select className="input" value={pos} onChange={(e) => setPos(e.target.value)}>
            {states.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-slate-500">{t(interState ? "Inter-state: IGST" : "Within state: CGST + SGST")}</span>
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">{t(isSale ? "Reference / PO no." : "Supplier bill no.")}</span>
          <input className="input" value={refNumber} onChange={(e) => setRefNumber(e.target.value)} required={kind === "purchase"} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">{t("Due date (credit)")}</span>
          <input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 self-end pb-3 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={inclusive} onChange={(e) => setInclusive(e.target.checked)} />
          {t("Rates include GST")}
        </label>
      </section>

      <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
        <datalist id="pick-list">
          {pickOptions.map((o) => (
            <option key={o.key} value={o.label} />
          ))}
        </datalist>
        <table className="min-w-[960px] w-full text-sm">
          <thead className="bg-slate-50 text-left">
            <tr>
              <th className="p-2">#</th>
              <th className="p-2">{t("Item / description")}</th>
              <th className="p-2 w-24">{t("HSN")}</th>
              <th className="p-2 w-20">{t("Qty")}</th>
              <th className="p-2 w-20">{t("Unit")}</th>
              <th className="p-2 w-28">{t("Rate")}</th>
              <th className="p-2 w-20">{t("Disc %")}</th>
              <th className="p-2 w-24">GST %</th>
              <th className="p-2 w-32 text-right">{t("Amount")}</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.key} className="border-t border-slate-100 align-top">
                <td className="p-2 pt-4 text-slate-500">{i + 1}</td>
                <td className="p-2">
                  <input className="input" list="pick-list" placeholder={t("Search item, or type a description")} value={l.pick} onChange={(e) => pick(l.key, e.target.value)} aria-label={`Line ${i + 1} item`} />
                  {(l.itemId || l.materialId) && <input className="input mt-1" value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} aria-label={`Line ${i + 1} description`} />}
                </td>
                <td className="p-2">
                  <input className="input" value={l.hsnCode} onChange={(e) => setLine(l.key, { hsnCode: e.target.value })} aria-label="HSN" />
                </td>
                <td className="p-2">
                  <input className="input" inputMode="decimal" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} aria-label="Quantity" />
                </td>
                <td className="p-2">
                  <input className="input" value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })} aria-label="Unit" />
                </td>
                <td className="p-2">
                  <input className="input" inputMode="decimal" value={l.rate} onChange={(e) => setLine(l.key, { rate: e.target.value })} aria-label="Rate" />
                </td>
                <td className="p-2">
                  <input className="input" inputMode="decimal" value={l.discountPercent} onChange={(e) => setLine(l.key, { discountPercent: e.target.value })} aria-label="Discount %" />
                </td>
                <td className="p-2">
                  <select className="input" value={l.gstRatePercent} onChange={(e) => setLine(l.key, { gstRatePercent: e.target.value })} aria-label="GST rate">
                    {GST_RATES.map((r) => (
                      <option key={r} value={r}>
                        {r}%
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-2 pt-4 text-right tabular-nums">{fmt(totals.lines[i]?.totalPaise ?? 0)}</td>
                <td className="p-2">
                  <button type="button" className="btn-secondary px-3" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blankLine()]))} aria-label={`Remove line ${i + 1}`}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="border-t border-slate-100 p-2">
          <button type="button" className="btn-secondary" onClick={() => setLines((ls) => [...ls, blankLine()])}>
            {t("+ Add line")}
          </button>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{t(isSale && kind === "sale" ? "Payment received now" : kind === "purchase" ? "Paid now" : "Refund now")}</h2>
            <button type="button" className="link text-sm" onClick={() => setPays((p) => [...p, { key: seq++, mode: modes[0], amount: "", ref: "" }])}>
              {t("+ Split payment")}
            </button>
          </div>
          {pays.length === 0 && <p className="text-sm text-slate-500">{t("Nothing paid now – the full amount stays outstanding.")}</p>}
          {pays.map((p) => (
            <div key={p.key} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
              <select className="input" value={p.mode} onChange={(e) => setPays((ps) => ps.map((x) => (x.key === p.key ? { ...x, mode: e.target.value } : x)))} aria-label="Mode">
                {modes.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <input className="input" inputMode="decimal" placeholder={t("Amount")} value={p.amount} onChange={(e) => setPays((ps) => ps.map((x) => (x.key === p.key ? { ...x, amount: e.target.value } : x)))} aria-label="Amount" />
              <input className="input" placeholder={t("UTR / ref")} value={p.ref} onChange={(e) => setPays((ps) => ps.map((x) => (x.key === p.key ? { ...x, ref: e.target.value } : x)))} aria-label="Reference" />
              <button type="button" className="btn-secondary px-3" onClick={() => setPays((ps) => ps.filter((x) => x.key !== p.key))} aria-label="Remove payment">
                ✕
              </button>
            </div>
          ))}
          {pays.length > 0 && (
            <button
              type="button"
              className="link text-sm"
              onClick={() => setPays((ps) => ps.map((x, i) => (i === 0 ? { ...x, amount: String((totals.totalPaise - (paid - Math.round((Number(x.amount) || 0) * 100))) / 100) } : x)))}
            >
              {t("Fill balance in first row")}
            </button>
          )}
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t("Notes (printed)")}</span>
            <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </label>
        </section>
        <section className="rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <dl className="space-y-1 tabular-nums">
            <Row k="Gross" v={fmt(totals.grossPaise)} />
            {totals.discountPaise > 0 && <Row k="Discount" v={`− ${fmt(totals.discountPaise)}`} />}
            <Row k="Taxable value" v={fmt(totals.taxablePaise)} />
            {interState ? <Row k="IGST" v={fmt(totals.igstPaise)} /> : (
              <>
                <Row k="CGST" v={fmt(totals.cgstPaise)} />
                <Row k="SGST" v={fmt(totals.sgstPaise)} />
              </>
            )}
            <Row k="Round off" v={fmt(totals.roundOffPaise)} />
            <div className="flex justify-between border-t border-slate-300 pt-2 text-xl font-bold">
              <dt>{t("Total")}</dt>
              <dd>₹{fmt(totals.totalPaise)}</dd>
            </div>
            <Row k="Paid now" v={fmt(paid)} />
            <div className={`flex justify-between font-semibold ${totals.totalPaise - paid > 0 ? "text-amber-700" : "text-emerald-700"}`}>
              <dt>{t("Balance due")}</dt>
              <dd>{fmt(totals.totalPaise - paid)}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button className="btn" disabled={pending || totals.totalPaise <= 0 || (partyMode === "ledger" && !selectedParty)}>
              {pending ? t("Saving…") : t("Save & print")}
            </button>
            {state?.error && (
              <span role="alert" className="text-sm font-medium text-red-700">
                {state.error}
              </span>
            )}
            {state?.ok && <span className="text-sm text-emerald-700">{state.message}</span>}
          </div>
        </section>
      </div>
    </form>
  );
}

function label(p: PartyOpt) {
  return p.mobile ? `${p.name} · ${p.mobile}` : p.name;
}

function Row({ k, v }: { k: string; v: string }) {
  const t = useT();
  return (
    <div className="flex justify-between">
      <dt className="text-slate-600">{t(k)}</dt>
      <dd>{v}</dd>
    </div>
  );
}
