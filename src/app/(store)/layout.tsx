import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getBrand } from "@/lib/config";
import { CartCount } from "@/components/store/cart";

export default function StoreLayout({ children }: { children: React.ReactNode }) {
  const b = getBrand();
  if (!b.features.onlineStore) redirect("/login");
  return (
    <div className="min-h-screen">
      <header className="bg-brand-dark text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="flex items-center gap-2">
            <Image src={b.logo} alt="" width={40} height={40} unoptimized className="rounded bg-white p-0.5" />
            <span className="text-lg font-bold">{b.name}</span>
          </Link>
          <nav className="flex flex-wrap gap-1 text-sm" aria-label="Store">
            <Link href="/" className="rounded px-3 py-2.5 hover:bg-white/10">
              Furniture
            </Link>
            {b.features.readyStockStore && (
              <Link href="/ready" className="rounded px-3 py-2.5 hover:bg-white/10">
                Ready to deliver
              </Link>
            )}
            <Link href="/track" className="rounded px-3 py-2.5 hover:bg-white/10">
              Track order
            </Link>
            <Link href="/cart" className="rounded bg-accent px-3 py-2.5 font-semibold text-white">
              <CartCount />
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      <footer className="border-t border-slate-200 py-6 text-center text-sm text-slate-500">
        {b.legalName} · {b.address} · {b.phone}
        <div className="mt-1">
          <Link href="/login" className="link">
            Staff login
          </Link>
        </div>
      </footer>
    </div>
  );
}
