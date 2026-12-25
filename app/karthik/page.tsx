import { Activity as Pulse, LineChart, Wallet } from "lucide-react";
import Link from "next/link";
import { TimeChart, type ChartMark } from "@/components/charts/time-chart";
import { FamilyAllocation } from "@/components/karthik/allocation";
import { Feed } from "@/components/karthik/feed";
import { RiskLimits } from "@/components/karthik/risk";
import { Badge, Card, DataTable, Delta, EmptyState, Kpi, NumberTicker, ProgressRing, Sparkline } from "@/components/ui";
import { ByPeriod, PeriodSwitch } from "@/components/ui/period";
import { clockIst, pct, signedPct, usd, when, whenShort } from "@/lib/format";
import { db, families } from "@/lib/db";
import { words } from "@/lib/util";
import { outlook } from "@/lib/outlook";
import { NAV_START } from "@/lib/seed-data";
import { getState } from "@/lib/state";
import { etDate, tradingDaysHeld } from "@/lib/time";
import { bars, dayPct, lastSession, getActivity, getBook, getRisk, getSession, getTrades, getView, GOAL, LIVE, periodNames, rejectedLastDay, score, type View } from "@/lib/ui-queries";
export const revalidate = 300;
export const metadata = { title: "Overview" };

export default async function P() {
  const [gv, fv, b, ts, pace, risk, s, feed, rejected, fams] = await Promise.all([getView("graded"), getView("full"), getBook(), getTrades(), getState<{ planned: number; completed: number; started: number; threshold: number }>("pacing"), getRisk(), getSession(), getActivity(), rejectedLastDay(), db().select().from(families)]);
  const { done } = score(gv.ts), open = ts.filter((t) => LIVE.includes(t.status)), today = etDate(new Date()), n = done.length, need = Math.max(0, GOAL - n);
  const all = ts.filter((t) => t.status === "closed").sort((x, y) => +y.exitTime! - +x.exitTime!), finished = all.slice(0, 10), finishedAll = all.length, goal = outlook(ts, s.cal, s.win, risk.rules, new Date(), GOAL);
  const spark = await bars(b.positions.map((p) => p.symbol), new Date(Date.now() - 4 * 864e5), new Date(), "1Hour");
  const marks: ChartMark[] = ts.flatMap((t) => [...(t.entryTime ? [{ t: +t.entryTime, side: "buy" as const, text: t.symbol }] : []), ...(t.exitTime ? [{ t: +t.exitTime, side: "sell" as const, text: t.symbol }] : [])]);
  const opens = s.nextOpen ? `The market opens at ${clockIst(s.nextOpen)} IST.` : "The market is closed.";
  const rows = b.positions.map((p) => {
    const t = open.find((x) => x.symbol === p.symbol), d = t?.entryTime ? Math.max(1, tradingDaysHeld(s.cal, etDate(t.entryTime), today)) : null;
    const heat = p.weight > risk.cap * 0.95 ? "var(--bad)" : p.weight > risk.cap * 0.75 ? "var(--warn)" : "var(--good)";
    return { id: p.symbol, cells: {
      s: <div className="flex items-center justify-between gap-3"><div>{t ? <Link href={`/karthik/trades/${t.id}`} className="num font-semibold hover:underline">{p.symbol}</Link> : <span className="num font-semibold">{p.symbol}</span>}<div className="whitespace-nowrap text-xs text-mute">{p.qty} shares</div>{t?.companyName && t.companyName !== p.symbol && <div className="max-w-40 truncate text-xs text-mute max-[1500px]:md:hidden">{t.companyName}</div>}</div><Sparkline values={(spark[p.symbol] ?? []).map((x) => x.c)} label={`${p.symbol}, last few days`} width={56} /></div>,
      e: <div className="num"><div>{usd(p.currentPrice)}</div><div className="text-xs text-mute">from {usd(p.avgEntryPrice)}</div></div>,
      p: <div className="flex flex-col items-end"><Delta usd={p.unrealizedPl} /><span className="num text-xs text-mute">{signedPct((p.currentPrice / p.avgEntryPrice - 1) * 100)}</span></div>,
      w: <div className="inline-flex flex-col-reverse items-end gap-1.5"><span className="h-1.5 w-14 overflow-hidden rounded-full bg-hover" aria-hidden><span className="bar-x block h-full rounded-full" style={{ width: `${Math.min(100, (p.weight / risk.cap) * 100)}%`, background: heat }} /></span><span className="num">{pct(p.weight)}</span></div>,
      d: <div className="space-y-1">{d != null && <div className="inline-flex items-center gap-2"><span className="flex gap-1" aria-hidden>{Array.from({ length: risk.maxHold }, (_, i) => <span key={i} className="h-1.5 w-3 rounded-full" style={{ background: i < d ? "var(--soft)" : "var(--hover)" }} />)}</span><span className="whitespace-nowrap text-[13px]">Day {d} of {risk.maxHold}</span></div>}{t ? <div className="whitespace-nowrap text-xs text-mute">sells {whenShort(t.plannedExitAt)} IST</div> : <Badge tone="warn">no recorded reason</Badge>}</div>,
    } };
  });
  const last = lastSession(b.curve, b.equity, s.cal);
  const kpis = (v: View, period: "graded" | "full") => { const k = score(v.ts), n = k.done.length; return (
    <div className="stagger grid grid-cols-2 gap-3 md:grid-cols-4 min-[1800px]:grid-cols-8">
      <section className="card col-span-2 p-4 sm:p-5"><div className="glow" aria-hidden /><div className="relative"><div className="eyebrow">Account value</div><div className="hero-num mt-2 text-[40px]"><NumberTicker value={v.b.equity} format="usd" /></div><div className="mt-2 text-[13px] text-mute">{v.b.at ? `${v.closed ? "at the end of the graded window" : "as of"} ${when(v.b.at)}` : "starting value, broker not read yet"}</div></div></section>
      {v.closed ? <Kpi label="Made or lost" value={<Delta usd={v.gain} />} sub="in the graded window" /> : s.open ? <Kpi label="Today" value={<Delta usd={b.dayPl} />} sub={<Delta pct={dayPct(b)} />} /> : <Kpi label="Last session" value={<Delta usd={last.usd} />} sub={<Delta pct={last.pct} />} />}
      <Kpi label="Since start" value={<Delta pct={v.b.ret} />} sub={v.b.spyRet == null ? "S&P 500: not yet" : `S&P 500 ${signedPct(v.b.spyRet)}`} />
      <Kpi label="Cash now" value={pct(b.cashPct)} sub={usd(b.cash, 0)} />
      <Kpi label="Realised (finished trades)" value={<Delta usd={k.done.reduce((x, t) => x + t.pnlUsd!, 0)} />} sub={n ? `${n} finished, ${k.wins} made money (${pct(k.winRate!, 0)})` : "no finished trades"} />
      <Kpi label="Unrealised (open positions)" value={<Delta usd={b.positions.reduce((x, p) => x + p.unrealizedPl, 0)} />} sub={`${b.positions.length} open now${open.length > b.positions.length ? `, ${open.length - b.positions.length} order waiting` : `, up to ${risk.cap}% each`}`} />
      <section className="card flex items-center justify-between gap-2 p-4 sm:p-5"><div><div className="eyebrow">Completed</div><div className="num mt-2 text-[22px] font-semibold leading-tight">{n}{period === "graded" && <span className="text-mute">/{GOAL}</span>}</div><div className="mt-1.5 text-[13px] text-mute">{period === "graded" && finishedAll > n ? <>in the graded week. <span className="font-medium text-soft">{finishedAll} overall</span></> : "trades"}</div></div>{period === "graded" && <ProgressRing value={n} max={GOAL} size={52} label={`${n} of ${GOAL} trades completed`} />}</section>
    </div>
  ); };
  const chart = (v: View) => v.b.curve.length > 1 ? <TimeChart ranges closed={!s.open} height={340} format="index" label={`Account and SPY indexed to 100. Account ${signedPct(v.b.ret)}${v.b.spyRet == null ? "" : `, SPY ${signedPct(v.b.spyRet)}`} since the start.`} marks={marks} lines={[{ key: "nav", name: "Account", color: "var(--accent)", area: true, points: v.b.curve.map((c) => ({ t: c.t, v: c.nav })) }, { key: "spy", name: "S&P 500", color: "var(--c1)", points: v.b.curve.map((c) => ({ t: c.t, v: c.spy })) }]} /> : <div className="grid min-h-72 content-center"><EmptyState icon={<LineChart />} title="The chart starts with the first session">{s.open ? "It appears after the first two account snapshots." : opens}</EmptyState></div>;
  return <><h1 className="sr-only">Investment head overview</h1>
    <div className="mb-4"><PeriodSwitch {...periodNames} /></div>
    <ByPeriod graded={kpis(gv, "graded")} full={kpis(fv, "full")} />
    <div className="stagger mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Card title="Account against the S&P 500" note="Both start at 100. The S&P 500 is tracked with the SPY fund. Arrows mark buys ▲ and sells ▼."><ByPeriod graded={chart(gv)} full={chart(fv)} /></Card>
      <Card title="Risk limits" note="From the rules in force now."><RiskLimits r={risk} className="grid gap-5 sm:max-xl:grid-cols-2" /></Card>
    </div>
    <div className="mt-4"><FamilyAllocation list={fams} equity={b.equity} at={b.at} unitPrice={NAV_START} /></div>
    <div className="stagger mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid min-w-0 content-start gap-4">
        <Card title="Open positions" note={`Anything above ${(risk.cap * 0.95).toFixed(1)}% of the account is trimmed automatically.`}>{rows.length ? <DataTable caption="Open positions" rows={rows} cols={[{ key: "s", label: "Stock" }, { key: "e", label: "Last price", right: true }, { key: "p", label: "So far", right: true }, { key: "w", label: "Weight", right: true }, { key: "d", label: "Holding" }]} />
          : <EmptyState icon={<Wallet />} title={ts.length ? "Everything is in cash" : "No trades yet"} action={rejected > 0 && <Link className="link" href="/karthik/news#decisions">See why they were rejected</Link>}>{s.open ? "Waiting for news good enough to act on." : opens}{rejected > 0 && ` ${rejected} news events were rejected in the last 24 hours.`}</EmptyState>}</Card>
        {finished.length > 0 && <Card title="Finished trades" note="Newest first."><DataTable caption="Finished trades" rows={finished.map((t) => ({ id: t.id, cells: { s: <Link href={`/karthik/trades/${t.id}`} className="num font-semibold hover:underline">{t.symbol}</Link>, w: <span className="text-[13px] text-soft">{words(t.exitReason ?? "sold")}, {whenShort(t.exitTime!)} IST</span>, p: <span className="num text-[13px]">{usd(t.entryPrice!)} to {usd(t.exitPrice!)}</span>, r: <Delta usd={t.pnlUsd} pct={t.pnlPct} /> } }))} cols={[{ key: "s", label: "Stock" }, { key: "w", label: "Why sold" }, { key: "p", label: "Price", right: true }, { key: "r", label: "Result", right: true }]} />{finishedAll > finished.length && <Link className="link mt-3 inline-block text-sm" href="/karthik/trades">All {finishedAll} finished trades</Link>}</Card>}
        <Card title="Pace to 20 trades" note="Counted in the graded window only, 14 to 18 December."><div className="flex flex-wrap items-center gap-x-8 gap-y-4"><ProgressRing value={n} max={GOAL} size={104} label={`${n} of ${GOAL}`}><span className="num text-xl font-semibold">{n}</span><span className="block text-xs text-mute">of {GOAL}</span></ProgressRing><div className="min-w-0 flex-1 basis-60"><p className="text-lg font-medium">{need === 0 ? "Goal reached." : s.sessionsLeft === 0 ? `The graded window ended with ${n} of ${GOAL} completed.${finishedAll > n ? ` ${finishedAll} are completed over the full run so far.` : ""}` : `${n} of ${GOAL} completed so far.`}</p><p className="mt-1 text-sm text-mute">{need > 0 && s.sessionsLeft > 0 && `${goal.forecast} ${need} more are needed in ${s.sessionsLeft} ${s.sessionsLeft === 1 ? "session" : "sessions"}. `}{open.length} still running. {pace ? `The plan was ${pace.planned} started by the last close; ${gv.ts.length} have been. A buy needs a score of ${pace.threshold.toFixed(2)}.` : "Pacing starts with the first session."} A trade without a good reason is worse than no trade.</p></div></div></Card>
      </div>
      <Card title="Live activity" action={s.open ? <Badge tone="good"><span aria-hidden className="dot dot-live !size-1.5 bg-good" />live</Badge> : undefined}>{feed.length ? <Feed items={feed} /> : <EmptyState icon={<Pulse />} title="Nothing has happened yet">{opens}</EmptyState>}</Card>
    </div></>;
}
