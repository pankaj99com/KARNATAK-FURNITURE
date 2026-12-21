import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { getDb, schema as s } from "@/db";
import { requireAction, ForbiddenError } from "@/lib/auth";
import { addMonths, monthEnd, monthStart } from "@/lib/calc/finance";
import { monthlyPnl, workerLedger } from "@/server/finance";
import { thisMonth } from "@/server/core";

function csv(rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const t = v == null ? "" : String(v);
    // Prefix formula-like cells so spreadsheets don't execute them.
    const safe = /^[=+\-@]/.test(t) && isNaN(Number(t)) ? `'${t}` : t;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  try {
    await requireAction("finance.manage");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof ForbiddenError ? 403 : 401 });
  }
  const { name } = await params;
  const m = req.nextUrl.searchParams.get("month");
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : thisMonth();
  const from = monthStart(month);
  const to = monthEnd(month);
  const db = await getDb();
  let rows: (string | number | null)[][] = [];

  switch (name) {
    case "order-profit": {
      const p = await monthlyPnl(db, month);
      rows = [["invoice", "revenue", "material", "labour", "overhead", "profit"], ...p.perOrder.map((r) => [r.invoice, r.revenue, r.material, r.labour, r.overhead, r.profit])];
      break;
    }
    case "pnl-12-months": {
      rows = [["month", "revenue", "material", "labour", "gross_profit", "overheads", "net_profit", "net_margin_pct", "break_even_revenue"]];
      for (let i = 11; i >= 0; i--) {
        const mm = addMonths(month, -i);
        const p = await monthlyPnl(db, mm);
        rows.push([mm, p.revenue, p.materialCost, p.labourCost, p.grossProfit, p.overheads, p.netProfit, Number(p.netMarginPercent.toFixed(1)), p.breakEvenRevenue ? Math.round(p.breakEvenRevenue) : null]);
      }
      break;
    }
    case "worker-payouts": {
      const l = await workerLedger(db);
      rows = [["worker", "sq_ft", "earned", "paid", "advances", "balance"], ...l.map((r) => [r.worker.name, r.sqFt, r.earned, r.paid, r.advances, r.balance])];
      break;
    }
    case "material-usage": {
      const u = await db
        .select({
          id: s.stockMovements.materialId,
          type: s.stockMovements.type,
          q: sql<number>`sum(${s.stockMovements.quantity})::float8`,
          v: sql<number>`sum(${s.stockMovements.valuePaise})::float8`,
        })
        .from(s.stockMovements)
        .where(and(gte(s.stockMovements.date, from), lte(s.stockMovements.date, to)))
        .groupBy(s.stockMovements.materialId, s.stockMovements.type);
      rows = [["material", "type", "quantity", "value"], ...u.map((r) => [r.id, r.type, Number(r.q), Number(r.v) / 100])];
      break;
    }
    case "enquiry-conversion": {
      const e = await db
        .select({ status: s.enquiries.status, source: s.customers.source, n: sql<number>`count(*)::int` })
        .from(s.enquiries)
        .leftJoin(s.customers, eq(s.enquiries.customerId, s.customers.id))
        .where(and(gte(s.enquiries.createdAt, new Date(`${from}T00:00:00Z`)), lte(s.enquiries.createdAt, new Date(`${to}T23:59:59Z`))))
        .groupBy(s.enquiries.status, s.customers.source);
      rows = [["source", "status", "count"], ...e.map((r) => [r.source, r.status, r.n])];
      break;
    }
    case "delays": {
      const o = await db.select().from(s.orders);
      rows = [
        ["order", "status", "due_date", "ready_at", "days_late"],
        ...o
          .filter((x) => x.dueDate)
          .map((x) => {
            const end = x.readyAt ? x.readyAt.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
            const late = Math.round((Date.parse(end) - Date.parse(x.dueDate!)) / 86_400_000);
            return [x.code, x.status, x.dueDate, x.readyAt?.toISOString().slice(0, 10) ?? null, Math.max(0, late)];
          })
          .filter((r) => (r[4] as number) > 0),
      ];
      break;
    }
    default:
      return NextResponse.json({ error: "Unknown report" }, { status: 404 });
  }
  return new NextResponse(csv(rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-${month}.csv"`, "Cache-Control": "no-store" },
  });
}
