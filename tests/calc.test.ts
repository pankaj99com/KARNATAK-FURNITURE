import { describe, expect, it } from "vitest";
import { roundHalfUp } from "@/lib/money";
import { discountDecision, labourPerSqFt, priceQuote, readyStockPrice, storeRatePerSqFt, type PricingSettings } from "@/lib/calc/pricing";
import { earnedAmount, issueQuantities, weightedAverageCost, workerBalance, workerRateSnapshot } from "@/lib/calc/production";
import {
  breakEvenSqFt,
  gstSummary,
  monthlyDepreciation,
  overheadRate,
  profitAndLoss,
  proRatedSalary,
  salaryFloor,
} from "@/lib/calc/finance";

const settings: PricingSettings = {
  method: "markupOnCost",
  markupPercent: 30,
  targetMarginPercent: 23,
  minMarginPercent: 15,
  roundTo: 10,
  advancePercent: 30,
  advanceBase: "grandTotal",
  gstEnabled: true,
  gstRatePercent: 18,
  priceIncludesGst: false,
};
const WARDROBE_STAGES = [250, 180, 150];
const wardrobe = { width: 8, height: 6, sides: 1, minSqFt: 40, materialPerSqFt: 220, labourPerSqFt: labourPerSqFt(WARDROBE_STAGES, 1), overheadPerSqFt: 40, settings };

describe("C1–C3 quotes", () => {
  it("C1 wardrobe, teak, 8×6, single side", () => {
    const q = priceQuote(wardrobe);
    expect(q.rawSqFt).toBe(48);
    expect(q.chargedSqFt).toBe(48);
    expect(q.costPerSqFt).toBe(840);
    expect(q.storeRatePerSqFt).toBe(1090);
    expect(q.subtotal).toBe(52320);
    expect(q.gst).toBe(9418);
    expect(q.cgst).toBe(4709);
    expect(q.sgst).toBe(4709);
    expect(q.grandTotal).toBe(61738);
    expect(q.advanceDue).toBe(18521);
    expect(q.balanceDue).toBe(43217);
  });
  it("C2 double-sided", () => {
    expect(priceQuote({ ...wardrobe, sides: 2 }).subtotal).toBe(104640);
  });
  it("C3 study table hits the minimum", () => {
    const q = priceQuote({ width: 3, height: 2, sides: 1, minSqFt: 15, materialPerSqFt: 90, labourPerSqFt: labourPerSqFt(WARDROBE_STAGES, 0.9), overheadPerSqFt: 40, settings });
    expect(q.rawSqFt).toBe(6);
    expect(q.chargedSqFt).toBe(15);
    expect(q.labourPerSqFt).toBeCloseTo(522);
    expect(q.costPerSqFt).toBeCloseTo(652);
    expect(q.storeRatePerSqFt).toBe(850);
    expect(q.subtotal).toBe(12750);
  });
});

describe("C4–C6 pricing modes and rounding", () => {
  it("C4 margin on price", () => {
    expect(storeRatePerSqFt(840, { ...settings, method: "marginOnPrice" })).toBe(1090);
  });
  it("C5 half-up rounding", () => {
    expect(roundHalfUp(1095, 10)).toBe(1100);
    expect(roundHalfUp(1094.99, 10)).toBe(1090);
    expect(roundHalfUp(847.6, 10)).toBe(850);
  });
  it("C6 ready stock", () => {
    expect(readyStockPrice(18700, settings)).toBe(24310);
  });
});

describe("C7–C9 production", () => {
  it("C7 worker pay keeps its snapshot", () => {
    const snapshot = workerRateSnapshot(250, 1.0);
    const record = { earned: earnedAmount(412, snapshot) };
    expect(record.earned).toBe(103000);
    const newRate = workerRateSnapshot(300, 1.0); // later rate change
    expect(newRate).toBe(300);
    expect(record.earned).toBe(103000);
    expect(workerRateSnapshot(250, 1.3)).toBe(325);
  });
  it("C8 worker balance", () => {
    expect(workerBalance([103000], [60000], [10000])).toBe(33000);
  });
  it("C9 weighted average stock", () => {
    const avg = weightedAverageCost(100, 200, 100, 240);
    expect(avg).toBe(220);
    expect(48 * avg).toBe(10560);
    expect((200 - 48) * avg).toBe(33440);
  });
  it("issues board on raw sq ft with wastage, plus BOM lines", () => {
    const lines = issueQuantities({
      boardMaterialId: "teak",
      rawSqFt: 48,
      qty: 1,
      wastagePercent: { teak: 10 },
      bom: [{ materialId: "wardrobe-kit", basis: "perItem", quantity: 1 }],
    });
    expect(lines.find((l) => l.materialId === "teak")?.quantity).toBeCloseTo(52.8);
    expect(lines.find((l) => l.materialId === "wardrobe-kit")?.quantity).toBe(1);
  });
});

