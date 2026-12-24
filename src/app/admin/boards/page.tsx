import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { boardsFor, type BoardId } from "@/lib/boards";
import { KanbanBoard } from "@/components/KanbanBoard";
import { PageHeader } from "@/components/ui";
import { PrintButton } from "@/components/PrintButton";
import { billsBoard, collectionsBoard, ordersBoard, payablesBoard, salesBoard, stockBoard, type Column } from "@/server/boards";
import { today } from "@/server/core";
import { getT } from "@/lib/lang";

export const metadata = { title: "Boards" };

const FULL: Record<BoardId, { href: string; label: string }> = {
  sales: { href: "/admin/enquiries", label: "Enquiries list" },
  orders: { href: "/admin/orders", label: "Orders list" },
  collections: { href: "/admin/accounts/outstanding", label: "Outstandings report" },
  payables: { href: "/admin/accounts/outstanding?kind=payable", label: "Payables report" },
  bills: { href: "/admin/billing", label: "All bills" },
  stock: { href: "/admin/items", label: "Items & stock" },
};

export default async function BoardsPage({ searchParams }: { searchParams: Promise<{ b?: string; kind?: string; month?: string }> }) {
  const user = await requirePage();
  const t = await getT();
  const allowed = boardsFor(user.role);
  if (!allowed.length) redirect("/admin?denied=1");
  const sp = await searchParams;
  const board = allowed.find((b) => b.id === sp.b) ?? allowed[0];
  const db = await getDb();
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : today().slice(0, 7);
  const billKinds = (["sale", "purchase"] as const).filter((k) => can(user.role, k === "sale" ? "billing.sale" : "billing.purchase"));
  const kind = billKinds.find((k) => k === sp.kind);

  let columns: Column[] = [];
  let showAmounts = true;
  switch (board.id) {
    case "sales":
      columns = await salesBoard(db);
      break;
    case "orders":
      showAmounts = can(user.role, "orders.edit");
      columns = await ordersBoard(db, showAmounts);
      break;
    case "collections":
      columns = await collectionsBoard(db);
      break;
    case "payables":
      columns = await payablesBoard(db);
      break;
    case "bills":
      columns = await billsBoard(db, kind ? [kind] : [...billKinds], month);
      break;
    case "stock":
      showAmounts = can(user.role, "items.manage") || user.role === "admin";
      columns = await stockBoard(db, { items: can(user.role, "items.manage"), materials: can(user.role, "materials.manage") });
      break;
  }
  const cards = columns.reduce((a, c) => a + c.cards.length, 0);

  return (
    <>
      <PageHeader
        title="Boards"
        subtitle="Kanban view of where everything stands. Cards open the record; numbers update as bills, payments and production are entered."
        actions={
          <>
            <Link href={FULL[board.id].href} className="btn-secondary">
              {t(FULL[board.id].label)}
            </Link>
            <PrintButton />
          </>
        }
      />
      <nav className="no-print mb-3 flex flex-wrap gap-1 border-b border-slate-200 pb-2" aria-label="Boards">
        {allowed.map((b) => (
          <Link
            key={b.id}
            href={`/admin/boards?b=${b.id}`}
            aria-current={b.id === board.id ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${b.id === board.id ? "bg-brand text-white" : "text-slate-700 hover:bg-slate-100"}`}
          >
            {t(b.label)}
          </Link>
        ))}
      </nav>
      {board.id === "bills" && (
        <form className="no-print mb-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="b" value="bills" />
          <label className="text-sm">
            <span className="mb-1 block font-medium">{t("Month")}</span>
            <input type="month" name="month" defaultValue={month} className="input" />
          </label>
          {billKinds.length > 1 && (
            <label className="text-sm">
              <span className="mb-1 block font-medium">{t("Type")}</span>
              <select name="kind" defaultValue={kind ?? ""} className="input">
                <option value="">{t("Sales and purchases")}</option>
                <option value="sale">{t("Sales")}</option>
                <option value="purchase">{t("Purchases")}</option>
              </select>
            </label>
          )}
          <button className="btn-secondary">{t("Show")}</button>
        </form>
      )}
      <p className="mb-2 text-sm text-slate-600">{cards} card(s)</p>
      <KanbanBoard columns={columns} showAmounts={showAmounts} />
    </>
  );
}
