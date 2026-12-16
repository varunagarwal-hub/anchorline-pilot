/** Creates or updates every entry at cron-job.org. Needs CRONJOB_API_KEY, CRON_SECRET and APP_BASE_URL in .env.local. Safe to run again. `--off` disables them all. */
import { config } from "dotenv";
import { CRONS } from "../lib/schedule";
config({ path: ".env.local", quiet: true });
const { CRONJOB_API_KEY: key, CRON_SECRET: secret, APP_BASE_URL } = process.env;
if (!key || !secret || !APP_BASE_URL?.startsWith("https://")) throw new Error("Set CRONJOB_API_KEY, CRON_SECRET and APP_BASE_URL (https) in .env.local");
const enabled = !process.argv.includes("--off"), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function api(method: string, path: string, body?: unknown): Promise<any> {
  for (let n = 0; ; n++) {
    const r = await fetch(`https://api.cron-job.org${path}`, { method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 429 && n < 5) { await wait(15_000); continue; }
    if (!r.ok) throw new Error(`cron-job.org ${method} ${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    return r.json();
  }
}
const existing: { jobId: number; title: string }[] = (await api("GET", "/jobs")).jobs;
// Entries from an older, longer schedule are switched off, not deleted.
for (const j of existing.filter((x) => /^anchorline \d+ /.test(x.title) && !CRONS.some((c, i) => x.title === `anchorline ${i + 1} ${c.job}`))) { await api("PATCH", `/jobs/${j.jobId}`, { job: { enabled: false } }); console.log(`switched off ${j.title}`); await wait(1500); }
for (const [i, c] of CRONS.entries()) {
  const title = `anchorline ${i + 1} ${c.job}`, old = existing.find((j) => j.title === title);
  const job = { title, enabled, saveResponses: true, url: `${APP_BASE_URL.replace(/\/$/, "")}/api/jobs/${c.job}?async=1`, requestMethod: 0, schedule: { timezone: "America/New_York", expiresAt: 0, hours: c.hours, minutes: c.minutes, wdays: c.wdays, mdays: [-1], months: [-1] }, extendedData: { headers: { Authorization: `Bearer ${secret}` } }, notification: { onFailure: true, onSuccess: false, onDisable: true } };
  if (old) await api("PATCH", `/jobs/${old.jobId}`, { job }); else await api("PUT", "/jobs", { job });
  console.log(`${old ? "updated" : "created"} ${enabled ? "" : "(off) "}${title}: ${c.part}`);
  await wait(1500);
}