describe("C10–C16 finance", () => {
  it("C10 overhead allocation and fallback", () => {
    expect(overheadRate({ overheads: 438000, sqFtDelivered: 1200, defaultRate: 40 })).toEqual({ rate: 365, source: "allocated" });
    expect(overheadRate({ overheads: 438000, sqFtDelivered: 0, defaultRate: 40 })).toEqual({ rate: 40, source: "default" });
  });
  it("C11 depreciation", () => {
    const asset = { cost: 300000, salvageValue: 0, usefulLifeMonths: 60, purchaseDate: "2026-01-15" };
    expect(monthlyDepreciation(asset, "2026-06")).toBe(5000);
    expect(monthlyDepreciation(asset, "2025-12")).toBe(0);
    expect(monthlyDepreciation(asset, "2031-01")).toBe(0);
  });
  it("C12 discount and margin guard", () => {
    const five = priceQuote({ ...wardrobe, discountPercent: 5 });
    expect(five.subtotal).toBe(49704);
    expect(five.totalCost).toBe(40320);
    expect(five.marginPercent).toBeCloseTo(18.9, 1);
    expect(discountDecision(five, "sales", { sales: 5 })).toBe("ok");
    const ten = priceQuote({ ...wardrobe, discountPercent: 10 });
    expect(discountDecision(ten, "sales", { sales: 5 })).toBe("needsApproval");
    const big = priceQuote({ ...wardrobe, discountPercent: 25 });
    expect(big.subtotal).toBe(39240);
    expect(discountDecision(big, "sales", { sales: 5 })).toBe("blocked");
    expect(discountDecision(big, "admin", { sales: 5 })).toBe("ok");
  });
  it("C13 P&L and break-even revenue", () => {
    const p = profitAndLoss({ revenue: 1840000, materialCost: 920000, labourCost: 225900, overheads: 169000 + 269000 });
    expect(p.grossProfit).toBe(694100);
    expect(p.netProfit).toBe(256100);
    expect(p.netMarginPercent).toBeCloseTo(13.9, 1);
    expect(Math.round(p.breakEvenRevenue!)).toBe(1161101);
  });
  it("C14 break-even sq ft", () => {
    expect(breakEvenSqFt({ overheads: 438000, ratePerSqFt: 1090, materialPerSqFt: 220, labourPerSqFt: 580 })).toBe(1511);
    expect(breakEvenSqFt({ overheads: 1, ratePerSqFt: 500, materialPerSqFt: 300, labourPerSqFt: 300 })).toBeNull();
  });
  it("C15 salary floor and pro-rating", () => {
    const floors = { workingDaysPerMonth: 26, unskilledDaily: 938.73, semiSkilledDaily: 1028.64, skilledDaily: 1127.54 };
    expect(salaryFloor(floors, "semiSkilled")).toBe(26745);
    expect(20000 < salaryFloor(floors, "semiSkilled")).toBe(true);
    expect(proRatedSalary(30000, "2026-11", "2026-11-16")).toBe(15000);
    expect(proRatedSalary(30000, "2026-11", "2026-01-01", "2026-11-15")).toBe(15000);
  });
  it("C16 GST summary and inter-state split", () => {
    expect(gstSummary({ outputGst: 9418, inputGst: 3960 }).netPayable).toBe(5458);
    expect(gstSummary({ outputGst: 1000, inputGst: 3960 }).creditCarriedForward).toBe(2960);
    const inter = priceQuote({ ...wardrobe, interState: true });
    expect(inter.igst).toBe(9418);
    expect(inter.cgst).toBe(0);
  });
});
