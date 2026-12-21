import fs from "node:fs";
import path from "node:path";

/**
 * Creates a new client brand by copying the default one.
 *   npm run brand:new -- acme-interiors
 * Then edit brands/<id>/brand.config.json and replace public/brands/<id>/logo.svg (or logo.png).
 */
const id = process.argv[2];
if (!id || !/^[a-z0-9-]+$/.test(id)) {
  console.error("Usage: npm run brand:new -- <brand-id>   (lowercase letters, digits, dashes)");
  process.exit(1);
}
const from = process.argv[3] ?? "default";
const cfgSrc = path.join("brands", from);
const cfgDst = path.join("brands", id);
const pubSrc = path.join("public", "brands", from);
const pubDst = path.join("public", "brands", id);
if (fs.existsSync(cfgDst)) {
  console.error(`brands/${id} already exists.`);
  process.exit(1);
}
fs.cpSync(cfgSrc, cfgDst, { recursive: true });
fs.cpSync(pubSrc, pubDst, { recursive: true });
console.log(`Created brands/${id}/brand.config.json and public/brands/${id}/.
Next:
  1. Edit brands/${id}/brand.config.json (name, colours, GST, rates…)
  2. Replace public/brands/${id}/logo.svg (or add logo.png and set brand.logoPath to "logo.png")
  3. In the client's Vercel project set BRAND_ID=${id}`);
