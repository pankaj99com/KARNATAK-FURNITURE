import "dotenv/config";
import fs from "node:fs";
import { closeDb, getDb } from "@/db";
import { importTallyMasters } from "@/server/tally-import";

/** CLI: npm run import:tally -- "C:\path\Master_Converted.xlsx" */
async function main() {
  const file = process.argv[2];
  if (!file || !fs.existsSync(file)) throw new Error("Usage: npm run import:tally -- <path to Tally masters .xlsx>");
  const db = await getDb();
  const r = await importTallyMasters(db, new Uint8Array(fs.readFileSync(file)));
  console.log(`Company: ${r.company ?? "-"}`);
  console.log(`Groups created: ${r.groupsCreated}`);
  console.log(`Ledgers created: ${r.ledgersCreated}, updated: ${r.ledgersUpdated}`);
  console.log(`Customers created: ${r.customersCreated}, suppliers created: ${r.suppliersCreated}`);
  if (r.skipped.length) console.log(`Skipped:\n  ${r.skipped.join("\n  ")}`);
  await closeDb();
  process.exit(0);
}

main().catch(async (e) => {
  console.error(e);
  await closeDb().catch(() => {});
  process.exit(1);
});
