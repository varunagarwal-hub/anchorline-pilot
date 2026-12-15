import Link from "next/link";
import { Card, Empty, Stat, Stats } from "@/components/ui";
import { fmtTime } from "@/lib/time";
import { pct, usd } from "@/lib/util";
import { allTrades, book, limits, plainEvent } from "@/lib/view";
export const revalidate = 60;
export const metadata = { title: "Owner summary" };
export default async function P() {
  const [b, ts, lim] = await Promise.all([book(), allTrades(), limits()]), done = ts.filter((t) => t.status === "closed").sort((x, y) => y.pnlUsd! - x.pnlUsd!), wins = done.filter((t) => t.pnlUsd! > 0).length, top = [...b.positions].sort((x, y) => y.weight - x.weight)[0], gain = b.equity - 100_000;
  const line = !ts.length ? "The pilot has not bought anything yet. It is waiting for news good enough to act on." : `The pilot is ${gain >= 0 ? "up" : "down"} ${usd(Math.abs(gain), 0)} after ${ts.length} ${ts.length === 1 ? "purchase" : "purchases"}${b.spyRet == null ? "" : `, ${b.ret >= b.spyRet ? "ahead of" : "behind"} the US market`}. ${b.positions.length ? `It holds ${b.positions.length} ${b.positions.length === 1 ? "company" : "companies"}, and no single one is large enough to sink the portfolio.` : "Everything is in cash right now."}`;
  const T = ({ t }: { t: (typeof done)[number] }) => <p>{t.companyName ?? t.symbol}: <span className={t.pnlUsd! >= 0 ? "text-good" : "text-bad"}>{usd(t.pnlUsd!)} ({pct(t.pnlPct!, 1)})</span>. Bought after it {plainEvent(t.eventType)}.</p>;
  return <><Link href="/" className="text-sm">Anchorline Pilot</Link><h1 className="text-2xl font-semibold tracking-tight">Summary for Mr Anand</h1><p className="mt-3 max-w-3xl text-lg">{line}</p>
    <Card><Stats><Stat label="Total value" value={usd(b.equity, 0)} sub={b.at ? fmtTime(b.at) : "starting value"} /><Stat label="Return since start" value={pct(b.ret)} tone={b.ret} /><Stat label="S&P 500, same period" value={b.spyRet == null ? "not yet" : pct(b.spyRet)} /><Stat label="Trades finished" value={done.length} /><Stat label="Trades that made money" value={done.length ? `${Math.round((wins / done.length) * 100)}%` : "none finished"} /></Stats></Card>
    <div className="grid gap-x-5 md:grid-cols-2"><Card title="Best trade">{done[0] ? <T t={done[0]} /> : <Empty>No finished trades yet.</Empty>}</Card><Card title="Worst trade">{done.length > 1 ? <T t={done.at(-1)!} /> : <Empty>{done.length ? "Only one trade has finished." : "No finished trades yet."}</Empty>}</Card></div>
    <Card title="Safety"><Stats><Stat label="Biggest single holding" value={top ? `${top.weight.toFixed(1)}%` : "none"} sub={`the limit is ${lim.cap}%`} /><Stat label="Kept in cash" value={`${b.cashPct.toFixed(0)}%`} sub={`the minimum is ${lim.cash}%`} /></Stats></Card></>;
}
