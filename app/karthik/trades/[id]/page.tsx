import { ArrowLeft, Bot, CircleDollarSign, LineChart, Newspaper, Send, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { TimeChart } from "@/components/charts/time-chart";
import { GradeForm } from "@/components/forms";
import { ScoreWaterfall } from "@/components/karthik/waterfall";
import { Badge, Card, CopyButton, DataTable, Delta, EmptyState, Ext, Mark, Stat, Timeline, type Step } from "@/components/ui";
import { db, orders, rulesVersions, signals, trades } from "@/lib/db";
import { usd, when } from "@/lib/format";
import { kindOf } from "@/lib/order-ids";
import { bars } from "@/lib/ui-queries";
import { words } from "@/lib/util";
import { sourceName } from "@/lib/view";
export const revalidate = 60;
export const generateStaticParams = () => [];
const REVIEW_BELOW = 0.5;
const ORDER = ["confidence", "event_prior", "source_weight", "event_weight", "freshness", "corroboration", "chase_penalty", "language_penalty"];

export default async function P({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [t] = await db().select().from(trades).where(eq(trades.id, id));
  if (!t) notFound();
  const from = new Date(+(t.entryTime ?? t.createdAt) - 3600e3), to = new Date(Math.min(Date.now(), t.exitTime ? +t.exitTime + 3600e3 : Date.now()));
  const [[s], os, [rv], hist] = await Promise.all([db().select().from(signals).where(eq(signals.id, t.signalId)), db().select().from(orders).where(eq(orders.tradeId, id)).orderBy(asc(orders.submittedAt)), db().select().from(rulesVersions).where(eq(rulesVersions.id, t.rulesVersionId)), bars([t.symbol], from, to, "5Min")]);
  const j = t.judgeVerdict, sb = s?.scoreBreakdown ?? {}, factors = Object.entries(sb).filter((x): x is [string, number] => !["threshold", "move_since_news_pct"].includes(x[0]) && typeof x[1] === "number").sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
  const bar = typeof sb.threshold === "number" ? sb.threshold : null, move = sb.move_since_news_pct, pts = hist[t.symbol] ?? [];
  const steps: Step[] = [];
  if (s) steps.push({ id: "n", title: "News published", at: when(s.publishedAt), icon: <Newspaper />, tone: "info", body: <Ext href={t.newsUrl}>{sourceName(t.source)}</Ext> }, { id: "s", title: "Read by the AI", at: when(s.createdAt), icon: <Bot />, tone: "info", body: `${words(s.eventType)}, score ${s.score?.toFixed(2) ?? "n/a"}` });
  if (s?.decidedAt) steps.push({ id: "r", title: "Passed the risk checks", at: when(s.decidedAt), icon: <ShieldCheck />, tone: "good", body: `Rules version ${t.rulesVersionId}` });
  for (const o of os) if (o.filledAt || kindOf(o.clientOrderId) === "entry") steps.push({ id: o.id, title: `${o.side === "buy" ? "Buy" : "Sell"} order ${words(o.status)}`, at: o.filledAt ? when(o.filledAt) : o.submittedAt ? when(o.submittedAt) : undefined, icon: <Send />, tone: o.side === "buy" ? "info" : "warn", body: o.filledAvgPrice ? <span className="num">{o.filledQty} at {usd(o.filledAvgPrice)}</span> : undefined });
  if (t.exitTime) steps.push({ id: "x", title: `Sold: ${t.exitReason ? words(t.exitReason) : "closed"}`, at: when(t.exitTime), icon: <CircleDollarSign />, tone: (t.pnlUsd ?? 0) >= 0 ? "good" : "bad", body: <Delta usd={t.pnlUsd} pct={t.pnlPct} /> });
  else if (t.status !== "cancelled" && t.status !== "entry_failed") steps.push({ id: "p", title: "Planned sale", at: when(t.plannedExitAt), body: `At the latest ${when(t.plannedExitBy)}` });
  return <><Link href="/karthik/trades" className="inline-flex items-center gap-1.5 text-[13px] text-mute hover:text-ink"><ArrowLeft aria-hidden className="size-4" />All trades</Link>
    <div className="mb-5 mt-2 flex flex-wrap items-end justify-between gap-4"><h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight"><span className="num">{t.symbol}</span>{t.companyName && t.companyName !== t.symbol && <span className="font-normal text-mute">{t.companyName}</span>}<Badge tone={t.status === "closed" ? "mute" : "info"}>{words(t.status)}</Badge></h1>{t.pnlUsd != null && <Delta usd={t.pnlUsd} pct={t.pnlPct} className="text-2xl font-semibold" />}</div>
    <div className="stagger grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="grid min-w-0 content-start gap-4">
        <Card title="Price while held" note="Five-minute prices from Alpaca's IEX feed.">{pts.length > 1 ? <TimeChart height={340} format="usd" label={`${t.symbol} price while held, with buy and sell marks, stop and target`} lines={[{ key: "p", name: t.symbol, color: "var(--accent)", area: true, points: pts.map((p) => ({ t: p.t, v: p.c })) }]} marks={[...(t.entryTime ? [{ t: +t.entryTime, side: "buy" as const, text: "Buy" }] : []), ...(t.exitTime ? [{ t: +t.exitTime, side: "sell" as const, text: "Sell" }] : [])]} levels={[{ v: t.takeProfitPrice, label: "Target", color: "var(--good)" }, ...(t.entryPrice ? [{ v: t.entryPrice, label: "Bought", color: "var(--info-ink)" }] : []), { v: t.stopPrice, label: "Stop", color: "var(--bad-ink)" }]} /> : <EmptyState icon={<LineChart />} title="No price history to draw">The bought, stop and target prices are below.</EmptyState>}
          <div className="mt-5 grid grid-cols-2 gap-5 sm:grid-cols-4"><Stat label="Bought at" value={t.entryPrice ? usd(t.entryPrice) : "not filled"} sub={`${t.qty} shares`} /><Stat label="Sold at" value={t.exitPrice ? usd(t.exitPrice) : <span className="font-sans font-medium text-mute">still held</span>} /><Stat label="Stop / target" value={<span className="text-base">{usd(t.stopPrice)} / {usd(t.takeProfitPrice)}</span>} /><Stat label="Against the S&P 500" value={<Delta pct={t.excessReturnPct} />} sub={t.outcome ? `counts as a ${t.outcome} for learning` : undefined} /></div></Card>
        <Card title="What happened"><Timeline steps={steps} /></Card>
        <Card title="Risk checks passed" note={`Rules version ${t.rulesVersionId}${rv ? `: ${rv.diffSummary}` : ""}`}><ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">{((t.rationaleJson.checks ?? []) as string[]).map((c) => <li key={c}><Mark ok>{c}</Mark></li>)}</ul></Card>
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <Card title="Why we bought" glow="var(--c1)"><blockquote className="border-l-2 border-accent pl-4 text-lg leading-snug [overflow-wrap:anywhere]">“{t.evidenceQuote}”</blockquote><div className="mt-4 flex flex-wrap items-center gap-3"><Badge tone="info">{sourceName(t.source)}</Badge><Badge>{words(t.eventType)}</Badge><Ext href={t.newsUrl} className="btn ml-auto">Open news</Ext></div>{s?.whyItMovesPrice && <p className="mt-4 text-sm text-soft">{s.whyItMovesPrice}</p>}<details className="mt-4 text-sm"><summary className="cursor-pointer text-mute hover:text-ink">Full written reason</summary><p className="mt-2 whitespace-pre-line text-soft [overflow-wrap:anywhere]">{t.rationaleText}</p></details></Card>
        <Card title="How the score was built" note="The factors are multiplied together. Code does this, not the AI."><ScoreWaterfall factors={factors} score={s?.score ?? null} bar={bar} />{typeof move === "number" && <p className="mt-2 text-[13px] text-mute">The price had moved {move.toFixed(1)}% since the news.</p>}</Card>
        {t.rationaleJson.pre_trade_review && <Card title="Second reader before buying" note={`Needed because the score was under ${REVIEW_BELOW.toFixed(2)}. It read the headline and the story.`}><p className="flex items-center gap-3"><Badge tone="good">✓ Agreed</Badge><span className="num truncate text-xs text-mute">{t.rationaleJson.pre_trade_review.model}</span></p><p className="mt-3 text-sm text-soft">{t.rationaleJson.pre_trade_review.reasoning}</p></Card>}
        <Card title="Independent judge" note="A model from a different company checks the written reason. It can't change the trade.">{j ? <><p className="flex items-center gap-3"><Badge tone={j.pass ? "good" : "bad"}>{j.pass ? "✓ Pass" : "✕ Fail"}</Badge><span className="num truncate text-xs text-mute">{j.model}</span></p><ul className="mt-3 space-y-1.5 text-sm"><li><Mark ok={j.specific_event}>Names a specific event</Mark></li><li><Mark ok={j.quote_supports_direction}>The quote supports the price rising</Mark></li><li><Mark ok={j.reason_matches_event}>The reason matches the event type</Mark></li></ul><p className="mt-3 text-sm text-soft">{j.reasoning}</p></> : <p className="text-sm text-mute">Waiting for the judge.</p>}<div className="mt-5 border-t border-line pt-4"><p className="text-sm">Human check: <span className="text-mute">{t.humanAgrees == null ? "not graded yet" : t.humanAgrees ? "agrees with the judge" : "disagrees with the judge"}</span></p><GradeForm id={t.id} /></div></Card>
      </div>
    </div>
    <Card className="mt-4" title="Broker orders" note="Order numbers as Alpaca records them.">{os.length ? <DataTable caption="Broker orders" cols={[{ key: "i", label: "Alpaca order ID" }, { key: "s", label: "Side" }, { key: "t", label: "Type" }, { key: "q", label: "Filled", right: true }, { key: "st", label: "Status" }, { key: "p", label: "Price", right: true }, { key: "f", label: "Time" }]} rows={os.map((o) => ({ id: o.id, cells: { i: <div className="flex min-w-0 items-center gap-1"><span className="min-w-0"><span className="num block text-xs [overflow-wrap:anywhere]">{o.id}</span><span className="num block text-xs text-mute [overflow-wrap:anywhere]">{o.clientOrderId}</span></span><CopyButton text={o.id} label="Copy order ID" /></div>, s: o.side, t: o.type, q: <span className="num">{o.filledQty}/{o.qty}</span>, st: words(o.status), p: o.filledAvgPrice != null ? <span className="num">{usd(o.filledAvgPrice)}</span> : "", f: o.filledAt ? <span className="text-[13px]">{when(o.filledAt)}</span> : "" } }))} /> : <EmptyState title="No orders recorded" />}</Card></>;
}
