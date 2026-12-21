import type { Metadata, Viewport } from "next";
import { getBrand } from "@/lib/config";
import "./globals.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const b = getBrand();
  return {
    title: { default: b.name, template: `%s · ${b.name}` },
    description: b.tagline,
    applicationName: b.name,
    icons: { icon: b.favicon ? [{ url: b.favicon }] : undefined, apple: [{ url: "/icons/apple-180", sizes: "180x180" }] },
    appleWebApp: { capable: true, title: b.name, statusBarStyle: "default" },
    formatDetection: { telephone: false },
  };
}

export function generateViewport(): Viewport {
  return { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: getBrand().colors.dark };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const b = getBrand();
  const style = {
    "--brand-primary": b.colors.primary,
    "--brand-dark": b.colors.dark,
    "--brand-accent": b.colors.accent,
    "--brand-font": b.fontFamily,
  } as React.CSSProperties;
  return (
    <html lang="en" style={style}>
      <body>{children}</body>
    </html>
  );
}
