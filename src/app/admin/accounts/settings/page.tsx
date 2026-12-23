import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { loadConfig } from "@/lib/config";
import { ActionForm } from "@/components/ActionForm";
import { AccountsTabs } from "@/components/accounts";
import { Card, Field, PageHeader, Select } from "@/components/ui";
import { saveAccountsSettings } from "@/server/actions/accounts";
import { ledgersUnder } from "@/server/accounts";
import { accountsSettings, sysLedger } from "@/server/ledger";

export const metadata = { title: "Accounts settings" };

export default async function AccountsSettingsPage() {
  await requirePage("accounts.manage");
  const db = await getDb();
  const set = await accountsSettings(db);
  const options = [...(await ledgersUnder(db, "Cash-in-Hand")), ...(await ledgersUnder(db, "Bank Accounts")), ...(await ledgersUnder(db, "Bank OD A/c"))].map((l) => ({ value: l.id, label: l.name }));
  const cash = await sysLedger(db, "cash");
  const bank = await sysLedger(db, "bank");
  const modes = loadConfig().paymentModes;

  return (
    <>
      <PageHeader title="Accounts settings" />
      <AccountsTabs active="/admin/accounts/settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Where each payment mode is posted">
          <ActionForm action={saveAccountsSettings} resetOnSuccess={false} submitLabel="Save and re-post">
            {modes.map((m) => (
              <Field key={m} label={m}>
                <Select name={`mode:${m}`} defaultValue={set.modeLedgers[m] ?? (/cash/i.test(m) ? cash : bank)} options={options} />
              </Field>
            ))}
            <p className="text-xs text-slate-500">Add more bank accounts as ledgers under “Bank Accounts” (Ledgers → Create ledger), then pick them here.</p>
          </ActionForm>
        </Card>
        <Card title="Opening balances checklist">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
            <li>Cash and each bank account (Dr)</li>
            <li>Capital account (Cr) and any loans (Cr)</li>
            <li>Customers who owe you (Dr) and suppliers you owe (Cr) – or import them from Tally</li>
            <li>Fixed assets at book value (Dr)</li>
            <li>Raw material stock via Materials → purchase, item stock via Items → opening stock</li>
          </ol>
          <p className="mt-2 text-xs text-slate-500">The Trial Balance shows any difference until the openings agree.</p>
        </Card>
      </div>
    </>
  );
}
