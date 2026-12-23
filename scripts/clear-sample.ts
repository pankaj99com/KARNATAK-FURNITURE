import "dotenv/config";
import { eq, inArray, like, or, sql } from "drizzle-orm";
import { closeDb, getDb, schema as s } from "@/db";
import { VOUCHER_TYPES } from "@/db/schema";
import { rebuildBooks } from "@/server/ledger";

const TAG = "[SAMPLE]%";

/** Deletes every [SAMPLE] record and everything that hangs off it, then resets numbering. */
async function main() {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const customers = await tx.select({ id: s.customers.id }).from(s.customers).where(like(s.customers.name, TAG));
    const custIds = customers.map((c) => c.id);
    const orders = await tx
      .select({ id: s.orders.id })
      .from(s.orders)
      .where(or(like(s.orders.notes, TAG), custIds.length ? inArray(s.orders.customerId, custIds) : sql`false`));
    const orderIds = orders.map((o) => o.id);
    const workers = await tx.select({ id: s.workers.id }).from(s.workers).where(like(s.workers.name, TAG));
    const workerIds = workers.map((w) => w.id);
    const staff = await tx.select({ id: s.staff.id }).from(s.staff).where(like(s.staff.name, TAG));
    const suppliers = await tx.select({ id: s.suppliers.id }).from(s.suppliers).where(like(s.suppliers.name, TAG));
    const supplierIds = suppliers.map((x) => x.id);
    const purchases = supplierIds.length ? await tx.select({ id: s.materialPurchases.id }).from(s.materialPurchases).where(inArray(s.materialPurchases.supplierId, supplierIds)) : [];
    const purchaseIds = purchases.map((p) => p.id);

    if (orderIds.length) {
      await tx.delete(s.invoices).where(inArray(s.invoices.orderId, orderIds));
      await tx.delete(s.customerPayments).where(inArray(s.customerPayments.orderId, orderIds));
      await tx.delete(s.productionStages).where(inArray(s.productionStages.orderId, orderIds));
      await tx.delete(s.stockMovements).where(inArray(s.stockMovements.orderId, orderIds));
      await tx.delete(s.readyStock).where(inArray(s.readyStock.orderId, orderIds));
      await tx.delete(s.orders).where(inArray(s.orders.id, orderIds));
    }
    if (custIds.length) {
      await tx.delete(s.quotes).where(inArray(s.quotes.customerId, custIds));
      await tx.delete(s.enquiries).where(inArray(s.enquiries.customerId, custIds));
      await tx.delete(s.customers).where(inArray(s.customers.id, custIds));
    }
    if (workerIds.length) {
      await tx.delete(s.workerPayments).where(inArray(s.workerPayments.workerId, workerIds));
      await tx.delete(s.productionStages).where(inArray(s.productionStages.workerId, workerIds));
      await tx.update(s.users).set({ workerId: null }).where(inArray(s.users.workerId, workerIds));
      await tx.delete(s.workers).where(inArray(s.workers.id, workerIds));
    }
    if (staff.length) {
      const ids = staff.map((x) => x.id);
      await tx.delete(s.salaryPayments).where(inArray(s.salaryPayments.staffId, ids));
      await tx.delete(s.staff).where(inArray(s.staff.id, ids));
    }
    if (purchaseIds.length) {
      await tx.delete(s.supplierPayments).where(inArray(s.supplierPayments.purchaseId, purchaseIds));
      await tx.delete(s.stockMovements).where(inArray(s.stockMovements.purchaseId, purchaseIds));
      await tx.delete(s.materialPurchases).where(inArray(s.materialPurchases.id, purchaseIds));
    }
    if (supplierIds.length) await tx.delete(s.suppliers).where(inArray(s.suppliers.id, supplierIds));
    await tx.delete(s.expenses).where(like(s.expenses.description, TAG));
    await tx.delete(s.overheadRates);

    // Books: drop vouchers whose source record is gone, then the sample parties' ledgers.
    await rebuildBooks(tx);
    const linked = [
      custIds.length ? inArray(s.ledgers.customerId, custIds) : sql`false`,
      supplierIds.length ? inArray(s.ledgers.supplierId, supplierIds) : sql`false`,
      workerIds.length ? inArray(s.ledgers.workerId, workerIds) : sql`false`,
    ];
    const sampleLedgers = (await tx.select({ id: s.ledgers.id }).from(s.ledgers).where(or(...linked))).map((l) => l.id);
    if (sampleLedgers.length) {
      const used = await tx.select({ id: s.voucherEntries.ledgerId }).from(s.voucherEntries).where(inArray(s.voucherEntries.ledgerId, sampleLedgers));
      const unused = sampleLedgers.filter((id) => !used.some((u) => u.id === id));
      if (unused.length) await tx.delete(s.ledgers).where(inArray(s.ledgers.id, unused));
    }
    for (const t of VOUCHER_TYPES) {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(s.vouchers).where(eq(s.vouchers.type, t));
      if (n === 0) await tx.delete(s.counters).where(like(s.counters.key, `voucher-${t}-%`));
    }

    // Reset numbering so the client's first real order/quote/invoice starts at 1 (GST needs gap-free invoice numbers).
    const remaining = {
      order: (await tx.select({ n: sql<number>`count(*)::int` }).from(s.orders))[0].n,
      quote: (await tx.select({ n: sql<number>`count(distinct ${s.quotes.code})::int` }).from(s.quotes))[0].n,
    };
    if (remaining.order === 0) await tx.delete(s.counters).where(eq(s.counters.key, "order"));
    if (remaining.quote === 0) await tx.delete(s.counters).where(eq(s.counters.key, "quote"));
    const invFy = await tx.select({ fy: s.invoices.fy, max: sql<number>`max(${s.invoices.seq})::int` }).from(s.invoices).groupBy(s.invoices.fy);
    // Sale bills share the invoice series.
    const billFy = await tx
      .select({ fy: s.bills.fy, max: sql<number>`max(${s.bills.seq})::int` })
      .from(s.bills)
      .where(eq(s.bills.kind, "sale"))
      .groupBy(s.bills.fy);
    const counters = await tx.select().from(s.counters).where(like(s.counters.key, "invoice-%"));
    for (const c of counters) {
      const max = Math.max(invFy.find((x) => `invoice-${x.fy}` === c.key)?.max ?? 0, billFy.find((x) => `invoice-${x.fy}` === c.key)?.max ?? 0);
      if (max === 0) await tx.delete(s.counters).where(eq(s.counters.key, c.key));
      else await tx.update(s.counters).set({ value: max }).where(eq(s.counters.key, c.key));
    }
    console.log(`Removed sample data: ${orderIds.length} orders, ${custIds.length} customers, ${workerIds.length} workers, ${staff.length} staff, ${purchaseIds.length} purchases.`);
  });
  await closeDb();
  process.exit(0);
}

main().catch(async (e) => {
  console.error(e);
  await closeDb().catch(() => {});
  process.exit(1);
});
