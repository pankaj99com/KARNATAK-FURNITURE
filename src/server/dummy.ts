import "server-only";
import { and, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { schema as s, type DB } from "@/db";
import { loadConfig } from "@/lib/config";
import { toPaise } from "@/lib/money";
import { computeBill } from "@/lib/calc/billing";
import type { CurrentUser } from "@/lib/errors";
import { audit } from "@/lib/audit";
import { nextCounter, quoteFromDb, recordPurchase, today, type Tx } from "./core";
import { completeStage, createOrderFromQuote, createStockJob, dispatchOrder, openStageRecord, qcDecision, recordCustomerPayment, sellReadyStock, startProduction } from "./orders";
import { addBillPayment, cancelBill, createBill } from "./billing";
import { customerLedger, ensureChartOfAccounts, postExpense, postSalaryPayment, postVoucher, postWorkerPayment, supplierLedger, sysLedger } from "./ledger";
import { seriesPrefix, withDummySeries } from "./series";

/** Everything created here is named "Dummy …" (people, items, notes) or numbered "DUMMY-…" (documents and vouchers). */
const P = "Dummy";

const FIRST = ["Ravi", "Priya", "Arun", "Meena", "Farhan", "Divya", "Kiran", "Lakshmi", "Suresh", "Anita", "Vijay", "Kavya", "Imran", "Deepa", "Manoj", "Sneha", "Rahul", "Pooja", "Naveen", "Asha", "Karthik", "Shalini", "Gopal", "Rekha"];
const LAST = ["Kumar", "Sharma", "Rao", "Ali", "Nair", "Reddy", "Iyer", "Gowda", "Shetty", "Patil", "Khan", "Menon"];
const ITEMS: [string, string, number, number][] = [
  ["3 Seater Sofa", "9401", 24000, 15500],
  ["2 Seater Sofa", "9401", 17500, 11200],
  ["L-shape Sofa", "9401", 46000, 30500],
  ["Recliner Chair", "9401", 21000, 13800],
  ["Dining Chair", "9401", 3200, 1900],
  ["Office Chair", "9401", 6800, 4300],
  ["Bar Stool", "9401", 2600, 1500],
  ["Queen Bed", "9403", 32000, 21000],
  ["King Bed", "9403", 41000, 27500],
  ["Single Bed", "9403", 15000, 9800],
  ["4-Seater Dining Table", "9403", 18500, 12000],
  ["6-Seater Dining Table", "9403", 29000, 19000],
  ["Coffee Table", "9403", 7500, 4600],
  ["TV Unit", "9403", 14500, 9200],
  ["Shoe Rack", "9403", 4800, 2900],
  ["Bookshelf", "9403", 9800, 6100],
  ["Study Table", "9403", 8900, 5600],
  ["Dressing Table", "9403", 13500, 8700],
  ["3-Door Wardrobe", "9403", 38000, 25500],
  ["Mattress Queen (8 inch)", "9404", 16500, 10500],
  ["Cushion Set (5 pcs)", "9404", 2400, 1300],
  ["Side Table", "9403", 3900, 2300],
];
const SUPPLIERS: [string, string | null, string][] = [
  ["Dummy Timber Traders", "29DUMMY0001A1Z5", "29"],
  ["Dummy Plywood House", "29DUMMY0002A1Z5", "29"],
  ["Dummy Hardware Mart", null, "29"],
  ["Dummy Foam & Fabrics", "29DUMMY0003A1Z5", "29"],
  ["Dummy Sofa Makers Hosur", "33DUMMY0004A1Z5", "33"],
  ["Dummy Polish Supplies", null, "29"],
];

const pick = <T>(a: T[], i: number) => a[i % a.length];
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

export async function hasDummyData(db: DB) {
  const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(s.customers).where(like(s.customers.name, `${P} %`));
  const [b] = await db.select({ n: sql<number>`count(*)::int` }).from(s.bills).where(like(s.bills.number, "DUMMY-%"));
  return c.n + b.n > 0;
}

export async function fillDummyData(db: DB, admin: CurrentUser) {
  if (await hasDummyData(db)) throw new Error("Dummy data is already loaded. Clear it first.");
  return withDummySeries(() =>
    db.transaction(async (tx) => {
      const c = loadConfig();
      const t = today();
      const ago = (n: number) => addDays(t, -n);
      const modes = c.paymentModes;
      const mode = (i: number) => pick(modes, i);
      const count: Record<string, number> = {};
      const inc = (k: string, n = 1) => (count[k] = (count[k] ?? 0) + n);
      await ensureChartOfAccounts(tx);
      // Remember where ledger ids start, so clearing can remove ledgers this fill auto-creates (e.g. expense heads).
      const [{ maxId }] = await tx.select({ maxId: sql<number>`coalesce(max(${s.ledgers.id}),0)::int` }).from(s.ledgers);
      await tx
        .insert(s.settings)
        .values({ key: "dummy", value: { ledgerIdFrom: maxId } })
        .onConflictDoUpdate({ target: s.settings.key, set: { value: { ledgerIdFrom: maxId } } });
      await tx.insert(s.materials).values([
        { id: "dummy-teak", name: `${P} Teak board`, unit: "sq ft", kind: "board", avgCostPaise: 22000, reorderLevel: 150, gstRatePercent: 18 },
        { id: "dummy-ply", name: `${P} Plywood 19mm`, unit: "sq ft", kind: "board", avgCostPaise: 20000, reorderLevel: 200, gstRatePercent: 18 },
        { id: "dummy-fittings", name: `${P} Hinges & channels`, unit: "set", kind: "hardware", avgCostPaise: 150000, reorderLevel: 10, gstRatePercent: 18 },
      ]);
      const suppliers: (typeof s.suppliers.$inferSelect & { ledgerId: number })[] = [];
      for (const [name, gstin] of SUPPLIERS) {
        const [sup] = await tx.insert(s.suppliers).values({ name, gstin, mobile: `90000${String(suppliers.length).padStart(5, "0")}` }).returning();
        const lid = await supplierLedger(tx, sup.id);
        await tx.update(s.ledgers).set({ address: `${P} address`, stateCode: gstin ? gstin.slice(0, 2) : "29" }).where(eq(s.ledgers.id, lid));
        suppliers.push({ ...sup, ledgerId: lid });
      }
      inc("suppliers", suppliers.length);

      const customers: (typeof s.customers.$inferSelect & { ledgerId: number })[] = [];
      for (let i = 0; i < 24; i++) {
        const inter = i % 8 === 7;
        const gstin = i % 5 === 4 ? `${inter ? "33" : "29"}DUMMY${String(100 + i).padStart(4, "0")}A1Z5` : null;
        const [cust] = await tx
          .insert(s.customers)
          .values({ name: `${P} ${pick(FIRST, i)} ${pick(LAST, i * 7 + 3)}`, mobile: `91111${String(i).padStart(5, "0")}`, address: `${P} address ${i + 1}, ${inter ? "Hosur" : "Bengaluru"}`, stateCode: inter ? "33" : "29", gstin, source: pick(["walk-in", "website", "referral", "social"], i), createdBy: admin.id })
          .returning();
        customers.push({ ...cust, ledgerId: await customerLedger(tx, cust.id) });
      }
      inc("customers", customers.length);

      const stages = await tx.select().from(s.labourStages);
      const workers: (typeof s.workers.$inferSelect)[] = [];
      for (const [i, st] of stages.entries()) {
        const [w] = await tx
          .insert(s.workers)
          .values({ name: `${P} ${pick(FIRST, i + 5)} (${st.name.toLowerCase()})`, primaryStageId: st.id, skillLevel: i % 3 === 2 ? "semiSkilled" : "skilled", joinDate: ago(120), mobile: `92222${String(i).padStart(5, "0")}` })
          .returning();
        workers.push(w);
      }
      if (!workers.length) {
        const [w] = await tx.insert(s.workers).values({ name: `${P} Carpenter`, skillLevel: "skilled", joinDate: ago(120) }).returning();
        workers.push(w);
      }
      inc("workers", workers.length);
      const workerFor = (stage: string) => (workers.find((w) => w.primaryStageId === stage) ?? workers[0]).id;

      const roles = c.staffRoles;
      const staff = await tx
        .insert(s.staff)
        .values(
          [0, 1, 2, 3].map((i) => ({
            name: `${P} ${pick(FIRST, i + 12)} (${pick(roles, i).name})`,
            role: pick(roles, i).name,
            skillLevel: pick(roles, i).skillLevel,
            monthlySalaryPaise: toPaise(18000 + i * 4000),
            joinDate: ago(150),
          })),
        )
        .returning();
      inc("staff", staff.length);
      for (const [i, st] of staff.entries())
        for (const m of [2, 1]) {
          const date = ago(m * 30 - 2);
          const [row] = await tx.insert(s.salaryPayments).values({ staffId: st.id, month: date.slice(0, 7), amountPaise: st.monthlySalaryPaise, mode: mode(i), date }).returning();
          await postSalaryPayment(tx, row.id);
          inc("salary payments");
        }
      await tx.insert(s.fixedAssets).values([
        { name: `${P} Panel saw`, costPaise: toPaise(180000), salvagePaise: toPaise(20000), usefulLifeMonths: 60, purchaseDate: ago(200) },
        { name: `${P} Spray booth`, costPaise: toPaise(95000), salvagePaise: 0, usefulLifeMonths: 48, purchaseDate: ago(160) },
      ]);

      /* Raw material purchases (stock + supplier balances + input GST) */
      const mats = ["dummy-teak", "dummy-ply", "dummy-fittings"];
      for (let i = 0; i < 20; i++) {
        const m = pick(mats, i);
        const qty = m === "dummy-fittings" ? 10 + (i % 5) * 4 : 120 + (i % 6) * 40;
        const cost = m === "dummy-teak" ? 215 + (i % 4) * 5 : m === "dummy-ply" ? 195 + (i % 3) * 5 : 1450 + (i % 3) * 50;
        const total = qty * cost * 1.18;
        const date = ago(95 - i * 4);
        await recordPurchase(tx, {
          materialId: m,
          supplierId: pick(suppliers, i % 3).id,
          quantity: qty,
          unitCost: cost,
          gstPercent: 18,
          date,
          dueDate: addDays(date, 30),
          invoiceRef: `DUMMY-MP-${String(i + 1).padStart(2, "0")}`,
          paid: i % 3 === 0 ? Math.round(total) : i % 3 === 1 ? Math.round(total / 2) : 0,
          mode: mode(i),
        });
        inc("material purchases");
      }

      /* Trading items with opening stock */
      const items: (typeof s.items.$inferSelect & { qty: number; sale: number; cost: number; hsn: string })[] = [];
      for (const [i, [name, hsn, sale, cost]] of ITEMS.entries()) {
        const [it] = await tx
          .insert(s.items)
          .values({ sku: `DUMMY-${String(i + 1).padStart(3, "0")}`, name: `${P} ${name}`, category: hsn === "9401" ? "Seating" : hsn === "9404" ? "Furnishing" : "Furniture", unit: "pcs", hsnCode: hsn, gstRatePercent: 18, salePricePaise: toPaise(sale), purchasePricePaise: toPaise(cost), avgCostPaise: toPaise(cost), reorderLevel: 3 })
          .returning();
        const qty = i % 7 === 6 ? 0 : i % 5 === 4 ? 2 : 6 + (i % 4) * 3;
        if (qty) await tx.insert(s.itemMovements).values({ itemId: it.id, type: "opening", quantity: qty, unitCostPaise: toPaise(cost), valuePaise: toPaise(cost * qty), date: ago(100), note: `${P} opening stock` });
        items.push({ ...it, qty, sale, cost, hsn });
      }
      inc("items", items.length);

      /* Purchase bills (restock items) and one return */
      const purchaseBills: (typeof s.bills.$inferSelect)[] = [];
      for (let i = 0; i < 6; i++) {
        const lines = [0, 1, 2].map((k) => {
          const it = pick(items, i * 3 + k);
          return { itemId: it.id, description: it.name, hsnCode: it.hsn, quantity: 2 + k, rate: it.cost, gstRatePercent: 18 };
        });
        const sup = pick(suppliers, i + 3);
        const date = ago(85 - i * 12);
        const total = computeBill(
          lines.map((l) => ({ quantity: l.quantity, ratePaise: toPaise(l.rate), gstRatePercent: l.gstRatePercent })),
          { interState: false },
        ).totalPaise / 100;
        const r = await createBill(tx, { kind: "purchase", date, party: { type: "ledger", ledgerId: sup.ledgerId }, refNumber: `DUMMY-SUP-${i + 1}`, dueDate: addDays(date, 21 + i * 5), lines, payments: i % 2 ? [] : [{ mode: mode(i), amount: Math.floor(total / 2) }], notes: `${P} purchase bill` }, admin);
        purchaseBills.push(r.bill);
        inc("purchase bills");
      }
      await createBill(tx, { kind: "purchase_return", date: ago(20), party: { type: "ledger", ledgerId: pick(suppliers, 3).ledgerId }, refNumber: purchaseBills[0].number, lines: [{ itemId: items[0].id, description: items[0].name, hsnCode: items[0].hsn, quantity: 1, rate: items[0].cost, gstRatePercent: 18 }], notes: `${P} damaged on arrival` }, admin);
      inc("purchase returns");

      /* Counter sale bills: walk-in cash, credit customers, inter-state (IGST), split payments, discounts */
      const saleBills: (typeof s.bills.$inferSelect)[] = [];
      for (let i = 0; i < 24; i++) {
        const it1 = pick(items, i * 5 + 1);
        const it2 = pick(items, i * 3 + 4);
        const lines = [{ itemId: it1.id, description: it1.name, hsnCode: it1.hsn, quantity: 1, rate: it1.sale, discountPercent: i % 4 === 0 ? 5 : 0, gstRatePercent: 18 }];
        if (i % 2) lines.push({ itemId: it2.id, description: it2.name, hsnCode: it2.hsn, quantity: 1 + (i % 3), rate: it2.sale, discountPercent: 0, gstRatePercent: 18 });
        if (i % 6 === 3) lines.push({ itemId: null as unknown as number, description: `${P} delivery & installation`, hsnCode: "9954", quantity: 1, rate: 1500, discountPercent: 0, gstRatePercent: 18 });
        const walkin = i % 4 === 1;
        const cust = pick(customers, i);
        const est = computeBill(
          lines.map((l) => ({ quantity: l.quantity, ratePaise: toPaise(l.rate), discountPercent: l.discountPercent, gstRatePercent: l.gstRatePercent })),
          { interState: false },
        ).totalPaise / 100;
        const style = i % 5; // 0 cash full, 1 split, 2 credit, 3 part paid, 4 UPI full
        const payments = walkin || style === 0 ? [{ mode: mode(3), amount: Math.round(est) }] : style === 1 ? [{ mode: mode(3), amount: Math.floor(est / 2) }, { mode: mode(1), amount: Math.round(est) - Math.floor(est / 2) }] : style === 3 ? [{ mode: mode(1), amount: Math.floor(est / 3) }] : style === 4 ? [{ mode: mode(1), amount: Math.round(est) }] : [];
        const date = ago(100 - i * 4);
        const r = await createBill(
          tx,
          {
            kind: "sale",
            date,
            party: walkin ? { type: "walkin", name: `${P} walk-in ${i + 1}`, mobile: `93333${String(i).padStart(5, "0")}` } : { type: "ledger", ledgerId: cust.ledgerId },
            dueDate: walkin ? null : addDays(date, 15),
            lines: lines.map((l) => ({ ...l, itemId: l.itemId ?? null })),
            payments: payments.map((p) => ({ ...p, amount: Math.min(p.amount, Math.round(est)) })),
            notes: `${P} counter sale`,
          },
          admin,
        );
        saleBills.push(r.bill);
        inc("sale bills");
      }
      for (const [k, b] of saleBills.filter((b) => b.ledgerId !== null).entries()) {
        if (k > 3) break;
        const due = b.totalPaise - (await tx.select({ v: sql<number>`coalesce(sum(${s.billPayments.amountPaise}),0)::float8` }).from(s.billPayments).where(eq(s.billPayments.billId, b.id)))[0].v;
        if (due > 100) {
          await addBillPayment(tx, b.id, { mode: mode(k), amount: Math.floor(due / 200), date: addDays(b.date, 10) }, admin);
          inc("receipts on bills");
        }
      }
      const retFrom = saleBills[2];
      const [retLine] = await tx.select().from(s.billLines).where(eq(s.billLines.billId, retFrom.id)).limit(1);
      await createBill(tx, { kind: "sale_return", date: addDays(retFrom.date, 5), party: { type: "ledger", ledgerId: retFrom.ledgerId }, refNumber: retFrom.number, lines: [{ itemId: retLine.itemId, description: retLine.description, hsnCode: retLine.hsnCode, quantity: 1, rate: retLine.ratePaise / 100, discountPercent: retLine.discountPercent, gstRatePercent: retLine.gstRatePercent }], payments: [{ mode: mode(0), amount: 100 }], notes: `${P} customer returned one piece` }, admin);
      inc("sales returns");
      await cancelBill(tx, saleBills[saleBills.length - 1].id, `${P} wrong customer selected`, admin);
      inc("cancelled bills");

      /* Enquiries → quotes → orders → production → QC → dispatch → invoice → payments */
      const pts = await tx.select().from(s.productTypes).where(eq(s.productTypes.active, true));
      const orderIds: number[] = [];
      if (pts.length) {
        const plan = [...Array(3).fill("new"), ...Array(3).fill("contacted"), ...Array(6).fill("quoted"), ...Array(3).fill("lost"), ...Array(14).fill("converted")] as const;
        for (const [i, status] of plan.entries()) {
          const cust = pick(customers, i + 3);
          const pt = pick(pts, i);
          const [enq] = await tx
            .insert(s.enquiries)
            .values({ customerId: cust.id, productTypeId: pt.id, notes: `${P} wants a ${pt.name.toLowerCase()}`, ownerId: admin.id, status: status === "converted" ? "quoted" : status, lostReason: status === "lost" ? pick(["Price too high", "Bought elsewhere", "Postponed"], i) : null, nextActionAt: status === "new" || status === "contacted" || status === "quoted" ? ago(i % 2 ? -3 : 2) : null })
            .returning();
          inc("enquiries");
          if (status === "new" || status === "contacted") continue;
          const w = 3 + (i % 5);
          const h = 2 + (i % 4);
          const r = await quoteFromDb(tx, { productTypeId: pt.id, materialId: pick(["dummy-teak", "dummy-ply"], i), width: w, height: h, sides: 1, qty: 1, discountPercent: i % 3 === 0 ? 5 : 0, customerStateCode: cust.stateCode });
          const code = `${seriesPrefix()}${c.business.quotePrefix}-${String(await nextCounter(tx, "quote")).padStart(4, "0")}`;
          const [q] = await tx
            .insert(s.quotes)
            .values({
              code,
              enquiryId: enq.id,
              customerId: cust.id,
              productTypeId: pt.id,
              materialId: pick(["dummy-teak", "dummy-ply"], i),
              width: w,
              height: h,
              sides: 1,
              qty: 1,
              finishNote: `${P} quote`,
              rawSqFt: r.breakdown.rawSqFt,
              chargedSqFt: r.breakdown.chargedSqFt,
              discountPercent: i % 3 === 0 ? 5 : 0,
              breakdown: { ...r.breakdown, overheadSource: r.overhead.source, overheadMonth: r.overhead.month },
              subtotalPaise: toPaise(r.breakdown.taxable),
              gstPaise: toPaise(r.breakdown.gst),
              grandTotalPaise: toPaise(r.breakdown.grandTotal),
              status: status === "lost" ? "rejected" : "sent",
              validUntil: addDays(t, 20),
              createdBy: admin.id,
            })
            .returning();
          inc("quotes");
          if (status !== "converted") continue;
          const o = await createOrderFromQuote(tx, q.id, admin, { amount: Math.round(r.breakdown.advanceDue), mode: mode(i), dueDate: addDays(t, i % 4 === 0 ? -5 : 10 + i) });
          await tx.update(s.orders).set({ notes: `${P} order` }).where(eq(s.orders.id, o.id));
          orderIds.push(o.id);
        }

        const runTo = async (orderId: number, stop: "started" | "mid" | "qc" | "ready" | "dispatch", balancePaid: boolean) => {
          const [o] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId));
          const stagesOf = ((o.costSnapshot as { stages?: string[] } | null)?.stages ?? []) as string[];
          await startProduction(tx, orderId, workerFor(stagesOf[0] ?? ""), admin);
          if (stop === "started") return;
          for (let guard = 0; guard < 10; guard++) {
            const rec = await openStageRecord(tx, orderId);
            if (!rec) break;
            if (stop === "mid" && rec.stageId === stagesOf[Math.min(1, stagesOf.length - 1)] && stagesOf.length > 1) break;
            await completeStage(tx, rec.id, { sqFt: null, workerId: rec.workerId ?? workerFor(rec.stageId) }, admin);
            const next = await openStageRecord(tx, orderId);
            if (next && !next.workerId) await tx.update(s.productionStages).set({ workerId: workerFor(next.stageId) }).where(eq(s.productionStages.id, next.id));
          }
          if (stop === "mid" || stop === "qc") return;
          await qcDecision(tx, orderId, true, null, admin);
          if (stop === "ready") return;
          const [cur] = await tx.select().from(s.orders).where(eq(s.orders.id, orderId));
          const pays = await tx.select().from(s.customerPayments).where(eq(s.customerPayments.orderId, orderId));
          const paid = pays.reduce((a, p) => a + p.amountPaise, 0);
          await dispatchOrder(tx, orderId, { amount: balancePaid ? (cur.grandTotalPaise - paid) / 100 : 0, mode: mode(orderId) }, admin);
        };
        const flow: [Parameters<typeof runTo>[1], boolean][] = [
          ["dispatch", true],
          ["dispatch", true],
          ["dispatch", false],
          ["dispatch", false],
          ["ready", false],
          ["ready", false],
          ["ready", false],
          ["qc", false],
          ["qc", false],
          ["mid", false],
          ["mid", false],
          ["started", false],
        ];
        for (const [i, id] of orderIds.entries()) {
          if (i >= flow.length) break; // the rest stay open (not started)
          await runTo(id, flow[i][0], flow[i][1]);
        }
        const [part] = orderIds.slice(2, 3);
        if (part) {
          await recordCustomerPayment(tx, part, { amount: 2000, type: "balance", mode: mode(1), ref: `${P} part payment` }, admin);
          inc("order payments");
        }
        inc("orders", orderIds.length);

        /* Make-to-stock jobs → ready stock → sold from the shop */
        const ready: (typeof s.readyStock.$inferSelect)[] = [];
        for (let i = 0; i < 4; i++) {
          const pt = pick(pts, i + 2);
          const job = await createStockJob(tx, admin, { productTypeId: pt.id, materialId: "dummy-teak", width: 3 + i, height: 2 + (i % 2), sides: 1, qty: 1, notes: `${P} stock job`, dueDate: null });
          inc("stock jobs");
          if (i === 3) continue;
          await runTo(job.id, "ready", false);
          const [rs] = await tx.select().from(s.readyStock).where(eq(s.readyStock.orderId, job.id));
          if (rs) ready.push(rs);
        }
        for (const [i, rs] of ready.slice(0, 2).entries()) {
          const o = await sellReadyStock(tx, rs.id, pick(customers, i + 10).id, admin, { amount: rs.finalPricePaise / 100, mode: mode(i) });
          if (i === 0) await dispatchOrder(tx, o.id, { amount: 0, mode: mode(0) }, admin);
          inc("ready stock sold");
        }
      }

      /* Expenses, worker pay, manual vouchers */
      const cats = c.expenseCategories;
      for (let i = 0; i < 24; i++) {
        const amount = [45000, 12500, 3800, 2400, 6200, 9000, 1500, 7000][i % 8];
        const [e] = await tx
          .insert(s.expenses)
          .values({ date: ago(92 - i * 4), category: pick(cats, i), description: `${P} ${pick(cats, i).toLowerCase()} – entry ${i + 1}`, amountPaise: toPaise(amount), gstPaise: i % 3 === 0 ? toPaise(amount * 0.18) : 0, mode: mode(i), receiptRef: `DUMMY-R${i + 1}`, createdBy: admin.id })
          .returning();
        await postExpense(tx, e.id);
        inc("expenses");
      }
      for (const [i, w] of workers.entries())
        for (const type of ["advance", "payment"] as const) {
          const [p] = await tx
            .insert(s.workerPayments)
            .values({ workerId: w.id, amountPaise: toPaise(type === "advance" ? 2000 : 1500 + i * 500), type, date: ago(type === "advance" ? 40 : 7), mode: mode(i), note: `${P} ${type}` })
            .returning();
          await postWorkerPayment(tx, p.id);
          inc("worker payments");
        }
      const cash = await sysLedger(tx, "cash");
      const bank = await sysLedger(tx, "bank");
      const vouchers: Parameters<typeof postVoucher>[1][] = [
        { type: "contra", date: ago(30), narration: `${P} cash deposited in bank`, entries: [{ ledgerId: bank, dr: toPaise(50000) }, { ledgerId: cash, cr: toPaise(50000) }] },
        { type: "contra", date: ago(10), narration: `${P} cash withdrawn for petty expenses`, entries: [{ ledgerId: cash, dr: toPaise(10000) }, { ledgerId: bank, cr: toPaise(10000) }] },
        { type: "receipt", date: ago(12), narration: `${P} advance received on account`, partyLedgerId: customers[1].ledgerId, entries: [{ ledgerId: bank, dr: toPaise(5000) }, { ledgerId: customers[1].ledgerId, cr: toPaise(5000) }] },
        { type: "payment", date: ago(8), narration: `${P} paid supplier on account`, partyLedgerId: suppliers[1].ledgerId, entries: [{ ledgerId: suppliers[1].ledgerId, dr: toPaise(15000) }, { ledgerId: bank, cr: toPaise(15000) }] },
      ];
      for (const v of vouchers) await postVoucher(tx, { ...v, createdBy: admin.id });
      inc("manual vouchers", vouchers.length);

      await tx.delete(s.overheadRates);
      await audit(tx, admin.id, "create", "dummy_data", null, null, count);
      return count;
    }),
  );
}

