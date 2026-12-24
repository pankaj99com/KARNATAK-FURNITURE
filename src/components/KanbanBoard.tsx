import Link from "next/link";
import { paise } from "@/components/ui";
import type { Column } from "@/server/boards";
import { getT } from "@/lib/lang";

const HEAD: Record<string, string> = {
  bad: "border-t-red-500",
  warn: "border-t-amber-500",
  good: "border-t-emerald-500",
};
const CARD: Record<string, string> = {
  bad: "border-l-4 border-l-red-500",
  warn: "border-l-4 border-l-amber-500",
  good: "border-l-4 border-l-emerald-500",
};

/** Read-only Kanban board: columns with count and total, cards link to the record. */
export async function KanbanBoard({ columns, limit = 60, showAmounts = true }: { columns: Column[]; limit?: number; showAmounts?: boolean }) {
  const t = await getT();
  const grand = columns.reduce((a, c) => a + c.cards.reduce((x, k) => x + (k.amount ?? 0), 0), 0);
  return (
    <div className="flex gap-3 overflow-x-auto pb-4" role="list" aria-label="Board">
      {columns.map((col) => {
        const total = col.cards.reduce((a, c) => a + (c.amount ?? 0), 0);
        return (
          <section key={col.id} role="listitem" aria-label={col.title} className={`flex max-h-[75vh] w-72 shrink-0 flex-col rounded-lg border-t-4 bg-slate-100/90 shadow-sm ${HEAD[col.tone ?? ""] ?? "border-t-slate-400"}`}>
            <header className="px-3 pt-2 pb-1">
              <div className="flex items-center justify-between text-sm font-semibold text-slate-800">
                <span>{t(col.title)}</span>
                <span className="rounded-full bg-white px-2 py-0.5 text-xs">{col.cards.length}</span>
              </div>
              {showAmounts && total > 0 && (
                <div className="text-xs text-slate-600">
                  {paise(total)}
                  {grand > 0 && <span className="text-slate-400"> · {Math.round((total / grand) * 100)}%</span>}
                </div>
              )}
              {col.note && <div className="text-xs text-slate-600">{t(col.note)}</div>}
            </header>
            <div className="flex-1 space-y-2 overflow-y-auto p-2">
              {col.cards.slice(0, limit).map((c) => {
                const body = (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-slate-900">{c.title}</span>
                      {showAmounts && c.amount != null && <span className="whitespace-nowrap text-sm font-semibold tabular-nums">{paise(c.amount)}</span>}
                    </div>
                    {c.subtitle && <div className="text-xs text-slate-600">{c.subtitle}</div>}
                    {c.meta && <div className={`text-xs ${c.tone === "bad" ? "font-medium text-red-700" : "text-slate-500"}`}>{c.meta}</div>}
                  </>
                );
                const cls = `block rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-sm ${CARD[c.tone ?? ""] ?? ""}`;
                return c.href ? (
                  <Link key={c.id} href={c.href} className={`${cls} hover:ring-2 hover:ring-brand/40`}>
                    {body}
                  </Link>
                ) : (
                  <div key={c.id} className={cls}>
                    {body}
                  </div>
                );
              })}
              {col.cards.length > limit && <div className="px-1 text-xs text-slate-500">+ {col.cards.length - limit} more (sorted; open the full report for all)</div>}
              {col.cards.length === 0 && <div className="px-1 py-6 text-center text-xs text-slate-600">{t("Nothing here")}</div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
