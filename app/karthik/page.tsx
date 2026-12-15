import Link from "next/link";
import { Lines } from "@/components/charts";
import { Card, Empty, Pl, Scroll, Stat, Stats } from "@/components/ui";
import { getState } from "@/lib/state";
import { etDate, fmtTime } from "@/lib/time";
import { pct, usd, words } from "@/lib/util";
import { allTrades, book, limits } from "@/lib/view";
export const revalidate = 60;
export const metadata = { title: "Overview" };
export default async function P() {
  const [b, ts, pace, lim] = await Promise.all([book(), allTrades(), getState<{ planned: number; completed: number; started: number; threshold: number }>("pacing"), limits()]);
  const open = ts.filter((t) => ["open", "closing", "pending_entry"].includes(t.status)), day = etDate(new Date()), act = ts.filter((t) => etDate(t.createdAt) === day || (t.exitTime && etDate(t.exitTime) === day)), done = ts.filter((t) => t.status === "closed").length;
  return <><Card><Stats><Stat label="Account value" value={usd(b.equity)} sub={b.at ? `as of ${fmtTime(b.at)}` : "starting value, broker not read yet"} /><Stat label="Since start" value={pct(b.ret)} tone={b.ret} sub={b.spyRet == null ? "no benchmark yet" : `S&P 500 fund ${pct(b.spyRet)}`} /><Stat label="Today" value={usd(b.dayPl)} tone={b.dayPl} /><Stat label="Cash" value={`${b.cashPct.toFixed(1)}%`} sub={usd(b.cash)} /><Stat label="Trades completed" value={`${done} of 20`} sub={pace ? `plan: ${pace.planned} started by now, ${ts.length} actual. Score bar ${pace.threshold.toFixed(2)}` : "pacing starts with the first session"} /></Stats></Card>
    <Card title="Account against the S&P 500 fund (SPY)" note="Both start at 100.">{b.curve.length > 1 ? <Lines label="Account value and SPY, indexed to 100" data={b.curve.map(({ t, nav, spy }) => ({ t, nav, spy }))} series={[{ key: "nav", name: "Account", color: "var(--s1)" }, { key: "spy", name: "SPY", color: "var(--s2)" }]} /> : <Empty>The chart appears after the first two market snapshots.</Empty>}</Card>
    <Card title="Open positions" note={`Limit: ${lim.cap}% of the account in one stock. Positions above ${lim.trim.toFixed(1)}% are trimmed automatically.`}>{b.positions.length ? <Scroll><table><thead><tr><th>Stock</th><th className="n">Shares</th><th className="n">Value</th><th className="n">Share of account</th><th className="n">So far</th><th>Planned sale by</th></tr></thead><tbody>{b.positions.map((p) => { const t = open.find((x) => x.symbol === p.symbol); return <tr key={p.symbol}><td>{t ? <Link href={`/karthik/trades/${t.id}`}>{p.symbol}</Link> : p.symbol}</td><td className="n">{p.qty}</td><td className="n">{usd(p.marketValue)}</td><td className={`n ${p.weight > lim.trim ? "font-semibold text-bad" : ""}`}>{p.weight.toFixed(1)}%</td><td className="n"><Pl v={p.unrealizedPl} /></td><td>{t ? fmtTime(t.plannedExitAt) : "no recorded reason"}</td></tr>; })}</tbody></table></Scroll> : <Empty>No open positions.</Empty>}</Card>
    <Card title="Today">{act.length ? <ul className="space-y-2">{act.map((t) => <li key={t.id}><Link href={`/karthik/trades/${t.id}`}>{t.symbol}</Link>: {t.status === "closed" ? <>sold, {words(t.exitReason!)}, <Pl v={t.pnlUsd} p={t.pnlPct} /></> : `${t.status === "pending_entry" ? "buying" : "bought"} ${t.qty} shares on ${words(t.eventType)}`}</li>)}</ul> : <Empty>Nothing bought or sold today. A trade without a good reason is worse than no trade.</Empty>}</Card></>;
}
