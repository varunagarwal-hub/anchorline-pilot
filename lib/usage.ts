import { and, gte, ne, sql } from "drizzle-orm";
import { db, jobRuns, llmCalls } from "./db";
import { CRON_RUNS } from "./schedule";
import { closeOf, runWindow } from "./window";
import { getCalendar } from "./ui-queries";
/** Free-plan limits as published or returned by each service, checked 15 Dec 2026. */
export const LIMITS = { vercelRuns: 1_000_000, neonHours: 100, neonGb: 1, groqDay: 100 };
export type Usage = { service: string; what: string; used: string; projected: string; limit: string; state: "ok" | "watch" | "over" | "unknown"; note: string };
const DAY = 864e5, n0 = (n: number) => Math.round(n).toLocaleString("en-US");
/** Counted from our own records, then carried forward at the same pace until the run ends. Limits reset on the 1st of each month. */
export async function freeTier(now = new Date()): Promise<{ until: string; rows: Usage[] }> {
  const w = await runWindow(), end = closeOf(await getCalendar(), w.runEnd), monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)), stop = new Date(Math.min(+monthEnd, +end)), left = Math.max(0, (+stop - +now) / DAY);
  const [[size], [runs], calls] = await Promise.all([db().select({ b: sql<number>`pg_database_size(current_database())::float8`, ours: sql<number>`(select coalesce(sum(pg_total_relation_size(c.oid)),0)::float8 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r')` }).from(sql`(select 1) x`), db().select({ n: sql<number>`count(*)::int`, first: sql<string>`min(started_at)`, all: sql<number>`(select extract(epoch from now() - min(started_at))::float8 from job_runs)` }).from(jobRuns).where(gte(jobRuns.startedAt, monthStart)),
    db().select({ p: llmCalls.provider, day: sql<string>`to_char(created_at at time zone 'UTC','YYYY-MM-DD')`, n: sql<number>`sum(attempts)::int`, rl: sql<number>`sum(rate_limited)::int` }).from(llmCalls).where(and(gte(llmCalls.createdAt, monthStart), ne(llmCalls.cacheHit, true))).groupBy(sql`1, 2`)]);
  const live = Math.max(0.25, (runs.all ?? 0) / 86400), gb = size.b / 1e9, gbDay = size.ours / 1e9 / live, totalLeft = Math.max(0, (+end - +now) / DAY), first = runs.first ? new Date(runs.first) : now;
  // The database is awake whenever a job ran in the last five minutes. While the pilot is live that is nearly always, about 5.7 hours a day at 0.25 units (Neon's own meter: 5.4 on the first day). With the quieter schedule after it: about 4.6.
  const awake = ((+now - +first) / 36e5) * 0.25, busy = Math.min(left, Math.max(0, (+closeOf(await getCalendar(), w.gradedEnd) - +now) / DAY)), hoursEnd = awake + busy * 5.7 + (left - busy) * 4.6, state = (x: number): Usage["state"] => (x > 1 ? "over" : x > 0.75 ? "watch" : "ok");
  const of = (p: string) => calls.filter((c) => c.p === p), peak = (p: string) => Math.max(0, ...of(p).map((c) => c.n)), limited = of("gemini").reduce((s, c) => s + c.rl, 0);
  return { until: w.runEnd, rows: [
    { service: "Vercel", what: "job runs this month", used: n0(runs.n), projected: n0(runs.n + left * CRON_RUNS), limit: n0(LIMITS.vercelRuns), state: state((runs.n + left * CRON_RUNS) / LIMITS.vercelRuns), note: "Page visits come on top. Vercel also limits processor time to 4 hours a month; its meter is only in the Vercel dashboard." },
    { service: "Neon", what: "database compute hours this month", used: `about ${awake.toFixed(0)}`, projected: `about ${hoursEnd.toFixed(0)}`, limit: String(LIMITS.neonHours), state: state(hoursEnd / LIMITS.neonHours), note: "An estimate from job times; testing adds to it. After 18 Dec, jobs outside US hours run less often so the database can sleep." },
    { service: "Neon", what: "storage", used: `${(gb * 1000).toFixed(0)} MB`, projected: `about ${((gb + gbDay * totalLeft) * 1000).toFixed(0)} MB`, limit: "1,000 MB", state: state((gb + gbDay * totalLeft) / LIMITS.neonGb), note: "Until the run ends." },
    { service: "Gemini", what: "busiest day, calls", used: n0(peak("gemini")), projected: "about the same", limit: "not published per account", state: limited ? "watch" : "unknown", note: limited ? `${limited} calls were slowed by its limit. Groq takes over when that happens.` : "No call has been refused so far. If that changes, Groq takes over, and then news waits in a queue." },
    { service: "Groq", what: "busiest day, calls", used: n0(peak("groq")), projected: "about the same", limit: String(LIMITS.groqDay), state: state(peak("groq") / LIMITS.groqDay), note: "Used to review weak trades and to grade every trade. If it runs out, weak trades are held, not bought." },
    { service: "cron-job.org", what: "job triggers a day", used: n0(CRON_RUNS), projected: "the same", limit: "no daily limit published", state: "ok", note: "Free for jobs that run at most once a minute." },
  ] };
}
