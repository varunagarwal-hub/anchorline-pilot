import { TrendingDown, TrendingUp } from "lucide-react";
import { Card, Delta, EmptyState, NumberTicker, ProgressLimit } from "@/components/ui";
import { clockIst, pct, signedPct, usd, when } from "@/lib/format";
import { STARTING_CAPITAL } from "@/lib/seed-data";
import { ByPeriod, PeriodSwitch } from "@/components/ui/period";
import { getRisk, getSession, getView, periodNames, score, type Trade } from "@/lib/ui-queries";
import { plainEvent } from "@/lib/view";
export const revalidate = 300;
export const metadata = { title: "Owner summary" };

const Big = ({ label, value, sub, glow }: { label: string; value: React.ReactNode; sub: React.ReactNode; glow?: boolean }) => <section className="card p-5 sm:p-6">{glow && <div className="glow" aria-hidden />}<div className="relative"><h2 className="text-sm text-mute">{label}</h2><div className="hero-num mt-3 text-[34px] sm:text-[40px]">{value}</div><p className="mt-3 text-[13px] text-mute">{sub}</p></div></section>;
const Pick = ({ t }: { t: Trade }) => <div><p className="text-lg font-medium">{t.companyName ?? t.symbol}</p><Delta usd={t.pnlUsd} pct={t.pnlPct} className="mt-1 text-xl font-semibold" /><p className="mt-2 text-sm text-mute">Bought after it {plainEvent(t.eventType)}.</p></div>;

async function Body({ period }: { period: "graded" | "full" }) {
  const [{ b, ts, closed }, r, s] = await Promise.all([getView(period), getRisk(), getSession()]), { done, wins, winRate, best, worst } = score(ts), gain = b.equity - STARTING_CAPITAL, ahead = b.spyRet == null ? null : b.ret - b.spyRet;
  // "10 purchases: 5 finished (all small losses, capped by the 3% stop), 5 still open."
  const stopped = done.length > 0 && wins === 0 && done.every((t) => t.exitReason === "stop_loss"), fixed3 = stopped && done.every((t) => Math.abs(t.stopPrice / t.entryPrice! - 0.97) < 0.01), running = ts.filter((t) => t.status !== "closed" && t.status !== "cancelled").length;
  const result = !done.length ? "" : wins ? ` (${wins} made money)` : stopped ? ` (${done.length === 1 ? "a small loss" : "all small losses"}, capped by the ${fixed3 ? "3% " : ""}stop)` : ` (${done.length === 1 ? "a loss" : "all losses"})`;
  const counts = `${ts.length} ${ts.length === 1 ? "purchase" : "purchases"}: ${done.length} finished${result}, ${running} still open.`;
  const line = !ts.length ? `The pilot has not bought anything yet. ${s.open ? "It is waiting for news good enough to act on." : s.nextOpen ? `The market opens at ${clockIst(s.nextOpen)} IST.` : "The market is closed."}`
    : `The pilot is ${gain >= 0 ? "up" : "down"} ${usd(Math.abs(gain), 0)} ${ahead == null ? "" : `, ${ahead >= 0 ? "ahead of" : "behind"} the US market`}. ${counts} ${b.positions.length ? `It holds ${b.positions.length} ${b.positions.length === 1 ? "company" : "companies"}, the largest at ${pct(r.largest, 0)} of the money.` : "Everything is in cash right now."}`;
  return <><p className="mt-1 max-w-4xl text-xl font-medium leading-snug sm:text-2xl">{closed ? `In the graded week the pilot ${gain >= 0 ? "made" : "lost"} ${usd(Math.abs(gain), 0)} over ${ts.length} purchases${ahead == null ? "" : `, ${ahead >= 0 ? "ahead of" : "behind"} the US market`}. Everything was sold by the end of it.` : line}</p>
    <div className="stagger mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Big glow label="Total value" value={<NumberTicker value={b.equity} format="usd0" />} sub={b.at ? `as of ${when(b.at)}` : "starting value"} />
      <Big label="Return since the start" value={<Delta pct={b.ret} />} sub={`from ${usd(STARTING_CAPITAL, 0)}`} />
      <Big label="Against the S&P 500" value={ahead == null ? "not yet" : <Delta pct={ahead} />} sub={b.spyRet == null ? "The comparison starts with the first session" : `the S&P 500 made ${signedPct(b.spyRet)}`} />
      <Big label="Trades that made money" value={winRate == null ? "none yet" : pct(winRate, 0)} sub={done.length ? `${wins} of ${done.length} finished trades` : "no finished trades"} />
    </div>
    <div className="stagger mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <Card title={done.length && !wins ? "Smallest loss" : "Best trade"}>{best ? <Pick t={best} /> : <EmptyState icon={<TrendingUp />} title="No finished trades yet" />}</Card>
      <Card title={done.length && !wins ? "Largest loss" : "Worst trade"}>{worst ? <Pick t={worst} /> : <EmptyState icon={<TrendingDown />} title={done.length ? "Only one trade has finished" : "No finished trades yet"} />}</Card>
      <Card title="Safety" note="“Safe” means within the limit the committee set." className="md:max-xl:col-span-2"><div className="grid gap-5 md:max-xl:grid-cols-2"><ProgressLimit label="Biggest single holding" value={r.largest} limit={r.cap} /><ProgressLimit label="Kept in cash" value={b.cashPct} limit={r.minCash} floor /></div></Card>
    </div></>;
}

export default function P() {
  return <><div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-sm text-mute">Summary for Mr Anand</h1><PeriodSwitch {...periodNames} /></div><ByPeriod graded={<Body period="graded" />} full={<Body period="full" />} /></>;
}
