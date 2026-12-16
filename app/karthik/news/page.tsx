import { asc, desc, inArray, like, sql } from "drizzle-orm";
import { Filter } from "lucide-react";
import { TimeChart, type Line } from "@/components/charts/time-chart";
import { NewsStream, type NewsCard } from "@/components/karthik/news-stream";
import { Badge, Card, DataTable, EmptyState, Ext, RadialGauge, Sparkline } from "@/components/ui";
import { db, newsItems, signals, sourceStats, sourceStatsHistory } from "@/lib/db";
import { SOURCES } from "@/lib/rules";
import { weightOf } from "@/lib/score";
import { SOURCE_PRIORS } from "@/lib/seed-data";
import { words } from "@/lib/util";
import { sourceName } from "@/lib/view";
export const revalidate = 300;
export const metadata = { title: "News & sources" };
const SERIES: [string, string][] = [["source:alpaca_benzinga", "var(--c1)"], ["source:sec_8k", "var(--c2)"], ["source:prnewswire", "var(--c3)"], ["source:businesswire", "var(--c4)"]];

export default async function P() {
  const [news, sig, stats, hist] = await Promise.all([db().select().from(newsItems).orderBy(desc(newsItems.publishedAt)).limit(90), db().select().from(signals).orderBy(desc(sql`coalesce(${signals.decidedAt}, ${signals.createdAt})`)).limit(50), db().select().from(sourceStats).orderBy(desc(sourceStats.weight), desc(sourceStats.nTrades)), db().select().from(sourceStatsHistory).where(like(sourceStatsHistory.key, "source:%")).orderBy(asc(sourceStatsHistory.at))]);
  const ids = [...new Set(news.map((n) => n.clusterId).filter((x): x is number => x != null))], sigOf = new Map((ids.length ? await db().select({ c: signals.clusterId, d: signals.decision, r: signals.rejectReason }).from(signals).where(inArray(signals.clusterId, ids)) : []).map((s) => [s.c, s]));
  const cards = news.map((n): NewsCard => {
    const s = n.clusterId == null ? undefined : sigOf.get(n.clusterId), base = { id: n.id, headline: n.headline, url: n.url, source: sourceName(n.source), symbols: n.symbols, at: +n.publishedAt };
    if (s) return { ...base, state: s.d === "traded" ? "Traded" : s.d === "rejected" ? "Rejected" : "Scored", reason: s.d === "pending" ? "Waiting for a decision" : s.r };
    if (n.status === "failed") return { ...base, state: "Failed", reason: n.skipReason };
    if (n.status === "pending" || n.status === "queued_retry") return { ...base, state: "Queued", reason: null };
    return { ...base, state: "Skipped", reason: n.skipReason };
  });
  // Each saved weight is one step. The line is extended to now so a source with one value still shows.
  const now = Math.floor(Date.now() / 6e4) * 6e4, track = (key: string) => hist.filter((h) => h.key === key).map((h) => ({ t: +h.at, v: h.weight as number | null })), times = [...new Set([...hist.map((h) => +h.at), now])].sort((a, b) => a - b);
  const lines: Line[] = SERIES.map(([key, color]) => { const own = track(key); return { key, name: sourceName(key.slice(7)), color, step: true, points: times.map((t) => ({ t, v: own.findLast((p) => p.t <= t)?.v ?? null })) }; });
  const learned = stats.some((s) => s.nTrades), known = stats.filter((s) => s.key.startsWith("source:"));
  // Every source we read is listed, also one that has not led to a finished trade yet.
  const src = [...known, ...SOURCES.filter((x) => !known.some((s) => s.key === `source:${x}`)).map((x) => ({ key: `source:${x}`, weight: weightOf(...(SOURCE_PRIORS[`source:${x}`] ?? [2, 2])), wins: 0, losses: 0 }))].sort((a, b) => b.weight - a.weight || b.wins + b.losses - a.wins - a.losses),  ev = stats.filter((s) => s.key.startsWith("event:")), color = (k: string) => SERIES.find(([x]) => x === k)?.[1] ?? "var(--mute)";
  return <><h1 className="text-2xl font-semibold tracking-tight">News &amp; Sources</h1><p className="mb-5 mt-1 max-w-3xl text-sm text-mute">Trust runs from 0.25 to 1.00 and multiplies the score. A win is a trade that beat the S&amp;P 500 over the same hours. Losses pull trust down. Credit goes to the feed where the system found the story (&ldquo;found via&rdquo;), not to the website the link opens.</p>
    <ul className="stagger grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-7">{src.map((s) => { const h = track(s.key).map((p) => p.v!); return <li key={s.key} className="card flex flex-col items-center p-4 text-center"><p className="w-full text-sm font-medium">{sourceName(s.key.slice(7))}</p><div className="mt-3"><RadialGauge value={s.weight} min={0.25} label={`Trust ${s.weight.toFixed(2)}, from 0.25 to 1`} color={color(s.key)} /></div><p className="num mt-3 text-[13px] text-soft">{s.wins} won · {s.losses} lost</p><div className="mt-2 h-6">{h.length > 1 ? <Sparkline values={h} domain={[0, 1]} color={color(s.key)} label="Trust over time" /> : <span className="text-xs text-mute">no change yet</span>}</div></li>; })}</ul>
    <Card className="mt-4" title="How trust changes" note={learned ? "Each step is one closed trade. Lines with the same trust overlap; the dials above have the exact numbers." : "These are starting values. The lines move when the first trade closes."}><TimeChart height={280} format="weight" min={0} max={1} label="Trust in each source over time" lines={lines} /></Card>
    {ev.length > 0 && <Card className="mt-4" title="Trust by event type"><ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">{ev.map((s) => <li key={s.key} className="text-sm"><div className="flex justify-between gap-3"><span className="inline-block first-letter:uppercase">{words(s.key.slice(6))}</span><span className="num">{s.weight.toFixed(2)} <span className="text-mute">{s.wins}/{s.losses}</span></span></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-hover" aria-hidden><div className="bar-x h-full rounded-full bg-[var(--c1)]" style={{ width: `${s.weight * 100}%` }} /></div></li>)}</ul></Card>}
    <Card id="decisions" className="mt-4 scroll-mt-24" title="News events assessed" note="Newest decision first. Every rejection keeps its reason.">{sig.length ? <DataTable caption="News events assessed" cols={[{ key: "s", label: "Stock" }, { key: "e", label: "Event" }, { key: "c", label: "Score", right: true }, { key: "d", label: "Decision" }, { key: "n", label: "Evidence" }]} rows={sig.map((s) => ({ id: s.id, cells: { s: <span className="num font-semibold">{s.symbol}</span>, e: <div><span className="inline-block first-letter:uppercase">{words(s.eventType)}</span><div className="text-xs text-mute">{s.direction}</div></div>, c: <span className="num">{s.score?.toFixed(2) ?? "n/a"}</span>, d: <div><Badge tone={s.decision === "traded" ? "good" : s.decision === "pending" ? "info" : "mute"}>{s.decision}</Badge>{s.rejectReason && <div className="mt-1 max-w-md text-[13px] text-mute">{s.rejectReason}</div>}</div>, n: <div className="max-w-xl text-[13px]"><Ext href={s.evidenceUrl}>{s.evidenceQuote || "Open story"}</Ext></div> } }))} /> : <EmptyState icon={<Filter />} title="No news assessed yet" />}</Card>
    <Card className="mt-4" title="News stream" note={`The latest ${cards.length} items collected.`}><NewsStream items={cards} /></Card></>;
}
