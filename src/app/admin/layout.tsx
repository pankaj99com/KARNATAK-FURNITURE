import Image from "next/image";
import Link from "next/link";
import { getBrand } from "@/lib/config";
import { requirePage } from "@/lib/auth";
import { can, type Permission } from "@/lib/permissions";
import { boardsFor } from "@/lib/boards";
import { logout } from "@/server/actions/auth";
import { InstallApp } from "@/components/InstallApp";

export const metadata = { manifest: "/app.webmanifest" };

const NAV: { href: string; label: string; perm: Permission; feature?: "onlineStore" }[] = [
  { href: "/admin", label: "Dashboard", perm: "dashboard" },
  { href: "/admin/billing", label: "Billing", perm: "billing.sale" },
  { href: "/admin/accounts", label: "Accounts", perm: "accounts.view" },
  { href: "/admin/items", label: "Items & stock", perm: "items.manage" },
  { href: "/admin/enquiries", label: "Enquiries", perm: "sales.manage" },
  { href: "/admin/quotes", label: "Quotes", perm: "sales.manage" },
  { href: "/admin/customers", label: "Customers", perm: "sales.manage" },
  { href: "/admin/orders", label: "Orders", perm: "orders.view" },
  { href: "/admin/production", label: "Production board", perm: "production.view" },
  { href: "/admin/workers", label: "Workers & pay", perm: "workers.manage" },
  { href: "/admin/materials", label: "Materials & stock", perm: "materials.manage" },
  { href: "/admin/price-master", label: "Price master", perm: "price.view" },
  { href: "/admin/ready-stock", label: "Ready stock", perm: "store.manage" },
  { href: "/admin/finance", label: "Profit & loss", perm: "finance.manage" },
  { href: "/admin/expenses", label: "Expenses", perm: "finance.manage" },
  { href: "/admin/staff", label: "Staff & assets", perm: "finance.manage" },
  { href: "/admin/reports", label: "Reports", perm: "finance.manage" },
  { href: "/admin/users", label: "Users & settings", perm: "users.manage" },
  { href: "/admin/dummy-data", label: "Dummy data", perm: "users.manage" },
  { href: "/admin/audit", label: "Audit log", perm: "users.manage" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePage();
  const b = getBrand();
  const items = NAV.filter((n) => can(user.role, n.perm));
  if (!can(user.role, "billing.sale") && can(user.role, "billing.purchase")) items.splice(1, 0, { href: "/admin/billing", label: "Billing", perm: "billing.purchase" });
  if (can(user.role, "accounts.view") && !can(user.role, "sales.manage")) items.push({ href: "/admin/customers", label: "Customers", perm: "accounts.view" });
  if (boardsFor(user.role).length) items.splice(Math.min(items.length, can(user.role, "dashboard") ? 1 : 0), 0, { href: "/admin/boards", label: "Boards", perm: "dashboard" });
  if (user.role === "worker") items.push({ href: `/admin/workers/${user.workerId ?? 0}`, label: "My pay", perm: "workers.ownLedger" });

  const nav = (
    <nav className="flex flex-col gap-1 p-3" aria-label="Main">
      {items.map((i) => (
        <Link key={i.href} href={i.href} className="rounded-md px-3 py-2.5 text-sm font-medium text-white/90 hover:bg-white/10 hover:text-white">
          {i.label}
        </Link>
      ))}
      {b.features.onlineStore && (
        <Link href="/" className="mt-2 rounded-md px-3 py-2.5 text-sm text-white/70 hover:bg-white/10">
          View store ↗
        </Link>
      )}
    </nav>
  );

  const brandBlock = (
    <div className="flex items-center gap-2 px-4 py-4">
      <Image src={b.logo} alt="" width={36} height={36} unoptimized className="rounded bg-white p-0.5" />
      <span className="text-base font-bold text-white">{b.name}</span>
    </div>
  );

  const userBlock = (
    <div className="border-t border-white/15 p-3 text-sm text-white/80">
      <div className="-mx-3 mb-2">
        <InstallApp appName={b.name} variant="sidebar" />
      </div>
      <div className="font-semibold text-white">{user.name}</div>
      <div className="mb-2 capitalize">{user.role}</div>
      <div className="flex gap-2">
        <Link href="/change-password" className="underline">
          Password
        </Link>
        <form action={logout}>
          <button className="underline">Sign out</button>
        </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="no-print hidden w-60 shrink-0 flex-col bg-brand-dark lg:flex">
        {brandBlock}
        <div className="flex-1 overflow-y-auto">{nav}</div>
        {userBlock}
      </aside>
      <details className="no-print group bg-brand-dark lg:hidden">
        <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between px-2">
          {brandBlock}
          <span className="px-3 text-sm font-semibold text-white">Menu ☰</span>
        </summary>
        {nav}
        {userBlock}
      </details>
      <main className="min-w-0 flex-1 p-4 lg:p-6">
        <div className="lg:hidden">
          <InstallApp appName={b.name} />
        </div>
        {children}
      </main>
    </div>
  );
}
