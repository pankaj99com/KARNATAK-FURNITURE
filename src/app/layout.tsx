import type { Metadata, Viewport } from "next";
import { getBrand } from "@/lib/config";
import { getLang } from "@/lib/lang";
import { LangProvider } from "@/components/LangProvider";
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

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const b = getBrand();
  const lang = await getLang();
  const style = {
    "--brand-primary": b.colors.primary,
    "--brand-dark": b.colors.dark,
    "--brand-accent": b.colors.accent,
    // Kannada needs a font with the script; phones and Windows have one of these built in.
    "--brand-font": `${b.fontFamily}, "Noto Sans Kannada", "Nirmala UI", "Tunga", sans-serif`,
  } as React.CSSProperties;
  return (
    <html lang={lang} style={style} className={lang === "kn" ? "kn-pending" : undefined}>
      <body>
        <LangProvider lang={lang}>{children}</LangProvider>
      </body>
    </html>
  );
}
