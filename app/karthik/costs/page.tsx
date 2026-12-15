import { Coins } from "lucide-react";
import { sql } from "drizzle-orm";
import { Badge, Card, DataTable, EmptyState, Kpi, ProgressRing } from "@/components/ui";
import { db, llmCalls } from "@/lib/db";
import { env } from "@/lib/env";
import { dayName, num, pct } from "@/lib/format";
import { spendToday } from "@/lib/llm";
import { PRICES } from "@/lib/pricing";
import { getTrades } from "@/lib/ui-queries";
import { freeTier } from "@/lib/usage";
import { words } from "@/lib/util";
export const revalidate = 60;
export const metadata = { title: "Costs" };
const $ = (n: number) => `$${n.toFixed(4)}`;
const KIND: [string, string, string[]][] = [["Reading news", "var(--c1)", ["classify_news"]], ["Email", "var(--c2)", ["parse_email", "reply"]], ["Judge", "var(--c3)", ["judge"]], ["Reports", "var(--c4)", ["write_report"]]];

export default async function P() {
  const day = sql<string>`to_char(${llmCalls.createdAt} at time zone 'Asia/Kolkata','YYYY-MM-DD')`, agg = { calls: sql<number>`count(*)::int`, hits: sql<number>`count(*) filter (where cache_hit)::int`, tokens: sql<number>`sum(input_tokens+output_tokens)::int`, cost: sql<number>`sum(cost_usd_notional)::float8` };
  const [parts, today, ts, free] = await Promise.all([db().select({ day, purpose: llmCalls.purpose, provider: llmCalls.provider, ...agg }).from(llmCalls).groupBy(day, llmCalls.purpose, llmCalls.provider).orderBy(sql`1 desc, 7 desc`), spendToday(), getTrades(), freeTier()]);
  const sum = (f: (p: (typeof parts)[number]) => number, only = parts) => only.reduce((s, p) => s + f(p), 0), total = sum((p) => p.cost), calls = sum((p) => p.calls), hits = sum((p) => p.hits), cap = env().DAILY_LLM_BUDGET_USD, used = (today / cap) * 100;
  const days = [...new Set(parts.map((p) => p.day))].sort().map((d) => { const own = parts.filter((p) => p.day === d); return { d, cost: sum((p) => p.cost, own), kinds: KIND.map(([n, c, ps]) => ({ n, c, v: sum((p) => p.cost, own.filter((p) => ps.includes(p.purpose))) })) }; }), top = Math.max(...days.map((d) => d.cost), 1e-9);
  return <><h1 className="text-2xl font-semibold tracking-tight">Costs</h1><p className="mb-5 mt-1 max-w-3xl text-sm text-mute">Nothing has been billed: every service is on a free plan. Model costs are notional, meaning what the same calls would cost on paid plans. Days run midnight to midnight, India time.</p>
    <div className="stagger grid grid-cols-2 gap-3 xl:grid-cols-4">
      <section className="card col-span-2 p-5 sm:p-6 xl:col-span-1"><div className="glow" aria-hidden /><div className="relative"><h2 className="eyebrow">Cost today</h2><div className="hero-num mt-2 text-[40px]">{$(today)}</div><p className="mt-2 text-[13px] text-mute">against about 2 hours of an analyst&apos;s time a day</p></div></section>
      <section className="card col-span-2 p-5 sm:p-6 xl:col-span-1"><h2 className="eyebrow">Cost this pilot</h2><div className="hero-num mt-2 text-[40px]">{$(total)}</div><p className="mt-2 text-[13px] text-mute">{num(calls)} model calls, {num(sum((p) => p.tokens))} tokens</p></section>
      <Kpi label="Actually billed" value="$0.00" sub="Models, Vercel, Neon and cron-job.org are all on free plans" /><Kpi label="Cost per trade" value={ts.length ? $(total / ts.length) : "n/a"} sub={ts.length ? `across ${ts.length} trades` : "no trades yet"} />
    </div>
    <div className="stagger mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card title="Cost by purpose, each day">{days.length ? <><ul className="mb-6 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-soft">{KIND.map(([n, c]) => <li key={n} className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: c }} />{n}</li>)}</ul>
        <div className="flex h-56 items-end gap-3 border-b border-line-strong sm:gap-6" role="img" aria-label={`Cost per day: ${days.map((d) => `${dayName(d.d)} ${$(d.cost)}`).join(", ")}`}>{days.map((d) => <div key={d.d} className="flex h-full min-w-0 max-w-24 flex-1 flex-col justify-end"><span className="num mb-1.5 text-center text-xs">{$(d.cost)}</span><div className="bar-y flex flex-col-reverse gap-[2px] overflow-hidden rounded-t" style={{ height: `${Math.max(1, (d.cost / top) * 82)}%` }}>{d.kinds.filter((k) => k.v > 0).map((k) => <div key={k.n} title={`${k.n}: ${$(k.v)}`} style={{ height: `${(k.v / d.cost) * 100}%`, background: k.c }} />)}</div></div>)}</div>
        <div className="mt-2 flex gap-3 sm:gap-6" aria-hidden>{days.map((d) => <span key={d.d} className="min-w-0 max-w-24 flex-1 text-center text-xs text-mute">{dayName(d.d)}</span>)}</div></> : <EmptyState icon={<Coins />} title="No model calls yet" />}</Card>
      <div className="grid content-start gap-4 sm:grid-cols-2 lg:grid-cols-1">
        <Card title="Daily budget"><div className="flex items-baseline justify-between"><span className="num text-lg font-semibold">{$(today)}</span><span className="num text-[13px] text-mute">of ${cap.toFixed(2)}</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-hover" role="meter" aria-label="Daily model budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(100, used))}><div className="bar-x h-full rounded-full" style={{ width: `${Math.min(100, Math.max(1, used))}%`, background: used >= 100 ? "var(--bad)" : used >= 75 ? "var(--warn)" : "var(--good)" }} /></div><p className="mt-3 text-[13px] text-mute">{pct(used, 0)} used. At 100%, reading new news pauses until midnight IST. Selling and risk checks never depend on it.</p></Card>
        <Card title="Answers reused"><div className="flex items-center gap-5"><ProgressRing value={hits} max={calls} size={84} color="var(--c4)" label={`${hits} of ${calls} answers came from the cache`}><span className="num font-semibold">{calls ? pct((hits / calls) * 100, 0) : "n/a"}</span></ProgressRing><p className="text-[13px] text-mute">{num(hits)} of {num(calls)} answers came from the cache and cost nothing.</p></div></Card>
      </div>
    </div>
    <Card className="mt-4" title="Free-plan check" note={`What has been used, and what it comes to if the pilot keeps this pace until ${dayName(free.until)}. Monthly limits reset on the 1st.`}><DataTable caption="Free-plan usage and limits" cols={[{ key: "s", label: "Service" }, { key: "u", label: "Used", right: true }, { key: "p", label: "Expected", right: true }, { key: "l", label: "Limit", right: true }, { key: "r", label: "Reading" }]} rows={free.rows.map((r) => ({ id: r.service + r.what, cells: { s: <div><div className="font-medium">{r.service}</div><div className="text-xs text-mute">{r.what}</div></div>, u: <span className="num">{r.used}</span>, p: <span className="num">{r.projected}</span>, l: <span className="num">{r.limit}</span>, r: <div className="max-w-md"><Badge tone={r.state === "ok" ? "good" : r.state === "unknown" ? "mute" : r.state === "over" ? "bad" : "warn"}>{{ ok: "fits", watch: "close to the limit", over: "over the limit", unknown: "limit not known" }[r.state]}</Badge><p className="mt-1 text-[13px] text-mute">{r.note}</p></div> } }))} /></Card>
    {parts.length > 0 && <Card className="mt-4" title="By purpose and provider"><DataTable caption="Cost by purpose and provider" cols={[{ key: "d", label: "Day" }, { key: "p", label: "Purpose" }, { key: "v", label: "Provider" }, { key: "c", label: "Calls", right: true }, { key: "t", label: "Tokens", right: true }, { key: "m", label: "Cost", right: true }]} rows={parts.slice(0, 60).map((d) => ({ id: d.day + d.purpose + d.provider, cells: { d: dayName(d.day), p: <span className="inline-block first-letter:uppercase">{words(d.purpose)}</span>, v: d.provider, c: <span className="num">{num(d.calls)}</span>, t: <span className="num">{num(d.tokens)}</span>, m: <span className="num">{$(d.cost)}</span> } }))} /></Card>}
    <p className="mt-4 text-[13px] text-mute">Assumed prices per million tokens: Gemini ${PRICES.gemini.input} in, ${PRICES.gemini.output} out; Groq ${PRICES.groq.input} in, ${PRICES.groq.output} out.</p></>;
}
