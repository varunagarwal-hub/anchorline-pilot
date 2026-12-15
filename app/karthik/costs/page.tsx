import { sql } from "drizzle-orm";
import { Card, Empty, Scroll, Stat, Stats } from "@/components/ui";
import { db, llmCalls } from "@/lib/db";
import { env } from "@/lib/env";
import { spendToday } from "@/lib/llm";
import { PRICES } from "@/lib/pricing";
import { allTrades } from "@/lib/view";
import { words } from "@/lib/util";
export const revalidate = 60;
export const metadata = { title: "Costs" };
const $ = (n: number) => `$${n.toFixed(4)}`;
export default async function P() {
  const day = sql<string>`to_char(${llmCalls.createdAt} at time zone 'Asia/Kolkata','YYYY-MM-DD')`, agg = { calls: sql<number>`count(*)::int`, hits: sql<number>`count(*) filter (where cache_hit)::int`, tokens: sql<number>`sum(input_tokens+output_tokens)::int`, cost: sql<number>`sum(cost_usd_notional)::float8` };
  const [days, parts, today, ts] = await Promise.all([db().select({ day, ...agg }).from(llmCalls).groupBy(day).orderBy(sql`1 desc`), db().select({ day, purpose: llmCalls.purpose, provider: llmCalls.provider, ...agg }).from(llmCalls).groupBy(day, llmCalls.purpose, llmCalls.provider).orderBy(sql`1 desc, 7 desc`).limit(60), spendToday(), allTrades()]);
  const total = days.reduce((s, d) => s + d.cost, 0), calls = days.reduce((s, d) => s + d.calls, 0), hits = days.reduce((s, d) => s + d.hits, 0), cap = env().DAILY_LLM_BUDGET_USD, used = Math.min(100, (today / cap) * 100);
  return <><Card note="Days run midnight to midnight, India time."><Stats><Stat label="Model cost today" value={$(today)} sub="notional" /><Stat label="Actually billed" value="$0.00" sub="free tiers" /><Stat label="Infrastructure" value="$0.00" sub="Vercel, Neon, cron-job.org free plans" /><Stat label="Cost per trade" value={ts.length ? $(total / ts.length) : "n/a"} /><Stat label="Answers reused from cache" value={calls ? `${((hits / calls) * 100).toFixed(0)}%` : "n/a"} /></Stats>
    <div className="mt-5"><div className="flex justify-between text-sm"><span>Daily model budget</span><span className="tabular-nums">{$(today)} of ${cap.toFixed(2)}</span></div><div className="mt-1 h-2 rounded-full bg-line" role="meter" aria-label="Daily model budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used)}><div className="h-2 rounded-full" style={{ width: `${used}%`, background: used >= 100 ? "var(--bad)" : "var(--s1)" }} /></div><p className="mt-2 text-sm text-mute">At 100%, reading new news pauses until midnight IST. Selling and risk checks never depend on it.</p></div></Card>
    <Card title="Cost per day">{days.length ? <Scroll><table><thead><tr><th>Day</th><th className="n">Model calls</th><th className="n">Tokens</th><th className="n">Model cost (notional)</th><th className="n">Infrastructure</th></tr></thead><tbody>{days.map((d) => <tr key={d.day}><td>{d.day}</td><td className="n">{d.calls}</td><td className="n">{d.tokens.toLocaleString("en-US")}</td><td className="n">{$(d.cost)}</td><td className="n">$0</td></tr>)}</tbody></table></Scroll> : <Empty>No model calls yet.</Empty>}</Card>
    {parts.length > 0 && <Card title="By purpose and provider"><Scroll><table><thead><tr><th>Day</th><th>Purpose</th><th>Provider</th><th className="n">Calls</th><th className="n">Tokens</th><th className="n">Cost</th></tr></thead><tbody>{parts.map((d) => <tr key={d.day + d.purpose + d.provider}><td>{d.day}</td><td>{words(d.purpose)}</td><td>{d.provider}</td><td className="n">{d.calls}</td><td className="n">{d.tokens.toLocaleString("en-US")}</td><td className="n">{$(d.cost)}</td></tr>)}</tbody></table></Scroll></Card>}
    <p className="mt-4 text-sm text-mute">Notional cost is what the same calls would cost on paid plans, using assumed prices per million tokens: Gemini ${PRICES.gemini.input} in, ${PRICES.gemini.output} out; Groq ${PRICES.groq.input} in, ${PRICES.groq.output} out.</p></>;
}
