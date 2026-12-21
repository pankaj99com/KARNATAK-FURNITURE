import "dotenv/config";
import { eq, like } from "drizzle-orm";
import { closeDb, getDb, schema as s } from "@/db";
import { loadConfig } from "@/lib/config";
import { toPaise } from "@/lib/money";
import type { CurrentUser } from "@/lib/errors";
import { addMonths } from "@/lib/calc/finance";
import { nextCounter, quoteFromDb, recordPurchase, thisMonth, today } from "@/server/core";
import { completeStage, createOrderFromQuote, createStockJob, dispatchOrder, openStageRecord, qcDecision, startProduction } from "@/server/orders";

const TAG = "[SAMPLE]";

/** Demo data created through the real services. Remove with `npm run seed:clear-sample`. */
async function main() {
  const db = await getDb();
  const c = loadConfig();
  const [existing] = await db.select().from(s.customers).where(like(s.customers.name, `${TAG}%`));
  if (existing) {
    console.log("Sample data already present. Run `npm run seed:clear-sample` first to recreate it.");
    await closeDb();
  process.exit(0);
  }
  const [adminRow] = await db.select().from(s.users).where(eq(s.users.role, "admin"));
  if (!adminRow) throw new Error("Run `npm run db:migrate` first (creates the admin user).");
  const admin: CurrentUser = { id: adminRow.id, name: adminRow.name, email: adminRow.email, role: "admin", stageIds: [], workerId: null, mustChangePassword: false };
  const month = thisMonth();
  const last = addMonths(month, -1);
  const d = (m: string, day: number) => `${m}-${String(day).padStart(2, "0")}`;
  const mode = c.paymentModes[0];

  const workers = await db
    .insert(s.workers)
    .values([
      { name: `${TAG} Ravi (carpenter)`, primaryStageId: "structure", skillLevel: "skilled", joinDate: d(last, 1) },
      { name: `${TAG} Imran (fabrication)`, primaryStageId: "fabrication", skillLevel: "skilled", joinDate: d(last, 1) },
      { name: `${TAG} Suresh (polisher)`, primaryStageId: "polishing", skillLevel: "semiSkilled", joinDate: d(last, 1) },
    ])
    .returning();
  const workerFor = (stage: string) => workers.find((w) => w.primaryStageId === stage)?.id ?? workers[0].id;

  await db.insert(s.staff).values([
    { name: `${TAG} Anita`, role: "Accounts and billing", skillLevel: "skilled", monthlySalaryPaise: toPaise(32000), joinDate: d(last, 1) },
    { name: `${TAG} Manoj`, role: "Store keeper", skillLevel: "semiSkilled", monthlySalaryPaise: toPaise(20000), joinDate: d(last, 1) },
    { name: `${TAG} Kavya`, role: "Sales executive", skillLevel: "semiSkilled", monthlySalaryPaise: toPaise(28000), joinDate: d(last, 1) },
  ]);

  for (const m of [last, month])
    await db.insert(s.expenses).values([
      { date: d(m, 2), category: "Rent", description: `${TAG} Workshop rent`, amountPaise: toPaise(45000), mode },
      { date: d(m, 5), category: "Electricity", description: `${TAG} Power bill`, amountPaise: toPaise(12000), gstPaise: 0, mode },
      { date: d(m, 8), category: "Transport", description: `${TAG} Deliveries`, amountPaise: toPaise(6000), mode },
    ]);

  await db.transaction(async (tx) => {
    const [sup] = await tx.insert(s.suppliers).values({ name: `${TAG} Timber Depot` }).returning();
    for (const m of c.materials)
      await recordPurchase(tx, { materialId: m.id, supplierId: sup.id, quantity: 400, unitCost: m.costPerUnit, gstPercent: m.gstRatePercent, date: d(last, 3), paid: m.costPerUnit * 400, mode });
  });

  const people = [
    { name: "Priya Sharma", mobile: "9800001201", pt: "wardrobe", mat: "teak", w: 8, h: 6, sides: 1 },
    { name: "Arun Kumar", mobile: "9800001202", pt: "study", mat: "mdf", w: 3, h: 2, sides: 1 },
    { name: "Meena Rao", mobile: "9800001203", pt: "tv-unit", mat: "sheesham", w: 6, h: 4, sides: 1 },
    { name: "Farhan Ali", mobile: "9800001204", pt: "kitchen", mat: "ply-laminate", w: 10, h: 7, sides: 1 },
    { name: "Divya Nair", mobile: "9800001205", pt: "bed", mat: "sheesham", w: 6, h: 6.5, sides: 1 },
  ];
  const orderIds: number[] = [];
  for (const [i, p] of people.entries()) {
    await db.transaction(async (tx) => {
      const [cust] = await tx
        .insert(s.customers)
        .values({ name: `${TAG} ${p.name}`, mobile: p.mobile, address: "Sample address", stateCode: c.business.stateCode, source: i % 2 ? "website" : "walk-in", createdBy: admin.id })
        .returning();
      const [enq] = await tx
        .insert(s.enquiries)
        .values({ customerId: cust.id, productTypeId: p.pt, notes: `${TAG} wants ${p.pt}`, ownerId: admin.id, status: i === 4 ? "new" : "quoted" })
        .returning();
      if (i === 4) return;
      const r = await quoteFromDb(tx, { productTypeId: p.pt, materialId: p.mat, width: p.w, height: p.h, sides: p.sides, qty: 1, customerStateCode: cust.stateCode });
      const code = `${c.business.quotePrefix}-${String(await nextCounter(tx, "quote")).padStart(4, "0")}`;
      const [q] = await tx
        .insert(s.quotes)
        .values({
          code,
          enquiryId: enq.id,
          customerId: cust.id,
          productTypeId: p.pt,
          materialId: p.mat,
          width: p.w,
          height: p.h,
          sides: p.sides,
          qty: 1,
          finishNote: TAG,
          rawSqFt: r.breakdown.rawSqFt,
          chargedSqFt: r.breakdown.chargedSqFt,
          breakdown: { ...r.breakdown, overheadSource: r.overhead.source },
          subtotalPaise: toPaise(r.breakdown.taxable),
          gstPaise: toPaise(r.breakdown.gst),
          grandTotalPaise: toPaise(r.breakdown.grandTotal),
          status: "sent",
          validUntil: addMonths(month, 1) + "-28",
          createdBy: admin.id,
        })
        .returning();
      if (i === 3) return; // leave one quote open
      const o = await createOrderFromQuote(tx, q.id, admin, { amount: r.breakdown.advanceDue, mode, dueDate: d(addMonths(month, 1), 10) });
      await tx.update(s.orders).set({ notes: TAG }).where(eq(s.orders.id, o.id));
      orderIds.push(o.id);
    });
  }

  // Order 1: full flow to dispatch + invoice. Order 2: mid-production. Order 3: not started.
  const runAll = async (orderId: number, upTo: "dispatch" | "fabrication") => {
    await db.transaction(async (tx) => {
      await startProduction(tx, orderId, workerFor("structure"), admin);
      for (;;) {
        const rec = await openStageRecord(tx, orderId);
        if (!rec) break;
        if (upTo === "fabrication" && rec.stageId === "fabrication") break;
        await completeStage(tx, rec.id, { sqFt: null, workerId: workerFor(rec.stageId) }, admin);
        const next = await openStageRecord(tx, orderId);
        if (next && !next.workerId) await tx.update(s.productionStages).set({ workerId: workerFor(next.stageId) }).where(eq(s.productionStages.id, next.id));
      }
      if (upTo === "dispatch") {
        await qcDecision(tx, orderId, true, null, admin);
        const [o] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId));
        const pays = await tx.select().from(s.customerPayments).where(eq(s.customerPayments.orderId, orderId));
        const paid = pays.reduce((t, p) => t + p.amountPaise, 0);
        await dispatchOrder(tx, orderId, { amount: (o.grandTotalPaise - paid) / 100, mode }, admin);
      }
    });
  };
  if (orderIds[0]) await runAll(orderIds[0], "dispatch");
  if (orderIds[1]) await runAll(orderIds[1], "fabrication");

  // Make-to-stock job through to ready stock.
  await db.transaction(async (tx) => {
    const job = await createStockJob(tx, admin, { productTypeId: "study", materialId: "sheesham", width: 4, height: 2.5, sides: 1, qty: 1, notes: TAG, dueDate: null });
    await startProduction(tx, job.id, workerFor("structure"), admin);
    for (;;) {
      const rec = await openStageRecord(tx, job.id);
      if (!rec) break;
      await completeStage(tx, rec.id, { sqFt: null, workerId: workerFor(rec.stageId) }, admin);
    }
    await qcDecision(tx, job.id, true, null, admin);
  });

  await db.insert(s.workerPayments).values({ workerId: workers[0].id, amountPaise: toPaise(5000), type: "advance", date: today(), mode, note: TAG });
  await db.delete(s.overheadRates);
  console.log(`Sample data created: ${people.length} customers, ${orderIds.length} orders, 1 ready-stock item.`);
  await closeDb();
  process.exit(0);
}

main().catch(async (e) => {
  console.error(e);
  await closeDb().catch(() => {});
  process.exit(1);
});
