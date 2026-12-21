import fs from "node:fs";
import path from "node:path";
import { ImageResponse } from "next/og";
import { brandId, loadConfig } from "@/lib/config";

export const runtime = "nodejs";

/**
 * Brand-generated PNG app icons: /icons/192, /icons/512, /icons/maskable-512, /icons/apple-180.
 * Built from the client's logo + primary colour, so no per-client icon files are needed.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size: key } = await params;
  const m = /^(maskable-|apple-)?(\d{2,4})$/.exec(key);
  const size = m ? Number(m[2]) : 0;
  if (!m || size < 48 || size > 1024) return new Response("Not found", { status: 404 });
  const maskable = m[1] === "maskable-";
  const c = loadConfig();
  const file = path.join(process.cwd(), "public", "brands", brandId(), path.basename(c.brand.logoPath));
  let logo: string | null = null;
  if (fs.existsSync(file)) {
    const ext = path.extname(file).toLowerCase();
    const mime = ext === ".svg" ? "image/svg+xml" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
    logo = `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
  }
  // Maskable icons need the logo inside the central safe zone (~80%).
  const inner = Math.round(size * (maskable ? 0.6 : 0.8));
  const initials = c.business.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: c.brand.primaryColor }}>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} width={inner} height={inner} alt="" style={{ objectFit: "contain" }} />
        ) : (
          <div style={{ color: "white", fontSize: Math.round(size * 0.4), fontWeight: 700 }}>{initials}</div>
        )}
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
