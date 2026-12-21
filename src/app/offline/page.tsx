import Link from "next/link";
import Image from "next/image";
import { getBrand } from "@/lib/config";

export const metadata = { title: "Offline", manifest: "/app.webmanifest" };

export default function OfflinePage() {
  const b = getBrand();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <Image src={b.logo} alt="" width={64} height={64} unoptimized />
      <h1 className="text-xl font-bold text-brand-dark">You&apos;re offline</h1>
      <p className="max-w-xs text-sm text-slate-600">{b.name} needs an internet connection to load orders, prices and stock. Check your connection and try again.</p>
      <Link href="/admin" className="btn">
        Try again
      </Link>
    </main>
  );
}
