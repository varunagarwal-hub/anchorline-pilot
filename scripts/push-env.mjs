// Copies the filled-in values from .env.local to Vercel (production only). Prints names, never values. The dev database URL and the cron-job.org key stay here.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parse } from "dotenv";
const env = parse(readFileSync(".env.local")), SKIP = new Set(["DATABASE_URL_DEV", "CRONJOB_API_KEY"]);
let bad = 0;
for (const [k, v] of Object.entries(env)) {
  if (SKIP.has(k) || k.startsWith("VERCEL_")) continue;
  if (!v) { console.log("blank   ", k); continue; }
  const r = spawnSync("vercel", ["env", "add", k, "production", "--force"], { input: v, shell: process.platform === "win32", encoding: "utf8" });
  if (r.status) bad++;
  console.log(r.status ? "FAILED  " : "set     ", k);
}
process.exitCode = bad ? 1 : 0;
