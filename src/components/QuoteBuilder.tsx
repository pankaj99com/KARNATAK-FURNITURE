"use client";

import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { previewQuote, saveQuote } from "@/server/actions/sales";
import { formatMoney, type MoneyFormat } from "@/lib/money";

type Opt = { id: string; name: string; minSqFt?: number; sizeRule?: string };
type Preview = Awaited<ReturnType<typeof previewQuote>>;

export function QuoteBuilder(props: {
  productTypes: Opt[];
  materials: Opt[];
  customer: { id: number; name: string; stateCode: string | null };
  enquiryId?: number;
  reviseOf?: number;
  initial?: Partial<Record<"productTypeId" | "materialId" | "width" | "height" | "sides" | "qty" | "discountPercent" | "deliveryCharge" | "installationCharge" | "finishNote", string>>;
  fmt: MoneyFormat;
  areaUnit: string;
}) {
  const i = props.initial ?? {};
  const [v, setV] = useState({
    productTypeId: i.productTypeId ?? props.productTypes[0]?.id ?? "",
    materialId: i.materialId ?? props.materials[0]?.id ?? "",
    width: i.width ?? "",
    height: i.height ?? "",
    sides: i.sides ?? "1",
    qty: i.qty ?? "1",
    discountPercent: i.discountPercent ?? "0",
    deliveryCharge: i.deliveryCharge ?? "0",
    installationCharge: i.installationCharge ?? "0",
  });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [state, action, saving] = useActionState(saveQuote, null);
  const m = (x: number, d = 0) => formatMoney(x, props.fmt, d);
  const pt = useMemo(() => props.productTypes.find((p) => p.id === v.productTypeId), [v.productTypeId, props.productTypes]);

  useEffect(() => {
    if (!(Number(v.width) > 0 && Number(v.height) > 0)) {
      setPreview(null);
      return;
    }
    const t = setTimeout(() => {
      start(async () => {
        try {
          setPreview(await previewQuote(v, props.customer.stateCode));
          setPreviewError(null);
        } catch (e) {
          setPreviewError(e instanceof Error ? e.message : "Could not price this");
        }
      });
    }, 300);
    return () => clearTimeout(t);
  }, [v, props.customer.stateCode]);

  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const p = preview?.price;
  const c = preview?.cost;

  return (
    <form action={action} className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <input type="hidden" name="customerId" value={props.customer.id} />
      {props.enquiryId && <input type="hidden" name="enquiryId" value={props.enquiryId} />}
      {props.reviseOf && <input type="hidden" name="reviseOf" value={props.reviseOf} />}
      <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="text-sm text-slate-600">
          Customer: <strong>{props.customer.name}</strong>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            <span className="mb-1 block font-medium">Product type</span>
            <select name="productTypeId" value={v.productTypeId} onChange={set("productTypeId")} className="input">
              {props.productTypes.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            {pt && (
              <span className="mt-1 block text-xs text-slate-500">
                Measure: {pt.sizeRule} · minimum {pt.minSqFt} {props.areaUnit}
              </span>
            )}
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Material</span>
            <select name="materialId" value={v.materialId} onChange={set("materialId")} className="input">
              {props.materials.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Width (ft)</span>
            <input name="width" value={v.width} onChange={set("width")} type="number" step="0.01" min="0.1" required className="input" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Height / length / depth (ft)</span>
            <input name="height" value={v.height} onChange={set("height")} type="number" step="0.01" min="0.1" required className="input" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Sides</span>
            <select name="sides" value={v.sides} onChange={set("sides")} className="input">
              <option value="1">Single</option>
              <option value="2">Double</option>
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Quantity</span>
            <input name="qty" value={v.qty} onChange={set("qty")} type="number" min="1" step="1" className="input" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Discount %</span>
            <input name="discountPercent" value={v.discountPercent} onChange={set("discountPercent")} type="number" min="0" max="100" step="0.5" className="input" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Delivery charge</span>
            <input name="deliveryCharge" value={v.deliveryCharge} onChange={set("deliveryCharge")} type="number" min="0" className="input" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium">Installation charge</span>
            <input name="installationCharge" value={v.installationCharge} onChange={set("installationCharge")} type="number" min="0" className="input" />
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">Finish / notes</span>
            <input name="finishNote" defaultValue={i.finishNote ?? ""} className="input" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" disabled={saving || !p || preview?.decision === "blocked"}>
            {saving ? "Saving…" : props.reviseOf ? "Save new version" : "Save quote"}
          </button>
          {state?.error && (
            <span role="alert" className="text-sm font-medium text-red-700">
              {state.error}
            </span>
          )}
        </div>
      </section>

      <aside className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 lg:sticky lg:top-4 lg:self-start" aria-live="polite">
        <h2 className="font-semibold">Live price {pending && <span className="text-xs text-slate-500">updating…</span>}</h2>
        {previewError && <p className="text-sm text-red-700">{previewError}</p>}
        {!p ? (
          <p className="text-sm text-slate-500">Enter width and height to see the price.</p>
        ) : (
          <>
            <Row k="Actual area" v={`${p.rawSqFt.toFixed(1)} ${props.areaUnit}`} />
            <Row k="Charged area" v={`${p.chargedSqFt.toFixed(1)} ${props.areaUnit}`} />
            <Row k={`Rate per ${props.areaUnit}`} v={m(p.storeRatePerSqFt)} />
            {p.hardwarePrice > 0 && <Row k="Fittings" v={m(p.hardwarePrice)} />}
            <Row k="List price" v={m(p.listPrice)} />
            {p.discount > 0 && <Row k={`Discount ${p.discountPercent}%`} v={`−${m(p.discount)}`} />}
            {p.deliveryCharge > 0 && <Row k="Delivery" v={m(p.deliveryCharge)} />}
            {p.installationCharge > 0 && <Row k="Installation" v={m(p.installationCharge)} />}
            <Row k="Taxable value" v={m(p.taxable)} strong />
            {p.igst > 0 ? <Row k="IGST" v={m(p.igst, 2)} /> : p.gst > 0 && <Row k="CGST + SGST" v={`${m(p.cgst, 2)} + ${m(p.sgst, 2)}`} />}
            <Row k="Grand total" v={m(p.grandTotal)} strong />
            <Row k="Advance due" v={m(p.advanceDue)} />
            {preview?.decision === "needsApproval" && <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">Discount or margin needs admin approval before sending.</p>}
            {preview?.decision === "blocked" && <p className="rounded bg-red-50 p-2 text-sm text-red-800">Price is below cost. Reduce the discount.</p>}
            {c && (
              <div className="mt-3 border-t pt-3">
                <h3 className="mb-1 text-sm font-semibold">Cost breakdown (admin only)</h3>
                <Row k="Material / sq ft" v={m(c.materialPerSqFt, 2)} />
                <Row k="Labour / sq ft" v={m(c.labourPerSqFt, 2)} />
                <Row k={`Overhead / sq ft (${preview?.overhead?.source})`} v={m(c.overheadPerSqFt, 2)} />
                <Row k="Cost / sq ft" v={m(c.costPerSqFt, 2)} />
                {c.hardwarePerItem > 0 && <Row k="Fittings cost / item" v={m(c.hardwarePerItem)} />}
                <Row k="Total cost" v={m(c.totalCost)} />
                <Row k="Profit" v={m(c.taxable - c.deliveryCharge - c.installationCharge - c.totalCost)} />
                <Row k="Margin" v={`${c.marginPercent.toFixed(1)}%`} strong />
              </div>
            )}
          </>
        )}
      </aside>
    </form>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 text-sm ${strong ? "font-semibold" : ""}`}>
      <span className="text-slate-600">{k}</span>
      <span>{v}</span>
    </div>
  );
}
