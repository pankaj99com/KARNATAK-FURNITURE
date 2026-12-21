import { desc } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requirePage } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { PageHeader, Select, Table, Td, dateStr, maskMobile } from "@/components/ui";
import { updateCustomer } from "@/server/actions/sales";

export const metadata = { title: "Customers" };

export default async function CustomersPage() {
  await requirePage("sales.manage");
  const db = await getDb();
  const rows = await db.select().from(s.customers).orderBy(desc(s.customers.createdAt)).limit(300);
  return (
    <>
      <PageHeader title="Customers" subtitle="Customers are created from enquiries and the online store" />
      <Table head={["Name", "Mobile", "Email", "State", "Source", "Since", "Edit"]} empty="No customers yet.">
        {rows.map((c) => (
          <tr key={c.id}>
            <Td>{c.name}</Td>
            <Td>{maskMobile(c.mobile)}</Td>
            <Td>{c.email ?? "-"}</Td>
            <Td>{c.stateCode ?? "-"}</Td>
            <Td>{c.source}</Td>
            <Td>{dateStr(c.createdAt)}</Td>
            <Td>
              <details>
                <summary className="link cursor-pointer">Edit</summary>
                <div className="mt-2 w-72">
                  <ActionForm action={updateCustomer} resetOnSuccess={false}>
                    <input type="hidden" name="id" value={c.id} />
                    <input name="name" defaultValue={c.name} className="input" aria-label="Name" />
                    <input name="mobile" defaultValue={c.mobile} className="input" aria-label="Mobile" />
                    <input name="email" defaultValue={c.email ?? ""} className="input" aria-label="Email" placeholder="Email" />
                    <input name="address" defaultValue={c.address ?? ""} className="input" aria-label="Address" placeholder="Address" />
                    <input name="stateCode" defaultValue={c.stateCode ?? ""} className="input" aria-label="State code" placeholder="State code" />
                    <input name="gstin" defaultValue={c.gstin ?? ""} className="input" aria-label="GSTIN" placeholder="GSTIN" />
                    <Select name="source" defaultValue={c.source} options={["walk-in", "website", "social", "referral", "other"].map((x) => ({ value: x, label: x }))} />
                  </ActionForm>
                </div>
              </details>
            </Td>
          </tr>
        ))}
      </Table>
    </>
  );
}
