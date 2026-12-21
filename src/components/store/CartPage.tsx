"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { checkout, type CheckoutResult } from "@/server/actions/store";
import { formatMoney, type MoneyFormat } from "@/lib/money";
import { readCart, useCart, writeCart } from "./cart";

export function CartPage({ fmt, paymentNote }: { fmt: MoneyFormat; paymentNote: string }) {
  const items = useCart();
  const [result, setResult] = useState<CheckoutResult | null>(null);
  const [pending, start] = useTransition();
  const m = (x: number) => formatMoney(x, fmt);
  const total = items.reduce((t, i) => t + i.price, 0);

  if (result?.ok) {
    return (
      <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
        <h2 className="text-lg font-bold text-emerald-900">Thank you! Your order is placed.</h2>
        <ul className="text-sm">
          {result.orders.map((o) => (
            <li key={o.code}>
              Order <strong>{o.code}</strong>: total {m(o.total)}, advance to confirm {m(o.advanceDue)}
            </li>
          ))}
        </ul>
        <p className="text-sm">{paymentNote}</p>
        <p className="text-sm">
          Track it any time on the{" "}
          <Link className="link" href="/track">
            Track order
          </Link>{" "}
          page with the order number and the last 4 digits of your mobile.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <section className="space-y-2">
        {items.length === 0 && (
          <p className="rounded-lg bg-white p-6 text-center text-slate-500">
            Your cart is empty.{" "}
            <Link className="link" href="/">
              Browse furniture
            </Link>
          </p>
        )}
        {items.map((i) => (
          <div key={i.key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm">
            <span>{i.label}</span>
            <span className="flex items-center gap-3">
              <strong>{m(i.price)}</strong>
              <button type="button" className="btn-secondary" onClick={() => writeCart(readCart().filter((x) => x.key !== i.key))} aria-label={`Remove ${i.label}`}>
                Remove
              </button>
            </span>
          </div>
        ))}
        {items.length > 0 && <div className="text-right text-base font-bold">Estimated total {m(total)}</div>}
      </section>
      {items.length > 0 && (
        <form
          className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const g = (k: string) => String(f.get(k) ?? "").trim();
            start(async () => {
              const r = await checkout({
                customer: { name: g("name"), mobile: g("mobile"), email: g("email"), address: g("address"), stateCode: g("stateCode") },
                website: g("website"),
                items: items.map((i) =>
                  i.type === "ready"
                    ? { type: "ready", readyStockId: i.readyStockId }
                    : { type: "custom", productTypeId: i.productTypeId, materialId: i.materialId, width: i.width, height: i.height, sides: i.sides, qty: i.qty },
                ),
              });
              setResult(r);
              if (r.ok) writeCart([]);
            });
          }}
        >
          <h2 className="font-semibold">Your details</h2>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Name</span>
            <input name="name" required className="input" autoComplete="name" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Mobile</span>
            <input name="mobile" required inputMode="tel" className="input" autoComplete="tel" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Email (optional)</span>
            <input name="email" type="email" className="input" autoComplete="email" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Delivery address</span>
            <textarea name="address" required rows={3} className="input" autoComplete="street-address" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">State code (GST, optional)</span>
            <input name="stateCode" maxLength={4} className="input" />
          </label>
          <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
          <button className="btn w-full" disabled={pending}>
            {pending ? "Placing order…" : "Place order"}
          </button>
          {result && !result.ok && (
            <p role="alert" className="text-sm text-red-700">
              {result.error}
            </p>
          )}
          <p className="text-xs text-slate-500">{paymentNote}</p>
        </form>
      )}
    </div>
  );
}
