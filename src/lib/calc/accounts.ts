/** Tally-style statements from a group tree and ledger balances. Amounts in paise; balance > 0 = Dr, < 0 = Cr. */

export type Nature = "asset" | "liability" | "income" | "expense";
export type GroupRow = { id: number; name: string; parentId: number | null; nature: Nature; affectsGrossProfit: boolean; sort?: number };
export type LedgerBal = { ledgerId: number; name: string; groupId: number; balance: number };

/** Tally's predefined groups. Primary groups have no parent. */
export const TALLY_GROUPS: { name: string; parent: string | null; nature: Nature; gp?: boolean }[] = [
  { name: "Capital Account", parent: null, nature: "liability" },
  { name: "Loans (Liability)", parent: null, nature: "liability" },
  { name: "Current Liabilities", parent: null, nature: "liability" },
  { name: "Branch / Divisions", parent: null, nature: "liability" },
  { name: "Suspense A/c", parent: null, nature: "liability" },
  { name: "Fixed Assets", parent: null, nature: "asset" },
  { name: "Investments", parent: null, nature: "asset" },
  { name: "Current Assets", parent: null, nature: "asset" },
  { name: "Misc. Expenses (ASSET)", parent: null, nature: "asset" },
  { name: "Sales Accounts", parent: null, nature: "income", gp: true },
  { name: "Direct Incomes", parent: null, nature: "income", gp: true },
  { name: "Indirect Incomes", parent: null, nature: "income" },
  { name: "Purchase Accounts", parent: null, nature: "expense", gp: true },
  { name: "Direct Expenses", parent: null, nature: "expense", gp: true },
  { name: "Indirect Expenses", parent: null, nature: "expense" },
  { name: "Reserves & Surplus", parent: "Capital Account", nature: "liability" },
  { name: "Bank OD A/c", parent: "Loans (Liability)", nature: "liability" },
  { name: "Secured Loans", parent: "Loans (Liability)", nature: "liability" },
  { name: "Unsecured Loans", parent: "Loans (Liability)", nature: "liability" },
  { name: "Duties & Taxes", parent: "Current Liabilities", nature: "liability" },
  { name: "Provisions", parent: "Current Liabilities", nature: "liability" },
  { name: "Sundry Creditors", parent: "Current Liabilities", nature: "liability" },
  { name: "Workers (Piece-rate)", parent: "Current Liabilities", nature: "liability" },
  { name: "Bank Accounts", parent: "Current Assets", nature: "asset" },
  { name: "Cash-in-Hand", parent: "Current Assets", nature: "asset" },
  { name: "Deposits (Asset)", parent: "Current Assets", nature: "asset" },
  { name: "Loans & Advances (Asset)", parent: "Current Assets", nature: "asset" },
  { name: "Stock-in-Hand", parent: "Current Assets", nature: "asset" },
  { name: "Sundry Debtors", parent: "Current Assets", nature: "asset" },
];

export function primaryMap(groups: GroupRow[]) {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const primary = new Map<number, GroupRow>();
  for (const g of groups) {
    let p = g;
    const seen = new Set<number>();
    while (p.parentId != null && byId.has(p.parentId) && !seen.has(p.id)) {
      seen.add(p.id);
      p = byId.get(p.parentId)!;
    }
    primary.set(g.id, p);
  }
  return primary;
}

/** Total balance of every group including all sub-groups. */
export function groupTotals(groups: GroupRow[], bals: LedgerBal[]) {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const totals = new Map<number, number>(groups.map((g) => [g.id, 0]));
  for (const b of bals) {
    let gid: number | null = b.groupId;
    const seen = new Set<number>();
    while (gid != null && byId.has(gid) && !seen.has(gid)) {
      seen.add(gid);
      totals.set(gid, (totals.get(gid) ?? 0) + b.balance);
      gid = byId.get(gid)!.parentId;
    }
  }
  return totals;
}

export type StatementLine = { name: string; amount: number; groupId?: number; ledgerId?: number; children?: StatementLine[] };

/** A primary group with its immediate sub-groups and ledgers (Tally "condensed" view). `sign` turns Cr balances positive. */
function groupLine(g: GroupRow, groups: GroupRow[], bals: LedgerBal[], totals: Map<number, number>, sign: 1 | -1): StatementLine {
  const subs = groups
    .filter((x) => x.parentId === g.id)
    .map((x) => ({ name: x.name, amount: sign * (totals.get(x.id) ?? 0), groupId: x.id }))
    .filter((x) => x.amount !== 0);
  const leds = bals.filter((b) => b.groupId === g.id && b.balance !== 0).map((b) => ({ name: b.name, amount: sign * b.balance, ledgerId: b.ledgerId }));
  return { name: g.name, amount: sign * (totals.get(g.id) ?? 0), groupId: g.id, children: [...subs, ...leds] };
}

