import { describe, expect, it } from "vitest";
import { locateColumns, parseAmount, parseCsv, unitOf } from "@/lib/table";

describe("I1 reading Tally exports", () => {
  it("parses Indian-format amounts with Dr/Cr and brackets", () => {
    expect(parseAmount("1,23,456.50 Dr")).toEqual({ n: 123456.5, side: "Dr" });
    expect(parseAmount("2,000.00 Cr")).toEqual({ n: 2000, side: "Cr" });
    expect(parseAmount("(500)")?.n).toBe(-500);
    expect(parseAmount("-75.25")?.n).toBe(-75.25);
    expect(parseAmount("10.000 Nos")?.n).toBe(10);
    expect(parseAmount("")).toBeNull();
    expect(unitOf("10.000 Nos")).toBe("Nos");
  });

  it("finds a header split over two rows (Closing Balance / Debit | Credit) below the title rows", () => {
    const rows = [
      ["KARNATAKA FURNITURE AND FURNISHING"],
      ["Trial Balance"],
      ["1-Apr-25 to 31-Mar-26"],
      ["Particulars", "Closing Balance", null],
      [null, "Debit", "Credit"],
      ["Capital Account", null, "5,00,000.00"],
    ];
    const hit = locateColumns(
      rows,
      [
        { key: "name", match: (l) => l.includes("particulars") },
        { key: "dr", match: (l) => l.includes("debit") },
        { key: "cr", match: (l) => l.includes("credit") },
      ],
      ["name", "dr", "cr"],
    );
    expect(hit).toEqual({ cols: { name: 0, dr: 1, cr: 2 }, dataStart: 5 });
  });

  it("reads CSV with quotes, commas and a BOM", () => {
    expect(parseCsv('\uFEFFLedger,Debit\r\n"Ravi, Hosur","1,200"\r\nCash,50\n')).toEqual([
      ["Ledger", "Debit"],
      ["Ravi, Hosur", "1,200"],
      ["Cash", "50"],
    ]);
  });
});
