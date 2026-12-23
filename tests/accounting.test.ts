import { describe, expect, it } from "vitest";
import { computeBill, rupeesInWords } from "@/lib/calc/billing";
import { balanceSheet, profitAndLossStatement, trialBalance, type GroupRow } from "@/lib/calc/accounts";
import { stateCodeOf } from "@/lib/gst-states";
import { normaliseEntries } from "@/server/ledger";
import { can } from "@/lib/permissions";

describe("A1 GST bill maths", () => {
  it("splits intra-state GST into CGST + SGST and rounds the total to the rupee", () => {
    const b = computeBill(
      [
        { quantity: 2, ratePaise: 1_234_550, discountPercent: 10, gstRatePercent: 18 },
        { quantity: 1, ratePaise: 99_900, gstRatePercent: 5 },
      ],
      { interState: false },
    );
    // Line 1: 24,691.00 − 2,469.10 = 22,221.90 taxable; 18% = 3,999.94 (1,999.97 + 1,999.97)
    expect(b.lines[0]).toMatchObject({ grossPaise: 2_469_100, discountPaise: 246_910, taxablePaise: 2_222_190, cgstPaise: 199_997, sgstPaise: 199_997, igstPaise: 0 });
    // Line 2: 999.00 + 5% = 49.95 → odd paisa goes to SGST
    expect(b.lines[1]).toMatchObject({ taxablePaise: 99_900, cgstPaise: 2_497, sgstPaise: 2_498 });
    const exact = 2_222_190 + 399_994 + 99_900 + 4_995;
    expect(b.totalPaise % 100).toBe(0);
    expect(b.totalPaise - exact).toBe(b.roundOffPaise);
    expect(Math.abs(b.roundOffPaise)).toBeLessThanOrEqual(50);
  });

  it("uses IGST for inter-state supply and backs tax out of GST-inclusive rates", () => {
    const b = computeBill([{ quantity: 1, ratePaise: 118_000, gstRatePercent: 18 }], { interState: true, ratesIncludeGst: true });
    expect(b.taxablePaise).toBe(100_000);
    expect(b.igstPaise).toBe(18_000);
    expect(b.cgstPaise + b.sgstPaise).toBe(0);
    expect(b.totalPaise).toBe(118_000);
  });

  it("writes amounts in Indian words", () => {
    expect(rupeesInWords(12_345_650)).toBe("Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only");
    expect(rupeesInWords(1_00_00_000_00)).toBe("Rupees One Crore Only");
  });

  it("derives the state code from GSTIN first, then the state name", () => {
    expect(stateCodeOf("Kerala", "29CTPPP6606K1ZV")).toBe("29");
    expect(stateCodeOf("Tamil Nadu")).toBe("33");
    expect(stateCodeOf("Orissa")).toBe("21");
    expect(stateCodeOf("Atlantis")).toBeNull();
  });
});

describe("A2 double entry", () => {
  it("rejects unbalanced vouchers and nets negative amounts to the other side", () => {
    expect(() => normaliseEntries([{ ledgerId: 1, dr: 100 }, { ledgerId: 2, cr: 90 }])).toThrow(/not balanced/);
    const n = normaliseEntries([{ ledgerId: 1, dr: 100 }, { ledgerId: 2, cr: 100 }, { ledgerId: 3, cr: -5 }, { ledgerId: 4, cr: 5 }, { ledgerId: 5, dr: 0 }]);
    expect(n.entries).toHaveLength(4);
    expect(n.entries.find((e) => e.ledgerId === 3)).toMatchObject({ dr: 5, cr: 0 });
    expect(n.amount).toBe(105);
  });
});

describe("A3 Tally statements", () => {
  const G: GroupRow[] = [
    { id: 1, name: "Capital Account", parentId: null, nature: "liability", affectsGrossProfit: false },
    { id: 2, name: "Current Assets", parentId: null, nature: "asset", affectsGrossProfit: false },
    { id: 3, name: "Cash-in-Hand", parentId: 2, nature: "asset", affectsGrossProfit: false },
    { id: 4, name: "Sundry Debtors", parentId: 2, nature: "asset", affectsGrossProfit: false },
    { id: 5, name: "Sales Accounts", parentId: null, nature: "income", affectsGrossProfit: true },
    { id: 6, name: "Purchase Accounts", parentId: null, nature: "expense", affectsGrossProfit: true },
    { id: 7, name: "Indirect Expenses", parentId: null, nature: "expense", affectsGrossProfit: false },
    { id: 8, name: "Current Liabilities", parentId: null, nature: "liability", affectsGrossProfit: false },
  ];
  // Capital 50,000 Cr (opening, cash Dr 50,000 opening). Bought 30,000; sold 40,000 on credit, 10,000 received; rent 5,000.
  const bals = [
    { ledgerId: 1, name: "Capital", groupId: 1, balance: -50_000 },
    { ledgerId: 2, name: "Cash", groupId: 3, balance: 50_000 - 30_000 + 10_000 - 5_000 },
    { ledgerId: 3, name: "Ravi", groupId: 4, balance: 30_000 },
    { ledgerId: 4, name: "Sales A/c", groupId: 5, balance: -40_000 },
    { ledgerId: 5, name: "Purchase A/c", groupId: 6, balance: 30_000 },
    { ledgerId: 6, name: "Rent", groupId: 7, balance: 5_000 },
  ];

  it("computes gross and net profit with stock", () => {
    const pl = profitAndLossStatement(G, bals.slice(3), 0, 12_000);
    expect(pl.grossProfit).toBe(40_000 + 12_000 - 30_000);
    expect(pl.netProfit).toBe(22_000 - 5_000);
  });

  it("balance sheet balances, showing any opening difference like Tally", () => {
    const bs = balanceSheet(G, bals, 12_000, 0, 0);
    expect(bs.totalAssets).toBe(bs.totalLiabilities);
    expect(bs.totalAssets).toBe(25_000 + 30_000 + 12_000);
    // Opening stock of 4,000 entered without a voucher appears as a difference.
    const withOpening = balanceSheet(G, bals, 16_000, 4_000, 0);
    expect(withOpening.totalAssets).toBe(withOpening.totalLiabilities);
    expect(withOpening.liabilities.find((l) => l.name === "Difference in opening balances")?.amount).toBe(4_000);
  });

  it("trial balance totals agree", () => {
    const tb = trialBalance(G, bals);
    expect(tb.dr).toBe(tb.cr);
    expect(tb.rows.find((r) => r.name === "Current Assets")?.amount).toBe(55_000);
  });
});

describe("A4 roles", () => {
  it("cashier bills but cannot see the books; accountant can", () => {
    expect(can("cashier", "billing.sale")).toBe(true);
    expect(can("cashier", "accounts.view")).toBe(false);
    expect(can("cashier", "billing.cancel")).toBe(false);
    expect(can("accounts", "accounts.manage")).toBe(true);
    expect(can("accounts", "accounts.import")).toBe(false);
    expect(can("store", "billing.purchase")).toBe(true);
    expect(can("store", "billing.sale")).toBe(false);
  });
});
