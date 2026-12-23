"use server";

import { getDb } from "@/db";
import { requireAction } from "@/lib/auth";
import { clearDummyData, fillDummyData } from "../dummy";
import { run, type ActionState } from "../action";

const ALL = ["/admin", "/admin/boards", "/admin/billing", "/admin/accounts", "/admin/items", "/admin/orders", "/admin/enquiries", "/admin/quotes", "/admin/customers", "/admin/production", "/admin/materials", "/admin/dummy-data"];

export async function fillDummyAction(): Promise<ActionState> {
  return run(async () => {
    const admin = await requireAction("users.manage");
    const r = await fillDummyData(await getDb(), admin);
    return `Dummy data loaded: ${Object.entries(r)
      .map(([k, v]) => `${v} ${k}`)
      .join(", ")}.`;
  }, ALL);
}

export async function clearDummyAction(): Promise<ActionState> {
  return run(async () => {
    const admin = await requireAction("users.manage");
    const r = await clearDummyData(await getDb(), admin);
    return `Dummy data removed: ${r.customers} customers, ${r.suppliers} suppliers, ${r.orders} orders, ${r.bills} bills, ${r.items} items, ${r.purchases} material purchases, ${r.vouchers} accounting entries.${r.ledgersKept ? ` ${r.ledgersKept} dummy ledgers kept because real entries were posted to them (renamed links cleared).` : ""}`;
  }, ALL);
}
