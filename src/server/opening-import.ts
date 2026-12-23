/**
 * Opening balances from a ledger-wise Trial Balance (Tally Excel export, Tally XML converted to Excel, or our CSV template).
 * Sets each ledger's opening balance; re-uploading the same file gives the same result.
 */
import { sql } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import { primaryMap } from "@/lib/calc/accounts";
import { locateColumns, norm, parseAmount, type ColumnSpec, type Sheet } from "@/lib/table";
import { ensureChartOfAccounts, sysLedger } from "./ledger";

export type OpeningOptions = {
  /** For a single signed amount column: Tally XML stores debits as negative numbers. */
  signedMeans: "negativeIsDr" | "positiveIsDr";
  /** Close income/expense balances into Profit & Loss A/c, as Tally does at the start of a year. */
  closeProfitAndLoss: boolean;
  /** Create ledgers that are not in the app yet (needs a Group column). */
  createMissing: boolean;
  preview: boolean;
};

export type OpeningSummary = {
  sheet: string;
  rows: number;
  updated: number;
  created: number;
  groupRowsSkipped: number;
  stockLines: string[];
  unmatched: string[];
  totalDr: number;
  totalCr: number;
  toProfitAndLoss: number;
  sample: { name: string; balance: number }[];
};

type Key = "name" | "group" | "dr" | "cr" | "amount";
const SPEC: ColumnSpec<Key> = [
  { key: "name", match: (l) => /particulars|ledgername|dspdispname|dspaccname|accountname/.test(l) || l === "ledger" || l === "name" || l.endsWith("name") },
  { key: "group", match: (l) => /^(group|under|parent|groupname)$/.test(l) || l.endsWith("parent") },
  { key: "dr", match: (l) => /debit|cldramt|^dr$|dramta?$/.test(l) },
  { key: "cr", match: (l) => /credit|clcramt|^cr$|cramta?$/.test(l) },
  { key: "amount", match: (l) => /amount|balance|mainamt|subamt|value|clamta?$/.test(l) },
];

const SKIP = /^(grandtotal|total|difference|differenceinopeningbalances)$/;

class Rollback extends Error {}

export async function importOpeningBalances(db: DB, sheets: Sheet[], opts: OpeningOptions): Promise<OpeningSummary> {
  let found: { sheet: Sheet; cols: Partial<Record<Key, number>>; dataStart: number } | null = null;
  for (const sheet of sheets) {
    const hit = locateColumns(sheet.rows, SPEC, ["name", "dr", "cr"]) ?? locateColumns(sheet.rows, SPEC, ["name", "amount"]);
    if (hit) {
      found = { sheet, ...hit };
      break;
    }
  }
  if (!found) throw new Error('Could not find the columns. The file needs a ledger name column ("Particulars" or "Ledger") and either Debit + Credit columns or one Amount/Balance column.');
  const { sheet, cols, dataStart } = found;
  const cell = (r: (string | null)[], k: Key) => (cols[k] == null ? null : r[cols[k]!]);

  const out: OpeningSummary = { sheet: sheet.name, rows: 0, updated: 0, created: 0, groupRowsSkipped: 0, stockLines: [], unmatched: [], totalDr: 0, totalCr: 0, toProfitAndLoss: 0, sample: [] };
  try {
    await db.transaction(async (tx) => {
      await ensureChartOfAccounts(tx);
      const groups = await tx.select().from(s.accountGroups);
      const groupByName = new Map(groups.map((g) => [norm(g.name), g]));
      const primary = primaryMap(groups);
      const ledgers = await tx.select({ id: s.ledgers.id, name: s.ledgers.name, groupId: s.ledgers.groupId, system: s.ledgers.system }).from(s.ledgers);
      const byName = new Map(ledgers.map((l) => [norm(l.name), l]));
      const stockGroup = groups.find((g) => g.name === "Stock-in-Hand")?.id;
      const plLedger = await sysLedger(tx, "pl");

      const values = new Map<number, number>();
      let plExplicit: number | null = null;
      let plAccum = 0;
      for (const r of sheet.rows.slice(dataStart)) {
        const name = String(cell(r, "name") ?? "").trim();
        const key = norm(name);
        if (!key || SKIP.test(key)) continue;
        let bal: number | null = null;
        if (cols.dr != null || cols.cr != null) {
          const dr = parseAmount(cell(r, "dr"));
          const cr = parseAmount(cell(r, "cr"));
          if (dr || cr) bal = Math.abs(dr?.n ?? 0) - Math.abs(cr?.n ?? 0);
        } else {
          const a = parseAmount(cell(r, "amount"));
          if (a) bal = a.side ? (a.side === "Dr" ? 1 : -1) * Math.abs(a.n) : opts.signedMeans === "negativeIsDr" ? -a.n : a.n;
        }
        let led = byName.get(key);
        if (!led && groupByName.has(key)) {
          out.groupRowsSkipped++;
          continue;
        }
        if (/^(opening|closing)stock$/.test(key) || (led && led.groupId === stockGroup)) {
          out.stockLines.push(`${name}${bal != null ? ` ${Math.abs(bal).toLocaleString("en-IN")} ${bal >= 0 ? "Dr" : "Cr"}` : ""}`);
          continue;
        }
        if (bal == null) continue;
        out.rows++;
        if (!led) {
          const g = groupByName.get(norm(cell(r, "group")));
          if (!opts.createMissing || !g) {
            out.unmatched.push(name);
            continue;
          }
          const [row] = await tx.insert(s.ledgers).values({ name, groupId: g.id, mailingName: name }).returning({ id: s.ledgers.id, name: s.ledgers.name, groupId: s.ledgers.groupId, system: s.ledgers.system });
          led = row;
          byName.set(key, row);
          out.created++;
        }
        const paise = Math.round(bal * 100);
        if (paise > 0) out.totalDr += paise;
        else out.totalCr -= paise;
        if (led.id === plLedger) {
          plExplicit = (plExplicit ?? 0) + paise;
          continue;
        }
        const nature = primary.get(led.groupId)?.nature;
        if (opts.closeProfitAndLoss && (nature === "income" || nature === "expense")) {
          plAccum += paise;
          values.set(led.id, 0);
        } else values.set(led.id, (values.get(led.id) ?? 0) + paise);
        if (out.sample.length < 8) out.sample.push({ name: led.name, balance: paise });
      }
      if (plExplicit != null || plAccum !== 0) values.set(plLedger, (plExplicit ?? 0) + plAccum);
      out.toProfitAndLoss = plAccum;

      const entries = [...values.entries()];
      for (let i = 0; i < entries.length; i += 500) {
        const chunk = entries.slice(i, i + 500);
        await tx.execute(sql`update ledgers set opening_paise = v.o from (values ${sql.join(
          chunk.map(([id, o]) => sql`(${id}::int, ${o}::bigint)`),
          sql`, `,
        )}) as v(id, o) where ledgers.id = v.id`);
      }
      out.updated = entries.length;
      if (opts.preview) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return out;
}
