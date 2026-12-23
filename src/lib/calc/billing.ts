/** Pure GST bill maths. All amounts in paise (integers). Shared by the bill form (live totals) and the server. */

export type BillLineInput = {
  quantity: number;
  ratePaise: number;
  discountPercent?: number;
  gstRatePercent: number;
};

export type BillLineResult = {
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
};

export type BillTotals = {
  lines: BillLineResult[];
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  totalPaise: number;
};

/**
 * Per line: gross = qty × rate; discount = gross × disc%; amount = gross − discount.
 * When rates include GST, taxable = amount ÷ (1 + rate); otherwise taxable = amount.
 * GST is IGST for inter-state supply, else split into equal CGST + SGST (odd paisa goes to SGST).
 * The bill total is rounded to the nearest rupee; the difference is the round-off.
 */
export function computeBill(lines: BillLineInput[], opts: { interState: boolean; ratesIncludeGst?: boolean; roundToRupee?: boolean }): BillTotals {
  const out: BillLineResult[] = lines.map((l) => {
    const gross = Math.round(l.quantity * l.ratePaise);
    const discount = Math.round((gross * (l.discountPercent ?? 0)) / 100);
    const amount = gross - discount;
    const r = l.gstRatePercent / 100;
    const taxable = opts.ratesIncludeGst ? Math.round(amount / (1 + r)) : amount;
    const gst = opts.ratesIncludeGst ? amount - taxable : Math.round(taxable * r);
    const igst = opts.interState ? gst : 0;
    const cgst = opts.interState ? 0 : Math.floor(gst / 2);
    const sgst = opts.interState ? 0 : gst - cgst;
    return { grossPaise: gross, discountPaise: discount, taxablePaise: taxable, cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst, totalPaise: taxable + gst };
  });
  const sum = (k: keyof BillLineResult) => out.reduce((s, l) => s + l[k], 0);
  const exact = sum("totalPaise");
  const total = opts.roundToRupee === false ? exact : Math.round(exact / 100) * 100;
  return {
    lines: out,
    grossPaise: sum("grossPaise"),
    discountPaise: sum("discountPaise"),
    taxablePaise: sum("taxablePaise"),
    cgstPaise: sum("cgstPaise"),
    sgstPaise: sum("sgstPaise"),
    igstPaise: sum("igstPaise"),
    roundOffPaise: total - exact,
    totalPaise: total,
  };
}

/** Indian-style amount in words, e.g. 123456 → "One Lakh Twenty Three Thousand Four Hundred Fifty Six". */
export function rupeesInWords(paise: number): string {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? " " + ones[n % 10] : ""}`);
  const three = (n: number) => `${n >= 100 ? ones[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " : "") : ""}${n % 100 ? two(n % 100) : ""}`;
  const words = (n: number): string => {
    if (n === 0) return "Zero";
    const parts: string[] = [];
    const crore = Math.floor(n / 1e7);
    const lakh = Math.floor((n % 1e7) / 1e5);
    const thousand = Math.floor((n % 1e5) / 1e3);
    const rest = n % 1e3;
    if (crore) parts.push(`${words(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (rest) parts.push(three(rest));
    return parts.join(" ");
  };
  const abs = Math.abs(Math.round(paise));
  const r = Math.floor(abs / 100);
  const p = abs % 100;
  return `Rupees ${words(r)}${p ? ` and ${two(p)} Paise` : ""} Only`;
}
