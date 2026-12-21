import { roundRupee } from "../money";
import type { SkillLevel } from "../config";

/** Month helpers use "YYYY-MM". */
export const monthKey = (d: Date | string) => (typeof d === "string" ? d.slice(0, 7) : d.toISOString().slice(0, 7));
export function daysInMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export function addMonths(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
export const monthStart = (month: string) => `${month}-01`;
export const monthEnd = (month: string) => `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;

/** Salary pro-rated by days employed in the month (join/leave dates inclusive). */
export function proRatedSalary(monthlySalary: number, month: string, joinDate: string, leaveDate?: string | null) {
  const start = monthStart(month);
  const end = monthEnd(month);
  const from = joinDate > start ? joinDate : start;
  const to = leaveDate && leaveDate < end ? leaveDate : end;
  if (from > to) return 0;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  return roundRupee((monthlySalary * days) / daysInMonth(month));
}

export type SalaryFloors = { workingDaysPerMonth: number; unskilledDaily: number; semiSkilledDaily: number; skilledDaily: number };

export function salaryFloor(floors: SalaryFloors, level: SkillLevel) {
  const daily = { unskilled: floors.unskilledDaily, semiSkilled: floors.semiSkilledDaily, skilled: floors.skilledDaily }[level];
  return roundRupee(daily * floors.workingDaysPerMonth);
}

export function monthlyDepreciation(
  a: { cost: number; salvageValue: number; usefulLifeMonths: number; purchaseDate: string; disposedDate?: string | null },
  month: string,
) {
  const first = monthKey(a.purchaseDate);
  const last = addMonths(first, a.usefulLifeMonths - 1);
  if (month < first || month > last) return 0;
  if (a.disposedDate && month > monthKey(a.disposedDate)) return 0;
  return (a.cost - a.salvageValue) / a.usefulLifeMonths;
}

/** Overhead per sq ft from previous complete month(s); falls back to the default. */
export function overheadRate(i: { overheads: number; sqFtDelivered: number; defaultRate: number }) {
  if (i.sqFtDelivered <= 0) return { rate: i.defaultRate, source: "default" as const };
  return { rate: i.overheads / i.sqFtDelivered, source: "allocated" as const };
}

export function profitAndLoss(i: { revenue: number; materialCost: number; labourCost: number; overheads: number }) {
  const grossProfit = i.revenue - i.materialCost - i.labourCost;
  const netProfit = grossProfit - i.overheads;
  const pct = (x: number) => (i.revenue > 0 ? (x / i.revenue) * 100 : 0);
  const breakEvenRevenue = grossProfit > 0 && i.revenue > 0 ? i.overheads / (grossProfit / i.revenue) : null;
  return {
    ...i,
    grossProfit,
    netProfit,
    grossMarginPercent: pct(grossProfit),
    netMarginPercent: pct(netProfit),
    breakEvenRevenue,
  };
}

export function breakEvenSqFt(i: { overheads: number; ratePerSqFt: number; materialPerSqFt: number; labourPerSqFt: number }) {
  const contribution = i.ratePerSqFt - i.materialPerSqFt - i.labourPerSqFt;
  if (contribution <= 0) return null;
  return Math.ceil(i.overheads / contribution - 1e-9);
}

export function gstSummary(i: { outputGst: number; inputGst: number }) {
  const net = i.outputGst - i.inputGst;
  return { ...i, netPayable: Math.max(net, 0), creditCarriedForward: Math.max(-net, 0) };
}

/** Receivables ageing bucket by days since dispatch. */
export function ageingBucket(days: number) {
  if (days <= 7) return "0-7";
  if (days <= 30) return "8-30";
  if (days <= 60) return "31-60";
  return "60+";
}

export function financialYear(date: string, startMonth: number) {
  const [y, m] = date.split("-").map(Number);
  const startYear = m >= startMonth ? y : y - 1;
  return `${String(startYear).slice(2)}-${String(startYear + 1).slice(2)}`;
}
