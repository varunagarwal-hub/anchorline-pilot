import { and, gte, ne, sql } from "drizzle-orm";
import { db, jobRuns, llmCalls } from "./db";
import { awakeHours, runsOnDay } from "./schedule";
import { etDate } from "./time";
import { closeOf, runWindow } from "./window";
import { getCalendar } from "./ui-queries";
const DAY = 864e5;
/** Free-plan limits as published or returned by each service, checked 15 Dec 2026. */
export const LIMITS = { vercelRuns: 1_000_000, vercelCpuMin: 240, neonHours: 100, neonGb: 1, /** tokens in 24 hours, from Groq's own limit message on 25 Dec 2026 */ groqTokens: 200_000 };
/**
 * Vercel does not offer its processor meter to programs on the free plan, so this is a reading of its Usage page plus our own measurements from 16 Dec 2026.
 * The limit covers every project in the account, over the last 30 days. To refresh it: vercel.com > Usage > "Fluid Active CPU", then change the first three values.
 */
export const CPU = { readAt: "2026-12-16T09:50:00Z", accountMin: 49.9, oursMin: 7.4, /** average over 13 runs */ secondsPerJob: 0.221, /** assumption: about 560 page views a day at 0.32 s */ pagesMinPerDay: 3 };
/** 2 hours a day at 1,500 rupees an hour, and 85 rupees to the dollar. An assumption: change it here. */
export const ANALYST = { hoursPerDay: 2, inrPerHour: 1500, inrPerUsd: 85 };
export const analystText = () => { const inr = ANALYST.hoursPerDay * ANALYST.inrPerHour, n = (x: number) => x.toLocaleString("en-IN"); return `Analyst: ${ANALYST.hoursPerDay} hrs/day × ₹${n(ANALYST.inrPerHour)}/hr ≈ ₹${n(inr)} (~$${Math.round(inr / ANALYST.inrPerUsd)}) per trading day`; };
/** Adds up something that differs by day, counting part days in proportion. */
export function overDays(from: Date, to: Date, perDay: (etDay: string) => number): number {
  let sum = 0;
  for (let t = +from; t < +to; t += DAY) sum += perDay(etDate(new Date(t))) * Math.min(1, (+to - t) / DAY);
  return sum;
}
/** Database units a day: awake hours at 0.25 units, plus an allowance for page visits between the jobs. */
export const neonPerDay = (etDay: string) => awakeHours(etDay) * 0.25 + 0.5;
export type Usage = { service: string; what: string; used: string; projected: string; limit: string; state: "ok" | "watch" | "over" | "unknown"; note: string };
const n0 = (n: number) => Math.round(n).toLocaleString("en-US");
/** Counted from our own records, then carried forward at the same pace until the run ends. Limits reset on the 1st of each month. */
export async function freeTier(now = new Date()): Promise<{ until: string; rows: Usage[] }> {
  const w = await runWindow(), end = closeOf(await getCalendar(), w.runEnd), monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)), stop = new Date(Math.min(+monthEnd, +end));
  const [[size], [runs], calls] = await Promise.all([db().select({ b: sql<number>`pg_database_size(current_database())::float8`, ours: sql<number>`(select coalesce(sum(pg_total_relation_size(c.oid)),0)::float8 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r')` }).from(sql`(select 1) x`), db().select({ n: sql<number>`count(*)::int`, first: sql<string>`min(started_at)`, all: sql<number>`(select extract(epoch from now() - min(started_at))::float8 from job_runs)` }).from(jobRuns).where(gte(jobRuns.startedAt, monthStart)),
    db().select({ p: llmCalls.provider, day: sql<string>`to_char(created_at at time zone 'UTC','YYYY-MM-DD')`, n: sql<number>`sum(attempts)::int`, tok: sql<number>`sum(input_tokens + output_tokens)::int`, rl: sql<number>`sum(rate_limited)::int` }).from(llmCalls).where(and(gte(llmCalls.createdAt, monthStart), ne(llmCalls.cacheHit, true))).groupBy(sql`1, 2`)]);
  const live = Math.max(0.25, (runs.all ?? 0) / 86400), gb = size.b / 1e9, gbDay = size.ours / 1e9 / live, totalLeft = Math.max(0, (+end - +now) / DAY), first = runs.first ? new Date(runs.first) : now;
  // Until the quieter schedule of 16 Dec the database was awake all the time. Neon's own meter then read 6.8 units after 27 hours, as this estimate does.
  const quietFrom = new Date(Math.min(+now, Math.max(+first, +new Date("2026-12-16T13:30:00Z")))), used = ((+quietFrom - +first) / 36e5) * 0.25 + overDays(quietFrom, now, neonPerDay), hoursEnd = used + overDays(now, stop, neonPerDay), state = (x: number): Usage["state"] => (x > 1 ? "over" : x >= 0.75 ? "watch" : "ok");
  const jobsLeft = overDays(now, stop, runsOnDay), reading = new Date(CPU.readAt), cpuPerDay = (d: string) => (runsOnDay(d) * CPU.secondsPerJob) / 60 + CPU.pagesMinPerDay, cpuNow = CPU.accountMin + overDays(reading, now, cpuPerDay), cpuEnd = CPU.accountMin + overDays(reading, end, cpuPerDay), h = (min: number) => `${(min / 60).toFixed(1)} h`;
  const of = (p: string) => calls.filter((c) => c.p === p), peak = (p: string) => Math.max(0, ...of(p).map((c) => c.n)), limited = of("gemini").reduce((s, c) => s + c.rl, 0), groqPeak = Math.max(0, ...of("groq").map((c) => c.tok));
  return { until: w.runEnd, rows: [
    { service: "Vercel", what: "processor time (Active CPU), last 30 days", used: `about ${h(cpuNow)}`, projected: `about ${h(cpuEnd)}`, limit: "4 h", state: state(cpuEnd / LIMITS.vercelCpuMin), note: `Read from Vercel's Usage page on 16 Dec (${CPU.accountMin} min for the whole account, ${CPU.oursMin} min of it this project), then carried forward at ${CPU.secondsPerJob.toFixed(2)} s a job and ${CPU.pagesMinPerDay} min of page visits a day. Other projects in the account share this limit.` },
    { service: "Vercel", what: "job runs this month", used: n0(runs.n), projected: n0(runs.n + jobsLeft), limit: n0(LIMITS.vercelRuns), state: state((runs.n + jobsLeft) / LIMITS.vercelRuns), note: "Page visits come on top." },
    { service: "Neon", what: "database compute hours this month", used: `about ${used.toFixed(0)}`, projected: `about ${hoursEnd.toFixed(0)}`, limit: String(LIMITS.neonHours), state: state(hoursEnd / LIMITS.neonHours), note: `An estimate from the job schedule. Outside US hours jobs share the same few minutes, so the database sleeps in between. Resets on the 1st; January needs about ${overDays(monthEnd, end, neonPerDay).toFixed(0)} more.` },
    { service: "Neon", what: "storage", used: `${(gb * 1000).toFixed(0)} MB`, projected: `about ${((gb + gbDay * totalLeft) * 1000).toFixed(0)} MB`, limit: "1,000 MB", state: state((gb + gbDay * totalLeft) / LIMITS.neonGb), note: "Until the run ends." },
    { service: "Gemini", what: "busiest day, calls", used: n0(peak("gemini")), projected: "about the same", limit: "not published per account", state: limited ? "watch" : "unknown", note: limited ? `${limited} calls were slowed by its limit. Groq takes over when that happens.` : "No call has been refused so far. If that changes, Groq takes over, and then news waits in a queue." },
    { service: "Groq", what: "busiest day, tokens", used: n0(groqPeak), projected: "about the same", limit: n0(LIMITS.groqTokens), state: state(groqPeak / LIMITS.groqTokens), note: "Used to review weak trades and to grade every trade. It also reads the news when Gemini cannot. If it runs out, weak trades are held, not bought." },
    { service: "cron-job.org", what: "job triggers a day", used: `${n0(runsOnDay("2026-12-16"))} on trading days`, projected: `${n0(runsOnDay("2026-12-19"))} on other days`, limit: "no daily limit published", state: "ok", note: "Free for jobs that run at most once a minute." },
  ] };
}
