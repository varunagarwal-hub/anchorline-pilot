import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { GradeForm } from "@/components/forms";
import { Card, Empty, Ext, Mark, Pl, Scroll, Stat, Stats } from "@/components/ui";
import { db, orders, rulesVersions, signals, trades } from "@/lib/db";
import { fmtTime } from "@/lib/time";
import { usd, words } from "@/lib/util";
import { sourceName } from "@/lib/view";
export const revalidate = 60;
export const generateStaticParams = () => [];
export default async function P({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [t] = await db().select().from(trades).where(eq(trades.id, id));
  if (!t) notFound();
  const [[s], os, [rv]] = await Promise.all([db().select().from(signals).where(eq(signals.id, t.signalId)), db().select().from(orders).where(eq(orders.tradeId, id)).orderBy(asc(orders.submittedAt)), db().select().from(rulesVersions).where(eq(rulesVersions.id, t.rulesVersionId))]);
  const j = t.judgeVerdict, CONTEXT = ["threshold", "move_since_news_pct"], all = Object.entries(s?.scoreBreakdown ?? {}), score = all.filter(([k]) => !CONTEXT.includes(k)), bar = s?.scoreBreakdown?.threshold, move = s?.scoreBreakdown?.move_since_news_pct;
  return <><Card><p className="text-sm"><Link href="/karthik/trades">All trades</Link></p><h2 className="text-xl font-semibold">{t.symbol} <span className="font-normal text-mute">{t.companyName}</span></h2><p className="mt-3 max-w-3xl whitespace-pre-line [overflow-wrap:anywhere]">{t.rationaleText}</p>
    <div className="mt-5"><Stats><Stat label="Status" value={words(t.status)} /><Stat label="Bought at" value={t.entryPrice ? usd(t.entryPrice) : "not filled"} sub={t.entryTime && fmtTime(t.entryTime)} /><Stat label="Sold at" value={t.exitPrice ? usd(t.exitPrice) : "still held"} sub={t.exitTime ? `${fmtTime(t.exitTime)}, ${words(t.exitReason!)}` : `latest ${fmtTime(t.plannedExitBy)}`} /><Stat label="Result" value={<Pl v={t.pnlUsd} p={t.pnlPct} />} /><Stat label="Against SPY" value={<Pl p={t.excessReturnPct} />} sub={t.outcome ? `counts as a ${t.outcome} for learning` : undefined} /></Stats></div></Card>
    <Card title="Evidence"><blockquote className="text-lg">“{t.evidenceQuote}”</blockquote><p className="mt-2"><Ext href={t.newsUrl}>Open the news story</Ext> <span className="text-mute">from {sourceName(t.source)}, published {s && fmtTime(s.publishedAt)}</span></p>{s?.whyItMovesPrice && <p className="mt-2">{s.whyItMovesPrice}</p>}</Card>
    <div className="grid gap-x-5 md:grid-cols-2"><Card title={`Score ${s?.score?.toFixed(2) ?? ""}`} note="The factors are multiplied together. Code does this, not the model."><table><tbody>{score.map(([k, v]) => <tr key={k}><td>{words(k)}</td><td className="n">{typeof v === "number" ? v.toFixed(3) : String(v)}</td></tr>)}</tbody></table><p className="mt-3 text-sm text-mute">{typeof bar === "number" && `Needed at least ${bar.toFixed(2)} at that moment. `}{typeof move === "number" && `Price had moved ${move.toFixed(1)}% since the news.`}</p></Card>
      <Card title="Risk checks passed" note={`Rules version ${t.rulesVersionId}: ${rv?.diffSummary ?? ""}`}><ul className="space-y-1">{((t.rationaleJson.checks ?? []) as string[]).map((c) => <li key={c}><Mark ok>{c}</Mark></li>)}</ul></Card></div>
    <Card title="Independent judge" note="A model from a different family checks the written reason. It can't change the trade.">{j ? <><p><Mark ok={j.pass}>{j.pass ? "Pass" : "Fail"}</Mark> <span className="text-mute">{j.model}</span></p><ul className="mt-2"><li><Mark ok={j.specific_event}>Names a specific event</Mark></li><li><Mark ok={j.quote_supports_direction}>The quote supports the price rising</Mark></li><li><Mark ok={j.reason_matches_event}>The reason matches the event type</Mark></li></ul><p className="mt-2">{j.reasoning}</p></> : <Empty>Waiting for the judge.</Empty>}<p className="mt-4 text-sm text-mute">Human check: {t.humanAgrees == null ? "not graded" : t.humanAgrees ? "agrees with the judge" : "disagrees with the judge"}</p><GradeForm id={t.id} /></Card>
    <Card title="Broker orders"><Scroll><table><thead><tr><th>Alpaca order ID</th><th>Side</th><th>Type</th><th className="n">Shares</th><th>Status</th><th className="n">Fill price</th><th>Filled</th></tr></thead><tbody>{os.map((o) => <tr key={o.id}><td className="font-mono text-xs">{o.id}<div className="text-mute">{o.clientOrderId}</div></td><td>{o.side}</td><td>{o.type}</td><td className="n">{o.filledQty}/{o.qty}</td><td>{o.status}</td><td className="n">{o.filledAvgPrice?.toFixed(2)}</td><td>{o.filledAt && fmtTime(o.filledAt)}</td></tr>)}</tbody></table></Scroll></Card></>;
}
