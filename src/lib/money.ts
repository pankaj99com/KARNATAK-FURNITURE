/** Money is stored as integer paise (1/100 of the currency unit). Calculations use rupees. */

export const toPaise = (rupees: number): number => Math.round(rupees * 100);
export const toRupees = (paise: number): number => paise / 100;

/** Round half-up to the nearest `step` (epsilon guards float noise like 847.6000000001). */
export function roundHalfUp(x: number, step = 1): number {
  const q = x / step;
  return Math.floor(q + 0.5 + 1e-9) * step;
}
export const roundRupee = (x: number) => roundHalfUp(x, 1);

export type MoneyFormat = { numberLocale: string; currencySymbol: string };

export function formatMoney(rupees: number, f: MoneyFormat, decimals = 0): string {
  const n = new Intl.NumberFormat(f.numberLocale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(rupees));
  return `${rupees < 0 ? "-" : ""}${f.currencySymbol}${n}`;
}

export const formatPaise = (paise: number, f: MoneyFormat, decimals = 0) => formatMoney(paise / 100, f, decimals);

export function formatNumber(n: number, locale: string, decimals = 1): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: decimals }).format(n);
}
