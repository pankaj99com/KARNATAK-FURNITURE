"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavGroup = { title: string; items: { href: string; label: string; icon: string }[] };

/** Grouped side menu; highlights the current page and closes the mobile drawer after a tap. */
export function AdminNav({ groups, storeLabel }: { groups: NavGroup[]; storeLabel?: string }) {
  const path = usePathname();
  const active = (href: string) => (href === "/admin" ? path === "/admin" : path === href || path.startsWith(`${href}/`));
  const close = (e: React.MouseEvent) => {
    const d = (e.currentTarget as HTMLElement).closest("details");
    if (d) d.open = false;
  };
  return (
    <nav className="flex flex-col gap-4 px-3 py-3" aria-label="Main">
      {groups.map((g) => (
        <div key={g.title}>
          <div className="px-3 pb-1 text-[11px] font-bold tracking-[0.12em] text-accent/90 uppercase">{g.title}</div>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((i) => {
              const on = active(i.href);
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    onClick={close}
                    aria-current={on ? "page" : undefined}
                    className={`flex min-h-[40px] items-center gap-3 rounded-lg px-3 py-2 text-[14.5px] font-medium transition ${
                      on ? "bg-white text-brand-dark shadow-sm" : "text-white/90 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center rounded-md text-[15px] ${on ? "bg-accent/25" : "bg-white/10"}`}>
                      {i.icon}
                    </span>
                    <span className="truncate">{i.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {storeLabel && (
        <Link href="/" onClick={close} className="rounded-lg px-3 py-2 text-sm text-white/80 hover:bg-white/10 hover:text-white">
          {storeLabel}
        </Link>
      )}
    </nav>
  );
}
