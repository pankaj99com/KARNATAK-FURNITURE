import { eq, sql } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { AccountsTabs } from "@/components/accounts";
import { Card, Field, Kpi, PageHeader, paise } from "@/components/ui";
import { importOpeningBalancesAction, importStockAction, importTally } from "@/server/actions/accounts";
import { today } from "@/server/core";

export const metadata = { title: "Import data" };

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <Card
      title={`${n}. ${title}`}
      actions={<span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${done ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>{done ? "done" : "to do"}</span>}
    >
      {children}
    </Card>
  );
}

export default async function ImportPage() {
  await requirePage("accounts.import");
  const db = await getDb();
  const [c] = await db
    .select({
      ledgers: sql<number>`count(*)::int`,
      fromTally: sql<number>`count(${s.ledgers.tallyGuid})::int`,
      withOpening: sql<number>`(count(*) filter (where ${s.ledgers.openingPaise} <> 0))::int`,
      dr: sql<number>`(coalesce(sum(${s.ledgers.openingPaise}) filter (where ${s.ledgers.openingPaise} > 0),0))::float8`,
      cr: sql<number>`(coalesce(-sum(${s.ledgers.openingPaise}) filter (where ${s.ledgers.openingPaise} < 0),0))::float8`,
    })
    .from(s.ledgers);
  const [items] = await db.select({ n: sql<number>`count(*)::int` }).from(s.items);
  const [io] = await db.select({ v: sql<number>`coalesce(sum(${s.itemMovements.valuePaise}),0)::float8` }).from(s.itemMovements).where(eq(s.itemMovements.type, "opening"));
  const [mo] = await db.select({ v: sql<number>`coalesce(sum(${s.stockMovements.valuePaise}),0)::float8` }).from(s.stockMovements).where(eq(s.stockMovements.type, "opening"));
  const stockValue = Number(io.v) + Number(mo.v);
  const dr = Number(c.dr) + stockValue;
  const cr = Number(c.cr);

  return (
    <>
      <PageHeader title="Import data" subtitle="Move from Tally in three uploads. Each upload can be previewed first and is safe to repeat – it updates instead of duplicating." />
      <AccountsTabs active="/admin/accounts/import" />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Ledgers from Tally" value={`${c.fromTally} of ${c.ledgers}`} />
        <Kpi label="Ledgers with opening balance" value={String(c.withOpening)} />
        <Kpi label="Opening Dr (incl. stock) / Cr" value={`${paise(dr)} / ${paise(cr)}`} tone={dr === cr && dr > 0 ? "good" : "default"} hint={dr !== cr ? `Difference ${paise(Math.abs(dr - cr))}` : undefined} />
        <Kpi label="Opening stock value" value={paise(stockValue)} hint={`${items.n} items`} />
      </div>

      <div className="space-y-4">
        <Step n={1} title="Masters – groups, customers, suppliers, ledgers" done={c.fromTally > 0}>
          <div className="grid gap-4 lg:grid-cols-2">
            <ActionForm action={importTally} submitLabel="Import masters" resetOnSuccess={false}>
              <Field label="Tally masters Excel (.xlsx)" hint="The file with Groups and Ledgers sheets, e.g. Master_Converted.xlsx">
                <input type="file" name="file" accept=".xlsx" required className="input" />
              </Field>
            </ActionForm>
            <div className="text-sm text-slate-700">
              <p className="font-medium">How to get it from Tally</p>
              <p>
                Gateway of Tally → <b>Export</b> → <b>Masters</b> → format <b>XML</b>, then convert the XML to Excel (as you did for Master_Converted.xlsx).
              </p>
              <p className="mt-1 text-slate-500">Creates groups and ledgers; Sundry Debtors become customers, Sundry Creditors become suppliers. It brings no amounts – that is step 2.</p>
            </div>
          </div>
        </Step>

        <Step n={2} title="Opening balances – what parties owe, cash, bank, capital, loans" done={c.withOpening > 0}>
          <div className="grid gap-4 lg:grid-cols-2">
            <ActionForm action={importOpeningBalancesAction} submitLabel="Upload balances" resetOnSuccess={false}>
              <Field label="Trial Balance – Excel (.xlsx) or CSV">
                <input type="file" name="file" accept=".xlsx,.csv" required className="input" />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="preview" defaultChecked className="h-5 w-5" /> Preview only – check the result, then untick and upload again to save
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="closeProfitAndLoss" defaultChecked className="h-5 w-5" /> Move income &amp; expense balances into Profit &amp; Loss A/c (recommended at the start of a year)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="createMissing" className="h-5 w-5" /> Create ledgers that are not in the app (file needs a Group column)
              </label>
              <Field label="If the file has a single signed amount column">
                <select name="signedMeans" className="input" defaultValue="negativeIsDr">
                  <option value="negativeIsDr">Negative = Debit (Tally XML)</option>
                  <option value="positiveIsDr">Positive = Debit</option>
                </select>
              </Field>
            </ActionForm>
            <div className="space-y-2 text-sm text-slate-700">
              <p className="font-medium">How to get it from Tally</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  Gateway of Tally → <b>Display More Reports → Trial Balance</b>.
                </li>
                <li>
                  <b>F2</b>: set the date to the <b>day before you start using this app</b> (e.g. 31-03-2026).
                </li>
                <li>
                  <b>Alt+F1</b> (Detailed) so every ledger is listed, not only groups.
                </li>
                <li>
                  <b>Alt+E → Export → Excel</b>, and upload that file as it is.
                </li>
              </ol>
              <p>
                Or fill in the template:{" "}
                <a href="/api/admin/templates/opening-balances.csv" className="link">
                  download opening-balances.csv
                </a>{" "}
                – every ledger is already listed; type the Debit or Credit amount.
              </p>
              <p className="text-slate-500">Group total rows are skipped. Opening/closing stock lines are ignored here – stock comes from step 3.</p>
            </div>
          </div>
        </Step>

        <Step n={3} title="Stock – items you sell and raw materials, with opening quantity" done={stockValue > 0}>
          <div className="grid gap-4 lg:grid-cols-2">
            <ActionForm action={importStockAction} submitLabel="Upload stock" resetOnSuccess={false}>
              <Field label="Stock Summary / stock items – Excel (.xlsx) or CSV">
                <input type="file" name="file" accept=".xlsx,.csv" required className="input" />
              </Field>
              <Field label="Opening stock as on">
                <input type="date" name="date" defaultValue={today()} className="input" />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="preview" defaultChecked className="h-5 w-5" /> Preview only
              </label>
            </ActionForm>
            <div className="space-y-2 text-sm text-slate-700">
              <p className="font-medium">How to get it from Tally</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  Gateway of Tally → <b>Display More Reports → Statements of Inventory → Stock Summary</b>, same date as step 2.
                </li>
                <li>
                  <b>Alt+F1</b> (Detailed) so each item shows quantity, rate and value.
                </li>
                <li>
                  <b>Alt+E → Export → Excel</b>, and upload it here.
                </li>
              </ol>
              <p>
                Better (also brings HSN, GST rate, selling price): export <b>Masters → Stock Items</b> as XML and convert to Excel, or fill in{" "}
                <a href="/api/admin/templates/stock.csv" className="link">
                  stock.csv
                </a>
                .
              </p>
              <p className="text-slate-500">
                Names matching a raw material in the Price master go to Materials &amp; stock; all others become items for counter billing. Check Tally&apos;s Stock Summary first – negative quantities or very high rates give a wrong balance sheet.
              </p>
            </div>
          </div>
        </Step>
      </div>
    </>
  );
}
