import { getBrand } from "@/lib/config";

/** Web app manifest built from the active brand. Linked only from staff pages (login + admin). */
export function GET() {
  const b = getBrand();
  const manifest = {
    id: "/admin",
    name: b.name,
    short_name: b.name.length > 12 ? b.name.split(/\s+/)[0] : b.name,
    description: b.tagline,
    start_url: "/admin",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#ffffff",
    theme_color: b.colors.dark,
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Production board", url: "/admin/production", icons: [{ src: "/icons/192", sizes: "192x192" }] },
      { name: "New enquiry", url: "/admin/enquiries", icons: [{ src: "/icons/192", sizes: "192x192" }] },
      { name: "New quote", url: "/admin/quotes/new", icons: [{ src: "/icons/192", sizes: "192x192" }] },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" },
  });
}
