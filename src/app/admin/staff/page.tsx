import { asc, desc } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { Card, Field, PageHeader, Pill, Select, Table, Td, dateStr, money, paise } from "@/components/ui";
import { paySalary, saveAsset, saveStaff } from "@/server/actions/settings";
import { getSetting, thisMonth, type FloorsRow } from "@/server/core";
import { monthlyDepreciation, proRatedSalary, salaryFloor } from "@/lib/calc/finance";
import type { SkillLevel } from "@/lib/config";
import { lookups } from "@/server/lookups";

export const metadata = { title: "Staff & assets" };

export default async function StaffPage() {
  await requirePage("finance.manage");
  const db = await getDb();
  const L = await lookups();
  const month = thisMonth();
  const floors = await getSetting<FloorsRow>(db, "salaryFloors");
  const staff = await db.select().from(s.staff).orderBy(asc(s.staff.name));
  const assets = await db.select().from(s.fixedAssets);
  const paid = await db.select().from(s.salaryPayments).orderBy(desc(s.salaryPayments.date)).limit(50);
  const staffName = new Map(staff.map((x) => [x.id, x.name]));
  const roleOpts = L.staffRoles.map((r) => ({ value: r.name, label: `${r.name} (${r.skillLevel})` }));

  return (
    <>
      <PageHeader title="Staff & assets" subtitle={`Minimum wage check: ${floors.state} ${floors.zone}, ${floors.workingDaysPerMonth} working days`} />
      <Card title="Salary register">
        <Table head={["Name", "Role", "Skill", "Monthly salary", `This month (${month})`, "Legal floor", "Check", "Joined", "Left", "Edit"]} empty="No full-time staff yet.">
          {staff.map((st) => {
            const floor = salaryFloor(floors, st.skillLevel as SkillLevel);
            const below = st.active && st.monthlySalaryPaise / 100 < floor;
            return (
              <tr key={st.id}>
                <Td>{st.name}</Td>
                <Td>{st.role}</Td>
                <Td>{st.skillLevel}</Td>
                <Td>{paise(st.monthlySalaryPaise)}</Td>
                <Td>{money(proRatedSalary(st.monthlySalaryPaise / 100, month, st.joinDate, st.leaveDate))}</Td>
                <Td>{money(floor)}</Td>
                <Td>
                  <Pill status={below ? "warning" : "ok"} label={below ? "below minimum wage" : "ok"} />
                </Td>
                <Td>{dateStr(st.joinDate)}</Td>
                <Td>{dateStr(st.leaveDate)}</Td>
                <Td>
                  <details>
                    <summary className="link cursor-pointer">Edit</summary>
                    <div className="mt-2 w-64">
                      <ActionForm action={saveStaff} resetOnSuccess={false}>
                        <input type="hidden" name="id" value={st.id} />
                        <input name="name" defaultValue={st.name} className="input" aria-label="Name" />
                        <Select name="role" defaultValue={st.role} options={roleOpts} />
                        <input name="monthlySalary" type="number" defaultValue={st.monthlySalaryPaise / 100} className="input" aria-label="Monthly salary" />
                        <input name="joinDate" type="date" defaultValue={st.joinDate} className="input" aria-label="Join date" />
                        <label className="block text-xs">
                          Leave date
                          <input name="leaveDate" type="date" defaultValue={st.leaveDate ?? ""} className="input" />
                        </label>
                      </ActionForm>
                    </div>
                  </details>
                </Td>
              </tr>
            );
          })}
        </Table>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Add staff member">
          <ActionForm action={saveStaff} submitLabel="Add staff">
            <Field label="Name">
              <input name="name" required className="input" />
            </Field>
            <Field label="Role">
              <Select name="role" options={roleOpts} />
            </Field>
            <Field label="Monthly salary">
              <input name="monthlySalary" type="number" min="0" required className="input" />
            </Field>
            <Field label="Join date">
              <input name="joinDate" type="date" required className="input" />
            </Field>
          </ActionForm>
        </Card>
        <Card title="Record salary payment">
          <ActionForm action={paySalary} submitLabel="Record">
            <Field label="Staff">
              <Select name="staffId" options={staff.filter((x) => x.active).map((x) => ({ value: x.id, label: x.name }))} />
            </Field>
            <Field label="For month">
              <input name="month" type="month" defaultValue={month} required className="input" />
            </Field>
            <Field label="Amount">
              <input name="amount" type="number" min="1" required className="input" />
            </Field>
            <Field label="Mode">
              <Select name="mode" options={L.paymentModes} />
            </Field>
          </ActionForm>
          <h3 className="mb-1 mt-4 text-sm font-semibold">Recent salary payments</h3>
          <ul className="text-sm">
            {paid.map((p) => (
              <li key={p.id}>
                {dateStr(p.date)} · {staffName.get(p.staffId)} · {p.month} · {paise(p.amountPaise)}
              </li>
            ))}
            {!paid.length && <li className="text-slate-500">None yet.</li>}
          </ul>
        </Card>
        <Card title="Machines & tools (depreciation)">
          <Table head={["Asset", "Cost", "Life", "This month"]} empty="No assets.">
            {assets.map((a) => (
              <tr key={a.id}>
                <Td>{a.name}</Td>
                <Td>{paise(a.costPaise)}</Td>
                <Td>{a.usefulLifeMonths} m</Td>
                <Td>
                  {money(
                    monthlyDepreciation(
                      { cost: a.costPaise / 100, salvageValue: a.salvagePaise / 100, usefulLifeMonths: a.usefulLifeMonths, purchaseDate: a.purchaseDate, disposedDate: a.disposedDate },
                      month,
                    ),
                  )}
                </Td>
              </tr>
            ))}
          </Table>
          <details className="mt-3">
            <summary className="link cursor-pointer text-sm">Add asset</summary>
            <ActionForm action={saveAsset} submitLabel="Add asset">
              <Field label="Name">
                <input name="name" required className="input" />
              </Field>
              <Field label="Cost">
                <input name="cost" type="number" min="1" required className="input" />
              </Field>
              <Field label="Salvage value">
                <input name="salvage" type="number" min="0" defaultValue={0} className="input" />
              </Field>
              <Field label="Useful life (months)">
                <input name="usefulLifeMonths" type="number" min="1" defaultValue={60} className="input" />
              </Field>
              <Field label="Purchase date">
                <input name="purchaseDate" type="date" required className="input" />
              </Field>
            </ActionForm>
          </details>
        </Card>
      </div>
    </>
  );
}
