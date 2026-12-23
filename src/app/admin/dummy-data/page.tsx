import { like, sql } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { Card, Kpi, Notice, PageHeader } from "@/components/ui";
import { clearDummyAction, fillDummyAction } from "@/server/actions/dummy";

export const metadata = { title: "Dummy data" };
// Filling every flow takes a while on a remote database.
export const maxDuration = 300;

export default async function DummyDataPage() {
  await requirePage("users.manage");
  const db = await getDb();
  const n = async (q: Promise<{ n: number }[]>) => (await q)[0].n;
  const counts = {
    Customers: await n(db.select({ n: sql<number>`count(*)::int` }).from(s.customers).where(like(s.customers.name, "Dummy %"))),
    Suppliers: await n(db.select({ n: sql<number>`count(*)::int` }).from(s.suppliers).where(like(s.suppliers.name, "Dummy %"))),
    Items: await n(db.select({ n: sql<number>`count(*)::int` }).from(s.items).where(like(s.items.sku, "DUMMY-%"))),
    Bills: await n(db.select({ n: sql<number>`count(*)::int` }).from(s.bills).where(like(s.bills.number, "DUMMY-%"))),
    Orders: await n(db.select({ n: sql<number>`count(*)::int` }).from(s.orders).where(like(s.orders.code, "DUMMY-%"))),
    Quotes: await n(db.select({ n: sql<number>`count(*)::int` }).from(s.quotes).where(like(s.quotes.code, "DUMMY-%"))),
    Expenses: await n(db.select({ n: sql<number>`count(*)::int` }).from(s.expenses).where(like(s.expenses.description, "Dummy %"))),
    "Accounting entries": await n(db.select({ n: sql<number>`count(*)::int` }).from(s.vouchers).where(like(s.vouchers.number, "DUMMY-%"))),
  };
  const loaded = Object.values(counts).some((v) => v > 0);

  return (
    <>
      <PageHeader title="Dummy data" subtitle="Fill every screen with realistic test entries in one click, try the app, then remove them all in one click" />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        {Object.entries(counts).map(([k, v]) => (
          <Kpi key={k} label={k} value={String(v)} tone={v ? "good" : "default"} />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Fill dummy data">
          <p className="mb-3 text-sm text-slate-700">Creates, through the same steps staff use, so every report and board updates:</p>
          <ul className="mb-3 list-disc space-y-0.5 pl-5 text-sm text-slate-700">
            <li>24 customers (some with GSTIN, some in Tamil Nadu for IGST), 6 suppliers, workers and staff</li>
            <li>22 items with opening stock; 3 raw materials with 20 purchases and supplier payments</li>
            <li>24 sale bills (cash, UPI, split, credit, part-paid), 6 purchase bills, returns, a cancelled bill</li>
            <li>29 enquiries → 23 quotes → 14 orders through production, QC, dispatch, invoices and payments</li>
            <li>4 stock jobs → ready stock → sold from the shop</li>
            <li>24 expenses, salaries, worker pay, contra/receipt/payment vouchers</li>
          </ul>
          <Notice tone="info">
            Everything is named <b>Dummy …</b> and documents are numbered <b>DUMMY-…</b> on their own series, so your real GST invoice numbers are never used up. Takes up to a minute.
          </Notice>
          <div className="mt-3">
            <ActionForm action={fillDummyAction} submitLabel={loaded ? "Already loaded – clear first" : "Fill dummy data"} resetOnSuccess={false} confirm="Create dummy data in every module?">
              {null}
            </ActionForm>
          </div>
        </Card>
        <Card title="Clear dummy data">
          <p className="mb-3 text-sm text-slate-700">
            Deletes every record named <b>Dummy …</b> or numbered <b>DUMMY-…</b>, with its stock movements, payments and accounting entries. Your Tally ledgers, real customers, real bills and settings are not touched.
          </p>
          <ActionForm action={clearDummyAction} submitLabel="Clear dummy data" submitClass="btn-danger" resetOnSuccess={false} confirm="Delete all dummy data? Real data is not affected.">
            {null}
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