const roots = (groups: GroupRow[], pred: (g: GroupRow) => boolean) =>
  groups.filter((g) => g.parentId == null && pred(g)).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name));

export function trialBalance(groups: GroupRow[], bals: LedgerBal[], openingDiff = 0) {
  const totals = groupTotals(groups, bals);
  const rows = roots(groups, () => true)
    .map((g) => ({ ...groupLine(g, groups, bals, totals, 1) }))
    .filter((r) => r.amount !== 0 || (r.children?.length ?? 0) > 0);
  const dr = bals.reduce((s, b) => s + Math.max(b.balance, 0), 0);
  const cr = bals.reduce((s, b) => s + Math.max(-b.balance, 0), 0);
  return { rows, dr, cr, openingDiff };
}

/**
 * Trading + P&L in Tally layout. `bals` must be the period movement of income/expense ledgers.
 * Gross profit = sales + direct incomes + closing stock − opening stock − purchases − direct expenses.
 */
export function profitAndLossStatement(groups: GroupRow[], bals: LedgerBal[], openingStock: number, closingStock: number) {
  const totals = groupTotals(groups, bals);
  const tradingDr = roots(groups, (g) => g.nature === "expense" && g.affectsGrossProfit).map((g) => groupLine(g, groups, bals, totals, 1));
  const tradingCr = roots(groups, (g) => g.nature === "income" && g.affectsGrossProfit).map((g) => groupLine(g, groups, bals, totals, -1));
  const plDr = roots(groups, (g) => g.nature === "expense" && !g.affectsGrossProfit).map((g) => groupLine(g, groups, bals, totals, 1));
  const plCr = roots(groups, (g) => g.nature === "income" && !g.affectsGrossProfit).map((g) => groupLine(g, groups, bals, totals, -1));
  const s = (l: StatementLine[]) => l.reduce((a, x) => a + x.amount, 0);
  const grossProfit = s(tradingCr) + closingStock - openingStock - s(tradingDr);
  const netProfit = grossProfit + s(plCr) - s(plDr);
  return {
    trading: { debit: [{ name: "Opening Stock", amount: openingStock }, ...tradingDr], credit: [...tradingCr, { name: "Closing Stock", amount: closingStock }] },
    pl: { debit: plDr, credit: plCr },
    grossProfit,
    netProfit,
    sales: s(tradingCr.filter((x) => x.name === "Sales Accounts")),
  };
}

/**
 * Balance sheet as at a date. `bals` are cumulative balances (incl. opening) of all ledgers.
 * Profit = cumulative P&L (closing stock − opening stock entered as opening). Any Dr/Cr mismatch of
 * opening balances (incl. opening stock) is shown as "Difference in opening balances", as Tally does.
 */
export function balanceSheet(groups: GroupRow[], bals: LedgerBal[], closingStock: number, openingStock: number, openingBalanceSum: number) {
  const primary = primaryMap(groups);
  const bsBals = bals.filter((b) => {
    const n = primary.get(b.groupId)?.nature;
    return n === "asset" || n === "liability";
  });
  const plBals = bals.filter((b) => {
    const n = primary.get(b.groupId)?.nature;
    return n === "income" || n === "expense";
  });
  const pl = profitAndLossStatement(groups, plBals, openingStock, closingStock);
  const totals = groupTotals(groups, bsBals);
  const liabilities = roots(groups, (g) => g.nature === "liability")
    .map((g) => groupLine(g, groups, bsBals, totals, -1))
    .filter((x) => x.amount !== 0 || (x.children?.length ?? 0) > 0);
  const assets = roots(groups, (g) => g.nature === "asset")
    .map((g) => groupLine(g, groups, bsBals, totals, 1))
    .filter((x) => x.amount !== 0 || (x.children?.length ?? 0) > 0);
  liabilities.push({ name: "Profit & Loss A/c (current)", amount: pl.netProfit });
  const stockIdx = assets.findIndex((a) => a.name === "Current Assets");
  if (closingStock) {
    if (stockIdx >= 0) {
      assets[stockIdx] = { ...assets[stockIdx], amount: assets[stockIdx].amount + closingStock, children: [{ name: "Closing Stock", amount: closingStock }, ...(assets[stockIdx].children ?? [])] };
    } else assets.push({ name: "Closing Stock", amount: closingStock });
  }
  const diff = openingBalanceSum + openingStock;
  if (diff !== 0) liabilities.push({ name: "Difference in opening balances", amount: diff });
  const sum = (l: StatementLine[]) => l.reduce((a, x) => a + x.amount, 0);
  return { liabilities, assets, totalLiabilities: sum(liabilities), totalAssets: sum(assets), netProfit: pl.netProfit };
}
