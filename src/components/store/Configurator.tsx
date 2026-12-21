"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { storePrice } from "@/server/actions/store";
import { formatMoney, type MoneyFormat } from "@/lib/money";
import { addToCart } from "./cart";

type Price = Awaited<ReturnType<typeof storePrice>>;

export function Configurator({
  productType,
  materials,
  fmt,
  gstNote,
}: {
  productType: { id: string; name: string; minSqFt: number; sizeRule: string };
  materials: { id: string; name: string }[];
  fmt: MoneyFormat;
  gstNote: string;
}) {
  const [v, setV] = useState({ materialId: materials[0]?.id ?? "", width: "", height: "", sides: "1", qty: "1" });
  const [price, setPrice] = useState<Price | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const m = (x: number) => formatMoney(x, fmt);

  useEffect(() => {
    if (!(Number(v.width) > 0 && Number(v.height) > 0)) {
      setPrice(null);
      return;
    }
    const t = setTimeout(
      () =>
        start(async () => {
          try {
            setPrice(await storePrice({ ...v, productTypeId: productType.id }));
            setErr(null);
          } catch (e) {
            setErr(e instanceof Error ? e.message : "Could not price this size");
            setPrice(null);
          }
        }),
      300,
    );
    return () => clearTimeout(t);
  }, [v, productType.id]);

  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-sm text-slate-600">
        Measure: {productType.sizeRule}. Minimum charge {productType.minSqFt} sq ft.
      </p>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">Material</span>
        <select value={v.materialId} onChange={set("materialId")} className="input">
          {materials.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm">
          <span className="mb-1 block font-medium">Width (ft)</span>
          <input value={v.width} onChange={set("width")} type="number" step="0.1" min="0.5" max="30" className="input" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Height (ft)</span>
          <input value={v.height} onChange={set("height")} type="number" step="0.1" min="0.5" max="30" className="input" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Sides</span>
          <select value={v.sides} onChange={set("sides")} className="input">
            <option value="1">Single</option>
            <option value="2">Double</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">Quantity</span>
          <input value={v.qty} onChange={set("qty")} type="number" min="1" max="20" className="input" />
        </label>
      </div>
      <div aria-live="polite" className="rounded-md bg-slate-50 p-3 text-sm">
        {pending && <div className="text-slate-500">Calculating…</div>}
        {err && <div className="text-red-700">{err}</div>}
        {price ? (
          <>
            <div className="flex justify-between">
              <span>Area charged</span>
              <span>{price.chargedSqFt.toFixed(1)} sq ft</span>
            </div>
            <div className="flex justify-between">
              <span>Rate</span>
              <span>{m(price.rate)} / sq ft</span>
            </div>
            <div className="flex justify-between">
              <span>Price</span>
              <span>{m(price.subtotal)}</span>
            </div>
            {price.gst > 0 && (
              <div className="flex justify-between">
                <span>{gstNote}</span>
                <span>{m(price.gst)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold">
              <span>Total</span>
              <span>{m(price.grandTotal)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Advance to confirm</span>
              <span>{m(price.advanceDue)}</span>
            </div>
          </>
        ) : (
          !pending && !err && <div className="text-slate-500">Enter your size to see the price.</div>
        )}
      </div>
      <button
        type="button"
        className="btn w-full"
        disabled={!price || pending}
        onClick={() => {
          const mat = materials.find((x) => x.id === v.materialId)?.name ?? "";
          addToCart({
            type: "custom",
            key: `${productType.id}-${v.materialId}-${v.width}-${v.height}-${v.sides}-${Date.now()}`,
            label: `${productType.name} – ${mat}, ${v.width}×${v.height} ft${v.sides === "2" ? ", double" : ""} ×${v.qty}`,
            productTypeId: productType.id,
            materialId: v.materialId,
            width: Number(v.width),
            height: Number(v.height),
            sides: Number(v.sides),
            qty: Number(v.qty),
            price: price!.grandTotal,
          });
          router.push("/cart");
        }}
      >
        Add to cart
      </button>
    </div>
  );
}

export function AddReadyToCart({ id, label, price }: { id: number; label: string; price: number }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn w-full"
      onClick={() => {
        addToCart({ type: "ready", key: `ready-${id}`, label, readyStockId: id, price });
        router.push("/cart");
      }}
    >
      Add to cart
    </button>
  );
}
