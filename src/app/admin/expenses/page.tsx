import { and, desc, gte, lte } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { Card, Field, MonthPicker, PageHeader, Select, Table, Td, dateStr, paise } from "@/components/ui";
import { addExpense, deleteExpense } from "@/server/actions/settings";
import { lookups } from "@/server/lookups";
import { thisMonth } from "@/server/core";
import { monthEnd, monthStart } from "@/lib/calc/finance";

export const metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requirePage("finance.manage");
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : thisMonth();
  const db = await getDb();
  const L = await lookups();
  const rows = await db
    .select()
    .from(s.expenses)
    .where(and(gte(s.expenses.date, monthStart(month)), lte(s.expenses.date, monthEnd(month))))
    .orderBy(desc(s.expenses.date));
  const byCat = new Map<string, number>();
  rows.forEach((r) => byCat.set(r.category, (byCat.get(r.category) ?? 0) + r.amountPaise));
  const total = rows.reduce((t, r) => t + r.amountPaise, 0);

  return (
    <>
      <PageHeader title="Expenses" subtitle={`Total ${month}: ${paise(total)} (excl. GST)`} actions={<MonthPicker month={month} base="/admin/expenses" />} />
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[...byCat.entries()].map(([c, v]) => (
              <span key={c} className="rounded bg-white px-3 py-1.5 text-sm ring-1 ring-slate-200">
                {c}: <strong>{paise(v)}</strong>
              </span>
            ))}
          </div>
          <Table head={["Date", "Category", "Description", "Amount", "GST", "Mode", "Receipt", ""]} empty="No expenses this month.">
            {rows.map((r) => (
              <tr key={r.id}>
                <Td>{dateStr(r.date)}</Td>
                <Td>{r.category}</Td>
                <Td>{r.description}</Td>
                <Td>{paise(r.amountPaise)}</Td>
                <Td>{paise(r.gstPaise)}</Td>
                <Td>{r.mode}</Td>
                <Td>{r.receiptRef ?? ""}</Td>
                <Td>
                  <ActionForm action={deleteExpense} submitLabel="Delete" submitClass="btn-secondary" confirm="Delete this expense?">
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                </Td>
              </tr>
            ))}
          </Table>
        </div>
        <Card title="Add expense">
          <ActionForm action={addExpense} submitLabel="Add expense">
            <Field label="Date">
              <input name="date" type="date" className="input" />
            </Field>
            <Field label="Category">
              <Select name="category" options={L.expenseCategories.map((c) => ({ value: c, label: c }))} />
            </Field>
            <Field label="Description">
              <input name="description" className="input" />
            </Field>
            <Field label="Amount (excl. GST)">
              <input name="amount" type="number" step="0.01" min="0.01" required className="input" />
            </Field>
            <Field label="GST paid (input credit)">
              <input name="gst" type="number" step="0.01" min="0" defaultValue={0} className="input" />
            </Field>
            <Field label="Mode">
              <Select name="mode" options={L.paymentModes} />
            </Field>
            <Field label="Receipt / bill no.">
              <input name="receiptRef" className="input" />
            </Field>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