/** Removes everything created by fillDummyData (and anything else named "Dummy …" / numbered "DUMMY-…"). Real data is untouched. */
export async function clearDummyData(db: DB, admin: CurrentUser) {
  return db.transaction(async (tx: Tx) => {
    const ids = async <T extends { id: number | string }>(rows: Promise<T[]>) => (await rows).map((r) => r.id);
    const custIds = (await ids(tx.select({ id: s.customers.id }).from(s.customers).where(like(s.customers.name, `${P} %`)))) as number[];
    const supIds = (await ids(tx.select({ id: s.suppliers.id }).from(s.suppliers).where(like(s.suppliers.name, `${P} %`)))) as number[];
    const workerIds = (await ids(tx.select({ id: s.workers.id }).from(s.workers).where(like(s.workers.name, `${P} %`)))) as number[];
    const staffIds = (await ids(tx.select({ id: s.staff.id }).from(s.staff).where(like(s.staff.name, `${P} %`)))) as number[];
    const itemIds = (await ids(tx.select({ id: s.items.id }).from(s.items).where(like(s.items.sku, "DUMMY-%")))) as number[];
    const matIds = (await ids(tx.select({ id: s.materials.id }).from(s.materials).where(like(s.materials.id, "dummy-%")))) as string[];
    const any = <T>(arr: T[], f: (a: T[]) => ReturnType<typeof inArray>) => (arr.length ? f(arr) : sql`false`);

    const orderIds = (await ids(
      tx
        .select({ id: s.orders.id })
        .from(s.orders)
        .where(or(like(s.orders.code, "DUMMY-%"), any(custIds, (a) => inArray(s.orders.customerId, a)), any(matIds, (a) => inArray(s.orders.materialId, a)))),
    )) as number[];
    const billIds = (await ids(
      tx
        .select({ id: s.bills.id })
        .from(s.bills)
        .where(or(like(s.bills.number, "DUMMY-%"), any(custIds, (a) => inArray(s.bills.customerId, a)), any(supIds, (a) => inArray(s.bills.supplierId, a)))),
    )) as number[];
    const purchaseIds = (await ids(
      tx
        .select({ id: s.materialPurchases.id })
        .from(s.materialPurchases)
        .where(or(like(s.materialPurchases.invoiceRef, "DUMMY-%"), any(supIds, (a) => inArray(s.materialPurchases.supplierId, a)), any(matIds, (a) => inArray(s.materialPurchases.materialId, a)))),
    )) as number[];

    if (billIds.length) {
      await tx.delete(s.billPayments).where(inArray(s.billPayments.billId, billIds));
      await tx.delete(s.billLines).where(inArray(s.billLines.billId, billIds));
      await tx.delete(s.itemMovements).where(inArray(s.itemMovements.billId, billIds));
      await tx.delete(s.stockMovements).where(inArray(s.stockMovements.billId, billIds));
      await tx.delete(s.bills).where(inArray(s.bills.id, billIds));
    }
    if (orderIds.length) {
      await tx.delete(s.invoices).where(inArray(s.invoices.orderId, orderIds));
      await tx.delete(s.customerPayments).where(inArray(s.customerPayments.orderId, orderIds));
      await tx.delete(s.productionStages).where(inArray(s.productionStages.orderId, orderIds));
      await tx.delete(s.stockMovements).where(inArray(s.stockMovements.orderId, orderIds));
      await tx.delete(s.readyStock).where(or(inArray(s.readyStock.orderId, orderIds), inArray(s.readyStock.saleOrderId, orderIds)));
      await tx.delete(s.orders).where(inArray(s.orders.id, orderIds));
    }
    if (custIds.length) {
      await tx.delete(s.quotes).where(inArray(s.quotes.customerId, custIds));
      await tx.delete(s.enquiries).where(inArray(s.enquiries.customerId, custIds));
    }
    await tx.delete(s.quotes).where(like(s.quotes.code, "DUMMY-%"));
    if (purchaseIds.length) {
      await tx.delete(s.supplierPayments).where(inArray(s.supplierPayments.purchaseId, purchaseIds));
      await tx.delete(s.stockMovements).where(inArray(s.stockMovements.purchaseId, purchaseIds));
      await tx.delete(s.materialPurchases).where(inArray(s.materialPurchases.id, purchaseIds));
    }
    if (itemIds.length) {
      await tx.delete(s.itemMovements).where(inArray(s.itemMovements.itemId, itemIds));
      await tx.delete(s.billLines).where(inArray(s.billLines.itemId, itemIds));
      await tx.delete(s.items).where(inArray(s.items.id, itemIds));
    }
    if (matIds.length) {
      await tx.delete(s.stockMovements).where(inArray(s.stockMovements.materialId, matIds));
      await tx.delete(s.bomLines).where(inArray(s.bomLines.materialId, matIds));
      await tx.delete(s.materials).where(inArray(s.materials.id, matIds));
    }
    if (workerIds.length) {
      await tx.delete(s.workerPayments).where(inArray(s.workerPayments.workerId, workerIds));
      await tx.delete(s.productionStages).where(inArray(s.productionStages.workerId, workerIds));
      await tx.update(s.users).set({ workerId: null }).where(inArray(s.users.workerId, workerIds));
      await tx.delete(s.workers).where(inArray(s.workers.id, workerIds));
    }
    if (staffIds.length) {
      await tx.delete(s.salaryPayments).where(inArray(s.salaryPayments.staffId, staffIds));
      await tx.delete(s.staff).where(inArray(s.staff.id, staffIds));
    }
    await tx.delete(s.expenses).where(like(s.expenses.description, `${P} %`));
    await tx.delete(s.fixedAssets).where(like(s.fixedAssets.name, `${P} %`));

    // Vouchers: everything numbered DUMMY-…, manual "Dummy …" entries, and auto vouchers whose source row is gone.
    const orphanSql = sql`(${s.vouchers.sourceType} = 'bill' and not exists (select 1 from bills b where b.id::text = ${s.vouchers.sourceId}))
      or (${s.vouchers.sourceType} = 'bill_payment' and not exists (select 1 from bill_payments p where p.id::text = ${s.vouchers.sourceId}))
      or (${s.vouchers.sourceType} = 'customer_payment' and not exists (select 1 from customer_payments p where p.id::text = ${s.vouchers.sourceId}))
      or (${s.vouchers.sourceType} = 'invoice' and not exists (select 1 from invoices i where i.id::text = ${s.vouchers.sourceId}))
      or (${s.vouchers.sourceType} = 'material_purchase' and not exists (select 1 from material_purchases m where m.id::text = ${s.vouchers.sourceId}))
      or (${s.vouchers.sourceType} = 'supplier_payment' and not exists (select 1 from supplier_payments p where p.id::text = ${s.vouchers.sourceId}))
      or (${s.vouchers.sourceType} = 'expense' and not exists (select 1 from expenses e where e.id::text = ${s.vouchers.sourceId}))
      or (${s.vouchers.sourceType} = 'salary_payment' and not exists (select 1 from salary_payments p where p.id::text = ${s.vouchers.sourceId}))
      or (${s.vouchers.sourceType} = 'worker_payment' and not exists (select 1 from worker_payments p where p.id::text = ${s.vouchers.sourceId}))
      or (${s.vouchers.sourceType} = 'production_stage' and not exists (select 1 from production_stages p where p.id::text = ${s.vouchers.sourceId}))`;
    const vIds = (await ids(
      tx
        .select({ id: s.vouchers.id })
        .from(s.vouchers)
        .where(or(like(s.vouchers.number, "DUMMY-%"), and(isNull(s.vouchers.sourceType), like(s.vouchers.narration, `${P} %`)), orphanSql)),
    )) as number[];
    if (vIds.length) {
      await tx.delete(s.voucherEntries).where(inArray(s.voucherEntries.voucherId, vIds));
      await tx.delete(s.vouchers).where(inArray(s.vouchers.id, vIds));
    }

    // Ledgers of dummy parties (only if nothing real was posted to them).
    const ledIds = (await ids(
      tx
        .select({ id: s.ledgers.id })
        .from(s.ledgers)
        .where(or(any(custIds, (a) => inArray(s.ledgers.customerId, a)), any(supIds, (a) => inArray(s.ledgers.supplierId, a)), any(workerIds, (a) => inArray(s.ledgers.workerId, a)))),
    )) as number[];
    let ledgersKept = 0;
    if (ledIds.length) {
      const used = new Set((await tx.select({ id: s.voucherEntries.ledgerId }).from(s.voucherEntries).where(inArray(s.voucherEntries.ledgerId, ledIds))).map((r) => r.id));
      const free = ledIds.filter((id) => !used.has(id));
      ledgersKept = ledIds.length - free.length;
      if (free.length) await tx.delete(s.ledgers).where(inArray(s.ledgers.id, free));
      if (ledgersKept) await tx.update(s.ledgers).set({ customerId: null, supplierId: null, workerId: null }).where(inArray(s.ledgers.id, [...used]));
    }
    if (custIds.length) await tx.delete(s.customers).where(inArray(s.customers.id, custIds));
    if (supIds.length) await tx.delete(s.suppliers).where(inArray(s.suppliers.id, supIds));
    // Expense-head ledgers the fill created and that nothing real has used since.
    const [mark] = await tx.select().from(s.settings).where(eq(s.settings.key, "dummy"));
    const from = (mark?.value as { ledgerIdFrom?: number } | undefined)?.ledgerIdFrom;
    const cats = loadConfig().expenseCategories;
    if (from != null && cats.length) {
      await tx.execute(sql`delete from ledgers l where l.id > ${from} and l.name in (${sql.join(
        cats.map((c) => sql`${c}`),
        sql`, `,
      )}) and l.system is null and l.tally_guid is null and l.opening_paise = 0
        and l.customer_id is null and l.supplier_id is null and l.worker_id is null
        and not exists (select 1 from voucher_entries e where e.ledger_id = l.id)`);
    }
    await tx.delete(s.settings).where(eq(s.settings.key, "dummy"));
    await tx.delete(s.counters).where(like(s.counters.key, "dummy:%"));
    await tx.delete(s.overheadRates);
    const result = { customers: custIds.length, suppliers: supIds.length, orders: orderIds.length, bills: billIds.length, items: itemIds.length, purchases: purchaseIds.length, vouchers: vIds.length, ledgersKept };
    await audit(tx, admin.id, "delete", "dummy_data", null, null, result);
    return result;
  });
}
