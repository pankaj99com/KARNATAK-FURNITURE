import Image from "next/image";
import Link from "next/link";
import { getBrand } from "@/lib/config";
import { requirePage } from "@/lib/auth";
import { getT } from "@/lib/lang";
import { can, type Permission, type Role } from "@/lib/permissions";
import { boardsFor } from "@/lib/boards";
import { logout } from "@/server/actions/auth";
import { InstallApp } from "@/components/InstallApp";
import { AdminNav, type NavGroup } from "@/components/AdminNav";
import { LanguageSwitch } from "@/components/LanguageSwitch";

export const metadata = { manifest: "/app.webmanifest" };

type Item = { href: string; label: string; icon: string; show: (r: Role) => boolean };
const p = (perm: Permission) => (r: Role) => can(r, perm);

const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Overview",
    items: [
      { href: "/admin", label: "Dashboard", icon: "🏠", show: p("dashboard") },
      { href: "/admin/boards", label: "Boards", icon: "🗂️", show: (r) => boardsFor(r).length > 0 },
    ],
  },
  {
    title: "Sell",
    items: [
      { href: "/admin/billing", label: "Billing", icon: "🧾", show: (r) => can(r, "billing.sale") || can(r, "billing.purchase") },
      { href: "/admin/enquiries", label: "Enquiries", icon: "💬", show: p("sales.manage") },
      { href: "/admin/quotes", label: "Quotes", icon: "📝", show: p("sales.manage") },
      { href: "/admin/customers", label: "Customers", icon: "👥", show: (r) => can(r, "sales.manage") || can(r, "accounts.view") },
      { href: "/admin/orders", label: "Orders", icon: "📦", show: p("orders.view") },
      { href: "/admin/ready-stock", label: "Ready stock", icon: "🛋️", show: p("store.manage") },
    ],
  },
  {
    title: "Make",
    items: [
      { href: "/admin/production", label: "Production board", icon: "🪚", show: p("production.view") },
      { href: "/admin/workers", label: "Workers & pay", icon: "👷", show: p("workers.manage") },
    ],
  },
  {
    title: "Stock",
    items: [
      { href: "/admin/items", label: "Items & stock", icon: "🏷️", show: p("items.manage") },
      { href: "/admin/materials", label: "Materials & stock", icon: "🪵", show: p("materials.manage") },
      { href: "/admin/price-master", label: "Price master", icon: "💲", show: p("price.view") },
    ],
  },
  {
    title: "Money",
    items: [
      { href: "/admin/accounts", label: "Accounts", icon: "📒", show: p("accounts.view") },
      { href: "/admin/finance", label: "Profit & loss", icon: "📈", show: p("finance.manage") },
      { href: "/admin/expenses", label: "Expenses", icon: "💸", show: p("finance.manage") },
      { href: "/admin/staff", label: "Staff & assets", icon: "🧑‍💼", show: p("finance.manage") },
      { href: "/admin/reports", label: "Reports", icon: "📊", show: p("finance.manage") },
    ],
  },
  {
    title: "Admin",
    items: [
      { href: "/admin/users", label: "Users & settings", icon: "⚙️", show: p("users.manage") },
      { href: "/admin/audit", label: "Audit log", icon: "🕒", show: p("users.manage") },
      { href: "/admin/dummy-data", label: "Dummy data", icon: "🧪", show: p("users.manage") },
    ],
  },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePage();
  const b = getBrand();
  const t = await getT();
  const groups: NavGroup[] = GROUPS.map((g) => ({
    title: t(g.title),
    items: g.items.filter((i) => i.show(user.role)).map((i) => ({ href: i.href, label: t(i.label), icon: i.icon })),
  })).filter((g) => g.items.length);
  if (user.role === "worker") groups.push({ title: t("Make"), items: [{ href: `/admin/workers/${user.workerId ?? 0}`, label: t("My pay"), icon: "💰" }] });

  const nav = <AdminNav groups={groups} storeLabel={b.features.onlineStore ? t("View store ↗") : undefined} />;

  const brandInner = (
    <>
      <Image src={b.logo} alt="" width={40} height={40} unoptimized className="rounded-lg shadow" />
      <span className="leading-tight">
        <span className="block text-[15px] font-bold text-white">{b.name}</span>
        {b.tagline && <span className="block max-w-[150px] truncate text-[11px] text-white/70">{b.tagline}</span>}
      </span>
    </>
  );
  const brandBlock = (
    <Link href="/admin" className="flex items-center gap-3 px-4 py-4">
      {brandInner}
    </Link>
  );
  // On phones the whole bar opens the menu, so the brand there is not a link.
  const brandMobile = <span className="flex items-center gap-3 px-4 py-3">{brandInner}</span>;

  const userBlock = (
    <div className="border-t border-white/10 bg-black/15 p-3 text-sm text-white/85">
      <div className="-mx-3 mb-2">
        <InstallApp appName={b.name} variant="sidebar" />
      </div>
      <div className="mb-3">
        <LanguageSwitch tone="dark" />
      </div>
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent font-bold text-brand-dark">
          {user.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-white">{user.name}</div>
          <div className="text-xs text-white/70">{t(user.role)}</div>
        </div>
      </div>
      <div className="mt-2 flex gap-2">
        <Link href="/change-password" className="flex-1 rounded-md bg-white/10 px-2 py-1.5 text-center text-xs font-semibold text-white hover:bg-white/20">
          {t("Password")}
        </Link>
        <form action={logout} className="flex-1">
          <button className="w-full rounded-md bg-white/10 px-2 py-1.5 text-xs font-semibold text-white hover:bg-white/20">{t("Sign out")}</button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-brand-dark bg-[linear-gradient(180deg,rgba(255,255,255,0.04),transparent_40%)] lg:flex">
        {brandBlock}
        <div className="flex-1 overflow-y-auto">{nav}</div>
        {userBlock}
      </aside>
      <details className="no-print group sticky top-0 z-40 bg-brand-dark shadow-md lg:hidden">
        <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between pr-3 [&::-webkit-details-marker]:hidden">
          {brandMobile}
          <span className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white">
            <span className="group-open:hidden">☰</span>
            <span className="hidden group-open:inline">✕</span>
            {t("Menu")}
          </span>
        </summary>
        <div className="max-h-[calc(100vh-60px)] overflow-y-auto">
          {nav}
          {userBlock}
        </div>
      </details>
      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
        <div className="lg:hidden">
          <InstallApp appName={b.name} />
        </div>
        <div className="mx-auto max-w-[1500px]">{children}</div>
      </main>
    </div>
  );
}
