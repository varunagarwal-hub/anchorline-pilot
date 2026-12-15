import { asc, desc, like } from "drizzle-orm";
import { Lines, type Series } from "@/components/charts";
import { Card, Empty, Ext, Scroll } from "@/components/ui";
import { db, newsItems, signals, sourceStats, sourceStatsHistory } from "@/lib/db";
import { fmtTime } from "@/lib/time";
import { words } from "@/lib/util";
import { sourceName } from "@/lib/view";
export const revalidate = 60;
export const metadata = { title: "News & sources" };
const COL = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];
export default async function P() {
  const [news, sig, stats, hist] = await Promise.all([db().select().from(newsItems).orderBy(desc(newsItems.publishedAt)).limit(60), db().select().from(signals).orderBy(desc(signals.createdAt)).limit(50), db().select().from(sourceStats).orderBy(desc(sourceStats.weight), desc(sourceStats.nTrades)), db().select().from(sourceStatsHistory).where(like(sourceStatsHistory.key, "source:%")).orderBy(asc(sourceStatsHistory.at))]);
  const keys = ["source:alpaca_benzinga", "source:sec_8k", "source:prnewswire", "source:businesswire"], cur: Record<string, number> = {};
  const points = new Map<number, Record<string, number>>(), add = (t: number) => points.set(t, { t, ...cur });
  for (const h of hist) { cur[h.key] = h.weight; add(+h.at); }
  if (hist.length) add(Math.max(+hist.at(-1)!.at + 1, Math.floor(+new Date() / 6e4) * 6e4));
  const data = [...points.values()];
  const series: Series[] = keys.map((key, i) => ({ key, name: sourceName(key.slice(7)), color: COL[i] })), learned = stats.some((s) => s.nTrades);
  return <><Card title="How far each source is trusted" note="Weight runs from 0.25 to 1.00 and multiplies the score. A win is a trade that beat SPY over the same hours. Losses pull the weight down."><Scroll><table><thead><tr><th>Source or event</th><th className="n">Weight</th><th className="n">Wins</th><th className="n">Losses</th></tr></thead><tbody>{stats.filter((s) => !s.key.startsWith("source_event")).map((s) => <tr key={s.key}><td>{s.key.startsWith("source:") ? sourceName(s.key.slice(7)) : `Event: ${words(s.key.slice(6))}`}</td><td className="n">{s.weight.toFixed(2)}</td><td className="n">{s.wins}</td><td className="n">{s.losses}</td></tr>)}</tbody></table></Scroll></Card>
    <Card title="Trust over time" note={learned ? "Each step is one closed trade. Lines with equal trust overlap; the table above has the exact numbers." : "Starting values. The lines move when the first trade closes."}><Lines label="Source weight over time" data={data} series={series} domain={[0, 1]} step /></Card>
    <Card title="News events assessed" note="Every rejection keeps its reason.">{sig.length ? <Scroll><table><thead><tr><th>Stock</th><th>Event</th><th className="n">Score</th><th>Decision</th><th>News</th></tr></thead><tbody>{sig.map((s) => <tr key={s.id}><td>{s.symbol}</td><td>{words(s.eventType)}<div className="text-mute">{s.direction}</div></td><td className="n">{s.score?.toFixed(2) ?? "n/a"}</td><td>{s.decision}{s.rejectReason && <div className="text-mute">{s.rejectReason}</div>}</td><td className="min-w-60"><Ext href={s.evidenceUrl}>{s.evidenceQuote || "Open story"}</Ext></td></tr>)}</tbody></table></Scroll> : <Empty>No news assessed yet.</Empty>}</Card>
    <Card title="Latest news collected">{news.length ? <Scroll><table><thead><tr><th>Published</th><th>Source</th><th>Headline</th><th>Status</th></tr></thead><tbody>{news.map((n) => <tr key={n.id}><td className="whitespace-nowrap">{fmtTime(n.publishedAt)}</td><td>{sourceName(n.source)}</td><td className="min-w-64"><Ext href={n.url}>{n.headline}</Ext></td><td>{words(n.status)}{n.skipReason && <div className="text-mute">{n.skipReason}</div>}</td></tr>)}</tbody></table></Scroll> : <Empty>No news collected yet.</Empty>}</Card></>;
}
