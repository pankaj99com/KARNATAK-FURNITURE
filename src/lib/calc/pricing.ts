import { roundHalfUp, roundRupee } from "../money";

export type PricingMethod = "markupOnCost" | "marginOnPrice";

export interface PricingSettings {
  method: PricingMethod;
  markupPercent: number;
  targetMarginPercent: number;
  minMarginPercent: number;
  roundTo: number;
  advancePercent: number;
  advanceBase: "grandTotal" | "subtotal";
  gstEnabled: boolean;
  gstRatePercent: number;
  priceIncludesGst: boolean;
}

export function area(i: { width: number; height: number; sides: number; qty?: number; minSqFt: number }) {
  const qty = i.qty ?? 1;
  const rawSqFt = i.width * i.height * i.sides * qty;
  const chargedSqFt = Math.max(rawSqFt, i.minSqFt * qty);
  return { rawSqFt, chargedSqFt };
}

/** Σ cost × (1 + wastage%) × quantity, for per-sq-ft BOM lines. */
export function materialPerSqFt(lines: { cost: number; wastagePercent: number; quantity: number }[]) {
  return lines.reduce((s, l) => s + l.cost * (1 + l.wastagePercent / 100) * l.quantity, 0);
}

export function labourPerSqFt(stageRates: number[], complexity: number) {
  return stageRates.reduce((s, r) => s + r * complexity, 0);
}

export function perItemCost(lines: { cost: number; quantity: number }[]) {
  return lines.reduce((s, l) => s + l.cost * l.quantity, 0);
}

/** Selling value before rounding, using the configured method. */
export function applyPricing(cost: number, s: Pick<PricingSettings, "method" | "markupPercent" | "targetMarginPercent">) {
  return s.method === "markupOnCost" ? cost * (1 + s.markupPercent / 100) : cost / (1 - s.targetMarginPercent / 100);
}

export function storeRatePerSqFt(costPerSqFt: number, s: Pick<PricingSettings, "method" | "markupPercent" | "targetMarginPercent" | "roundTo">) {
  return roundHalfUp(applyPricing(costPerSqFt, s), s.roundTo);
}

export function readyStockPrice(actualCost: number, s: Pick<PricingSettings, "method" | "markupPercent" | "targetMarginPercent" | "roundTo">) {
  return roundHalfUp(applyPricing(actualCost, s), s.roundTo);
}

export function gstSplit(gst: number, interState: boolean) {
  if (interState) return { cgst: 0, sgst: 0, igst: gst };
  const cgst = roundHalfUp(gst / 2, 0.01);
  return { cgst, sgst: Math.round((gst - cgst) * 100) / 100, igst: 0 };
}

export interface QuoteInput {
  width: number;
  height: number;
  sides: number;
  qty?: number;
  minSqFt: number;
  materialPerSqFt: number;
  labourPerSqFt: number;
  overheadPerSqFt: number;
  hardwarePerItem?: number;
  discountPercent?: number;
  deliveryCharge?: number;
  installationCharge?: number;
  interState?: boolean;
  settings: PricingSettings;
}

export function priceQuote(i: QuoteInput) {
  const s = i.settings;
  const qty = i.qty ?? 1;
  const { rawSqFt, chargedSqFt } = area({ width: i.width, height: i.height, sides: i.sides, qty, minSqFt: i.minSqFt });
  const hardwarePerItem = i.hardwarePerItem ?? 0;
  const costPerSqFt = i.materialPerSqFt + i.labourPerSqFt + i.overheadPerSqFt;
  const totalCost = chargedSqFt * costPerSqFt + hardwarePerItem * qty;
  const rate = storeRatePerSqFt(costPerSqFt, s);
  const hardwarePrice = roundRupee(applyPricing(hardwarePerItem * qty, s));
  const listPrice = chargedSqFt * rate + hardwarePrice;
  const discountPercent = i.discountPercent ?? 0;
  const discount = roundRupee((listPrice * discountPercent) / 100);
  const delivery = i.deliveryCharge ?? 0;
  const installation = i.installationCharge ?? 0;
  const subtotal = listPrice - discount + delivery + installation;

  const rate100 = s.gstEnabled ? s.gstRatePercent / 100 : 0;
  let taxable: number, gst: number, grandTotal: number;
  if (s.priceIncludesGst) {
    taxable = roundRupee(subtotal / (1 + rate100));
    gst = subtotal - taxable;
    grandTotal = subtotal;
  } else {
    taxable = subtotal;
    gst = roundRupee(subtotal * rate100);
    grandTotal = subtotal + gst;
  }
  const split = gstSplit(gst, !!i.interState);

  const goodsNet = taxable - delivery - installation;
  const marginPercent = goodsNet > 0 ? ((goodsNet - totalCost) / goodsNet) * 100 : -100;
  const advanceDue = roundRupee(((s.advanceBase === "grandTotal" ? grandTotal : subtotal) * s.advancePercent) / 100);

  return {
    rawSqFt,
    chargedSqFt,
    materialPerSqFt: i.materialPerSqFt,
    labourPerSqFt: i.labourPerSqFt,
    overheadPerSqFt: i.overheadPerSqFt,
    hardwarePerItem,
    costPerSqFt,
    totalCost,
    storeRatePerSqFt: rate,
    hardwarePrice,
    listPrice,
    discountPercent,
    discount,
    deliveryCharge: delivery,
    installationCharge: installation,
    subtotal,
    taxable,
    gst,
    ...split,
    grandTotal,
    advanceDue,
    balanceDue: grandTotal - advanceDue,
    marginPercent,
    belowMinMargin: marginPercent < s.minMarginPercent,
    belowCost: goodsNet < totalCost,
  };
}
export type QuoteBreakdown = ReturnType<typeof priceQuote>;

/** Fields safe to show to non-admin roles. */
export function priceOnly(b: QuoteBreakdown) {
  return {
    rawSqFt: b.rawSqFt,
    chargedSqFt: b.chargedSqFt,
    storeRatePerSqFt: b.storeRatePerSqFt,
    hardwarePrice: b.hardwarePrice,
    listPrice: b.listPrice,
    discountPercent: b.discountPercent,
    discount: b.discount,
    deliveryCharge: b.deliveryCharge,
    installationCharge: b.installationCharge,
    subtotal: b.subtotal,
    taxable: b.taxable,
    gst: b.gst,
    cgst: b.cgst,
    sgst: b.sgst,
    igst: b.igst,
    grandTotal: b.grandTotal,
    advanceDue: b.advanceDue,
    balanceDue: b.balanceDue,
    belowMinMargin: b.belowMinMargin,
    belowCost: b.belowCost,
  };
}
export type PriceOnly = ReturnType<typeof priceOnly>;

/** Discount check: returns "ok" | "needsApproval" | "blocked". */
export function discountDecision(b: QuoteBreakdown, role: string, maxDiscountPercent: Record<string, number>) {
  if (role === "admin") return "ok" as const;
  if (b.belowCost) return "blocked" as const;
  const limit = maxDiscountPercent[role] ?? 0;
  if (b.discountPercent > limit || b.belowMinMargin) return "needsApproval" as const;
  return "ok" as const;
}
