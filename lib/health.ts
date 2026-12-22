import { inArray, sql } from "drizzle-orm";
import { db, newsClusters } from "./db";
import { alert } from "./email";
import { missingEnv } from "./env";
import type { Clock } from "./broker";
import { JOBS, lastGood, reapStuckRuns } from "./jobs/runner";
import { budgetExceeded } from "./llm";
import { getState, killSwitch } from "./state";
import { etDate, etToUtc } from "./time";

/** How old a job's last good run may be, in minutes, before it counts as stale while the market is open. */
const LIMIT: Record<string, number> = { ingest: 30, manage: 30, classify: 30, decide: 30, inbox: 40, snapshot: 45, learn: 130 };
/** When the current session began. Once the clock says "open", that is 9:30 New York time today: without it every job looked dead at the opening bell. */
export const sessionStartOf = (clock: Pick<Clock, "isOpen" | "nextOpen"> | null | undefined, now: number) => (!clock ? 0 : clock.isOpen ? +etToUtc(etDate(new Date(now)), "09:30") : +new Date(clock.nextOpen));
export async function healthReport() {
  const clock = await getState<Clock>("market_clock"), now = Date.now();
  // Derive "open" from the broker's last published times, so a dead scheduler can't freeze it at "closed".
  const open = clock ? (clock.isOpen ? now < +new Date(clock.nextClose) : now >= +new Date(clock.nextOpen) && now < +new Date(clock.nextOpen) + 6.5 * 3600e3) : false;
  const sessionStart = sessionStartOf(clock, now);
  const jobs = await Promise.all(JOBS.map(async (job) => {
    const r = await lastGood(job), age = r ? (now - +r.startedAt) / 60e3 : null, lim = LIMIT[job];
    const stale = open && !!lim && (age == null || age > lim) && now - sessionStart > lim * 60e3;
    return { job, lastGoodRun: r?.startedAt ?? null, status: r ? (stale ? "stale" : "ok") : "never run", minutesAgo: age == null ? null : Math.round(age) };
  }));
  const [q] = await db().select({ n: sql<number>`count(*)::int` }).from(newsClusters).where(inArray(newsClusters.status, ["pending", "queued_retry"]));
  return { marketOpen: open, jobs, killSwitch: await killSwitch(), queueDepth: q.n, missingConfiguration: missingEnv(), lastError: (await getState<{ job: string; error: string; at: string }>("last_error")) ?? null };
}
export async function healthIssues(): Promise<string[]> {
  const h = await healthReport(), out: string[] = [];
  for (const j of h.jobs) if (j.status === "stale") out.push(`The ${j.job} job has not succeeded for ${j.minutesAgo ?? "many"} minutes while the market is open.`);
  if (h.killSwitch.on) out.push(`Kill switch is ON: ${h.killSwitch.reason}. No new positions are opened.`);
  return out;
}
/** Runs after every job, so any job that is alive can report one that is dead. At most one email an hour per issue. */
export async function watchdog() {
  await reapStuckRuns();
  const hour = new Date().toISOString().slice(0, 13), h = await healthReport();
  const dead = h.jobs.filter((j) => (j.job === "ingest" || j.job === "manage") && j.status === "stale");
  if (dead.length) await alert(`stale:${hour}`, `${dead.map((d) => d.job).join(" and ")} not running`, `During market hours these jobs have had no successful run for over 30 minutes: ${dead.map((d) => `${d.job} (${d.minutesAgo ?? "never"} min)`).join(", ")}. Check the cron-job.org dashboard and the System tab.`);
  if (await budgetExceeded()) await alert(`budget:${hour.slice(0, 10)}`, "Daily model budget reached", "The notional model budget for today is used up. Reading new news is paused until midnight IST. Selling and risk checks continue as normal.");
}
