import { sql } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { AccountsTabs } from "@/components/accounts";
import { Card, Field, Kpi, PageHeader } from "@/components/ui";
import { importTally } from "@/server/actions/accounts";

export const metadata = { title: "Import from Tally" };

export default async function ImportPage() {
  await requirePage("accounts.import");
  const db = await getDb();
  const [c] = await db
    .select({
      ledgers: sql<number>`count(*)::int`,
      fromTally: sql<number>`count(${s.ledgers.tallyGuid})::int`,
    })
    .from(s.ledgers);

  return (
    <>
      <PageHeader title="Import from Tally" subtitle="Bring your Tally masters (groups, customers, suppliers, tax and expense ledgers) into the app" />
      <AccountsTabs active="/admin/accounts/import" />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Kpi label="Ledgers in the app" value={String(c.ledgers)} />
        <Kpi label="Linked to Tally" value={String(c.fromTally)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Upload the Tally Excel file">
          <ActionForm action={importTally} submitLabel="Import" resetOnSuccess={false}>
            <Field label="Masters workbook (.xlsx)" hint="The file with Groups and Ledgers sheets, e.g. Master_Converted.xlsx">
              <input type="file" name="file" accept=".xlsx" required className="input" />
            </Field>
          </ActionForm>
        </Card>
        <Card title="What happens">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
            <li>Custom Tally groups are added under the right parent.</li>
            <li>Every ledger is created, or updated if it already exists (matched by Tally GUID, then name). Importing again is safe.</li>
            <li>Sundry Debtors become customers and Sundry Creditors become suppliers, ready for billing.</li>
            <li>Opening balances are taken from the file when present; otherwise enter them on each ledger.</li>
            <li>CGST, SGST, IGST, Cash, Sales A/c and Purchase A/c are linked to the ledgers the app posts to.</li>
            <li>Vouchers are not imported. Start entering bills from your opening date and enter opening balances as on that date.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
