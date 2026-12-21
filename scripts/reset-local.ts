import fs from "node:fs";

/** Local development only: wipes the embedded PGlite database, then migrates and seeds again. */
if (/^postgres(ql)?:\/\//.test(process.env.DATABASE_URL ?? "")) {
  console.error("DATABASE_URL points at Postgres. This command only resets the local PGlite database.");
  process.exit(1);
}
fs.rmSync(".data/pglite", { recursive: true, force: true });
console.log("Local database removed.");
import("./migrate");
