/** Reading uploaded spreadsheets (CSV or .xlsx) whose layout we don't control: Tally exports, converted XML, our templates. */
import { strFromU8 } from "fflate";
import { readXlsx, type Sheet } from "./xlsx";

export function parseCsv(text: string): (string | null)[][] {
  const rows: (string | null)[][] = [];
  let row: (string | null)[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell || null);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell || null);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell || null);
    rows.push(row);
  }
  return rows;
}

export function readTableFile(fileName: string, data: Uint8Array): Sheet[] {
  if (/\.csv$/i.test(fileName)) return [{ name: "CSV", rows: parseCsv(strFromU8(data)) }];
  if (/\.xlsx$/i.test(fileName)) return readXlsx(data);
  throw new Error("Upload an Excel (.xlsx) or CSV file. Old .xls files: open in Excel and Save As .xlsx.");
}

export const norm = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/**
 * Parses amounts as Tally and Excel write them: "1,23,456.50", "1,234.00 Dr", "(500)", "-75", "10 Nos".
 * `side` is set when the text carries Dr/Cr.
 */
export function parseAmount(v: unknown): { n: number; side?: "Dr" | "Cr" } | null {
  if (v == null) return null;
  const t = String(v).trim();
  if (!t) return null;
  const side = /\bdr\.?$/i.test(t) ? "Dr" : /\bcr\.?$/i.test(t) ? "Cr" : undefined;
  const neg = /^\(.*\)$/.test(t.replace(/\s*(dr|cr)\.?$/i, ""));
  const m = t.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]) * (neg ? -1 : 1);
  return Number.isFinite(n) ? { n, side } : null;
}

/** Unit text after a quantity, e.g. "10.000 Nos" → "Nos". */
export const unitOf = (v: unknown) =>
  String(v ?? "")
    .replace(/[-\d.,\s]+/, "")
    .split(/[\s/]/)[0]
    ?.trim() || null;

export type ColumnSpec<K extends string> = { key: K; match: (label: string) => boolean }[];

/**
 * Finds the header row (looking at the first 40 rows) and maps columns to keys. Tally's Excel exports put
 * "Closing Balance" on one row and "Debit | Credit" (or "Quantity | Rate | Value") on the next, so each
 * column label is the text of the header row plus the row below it.
 */
export function locateColumns<K extends string>(rows: (string | null)[][], spec: ColumnSpec<K>, required: K[]) {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const width = Math.max(rows[i]?.length ?? 0, rows[i + 1]?.length ?? 0);
    const labels = Array.from({ length: width }, (_, c) => norm(rows[i]?.[c]) + norm(rows[i + 1]?.[c]));
    const own = Array.from({ length: width }, (_, c) => norm(rows[i]?.[c]));
    const tryMap = (ls: string[]) => {
      const cols: Partial<Record<K, number>> = {};
      const used = new Set<number>();
      for (const { key, match } of spec) {
        const c = ls.findIndex((l, idx) => l && !used.has(idx) && match(l));
        if (c >= 0) {
          cols[key] = c;
          used.add(c);
        }
      }
      return required.every((k) => cols[k] != null) ? cols : null;
    };
    const single = tryMap(own);
    if (single) return { cols: single, dataStart: i + 1 };
    const double = tryMap(labels);
    if (double) return { cols: double, dataStart: i + 2 };
  }
  return null;
}

export type { Sheet };
