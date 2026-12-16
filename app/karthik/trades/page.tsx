import { desc, eq } from "drizzle-orm";
import { TradeTable } from "@/components/karthik/trade-table";
import { FindOrder } from "@/components/karthik/find-order";
import { Card } from "@/components/ui";
import { ByPeriod, PeriodSwitch } from "@/components/ui/period";
import { closeOf } from "@/lib/window";
import { db, signals, trades } from "@/lib/db";
import { clockIst, whenShort } from "@/lib/format";
import { getSession, LIVE, periodNames } from "@/lib/ui-queries";
import { words } from "@/lib/util";
import { entryOrderId } from "@/lib/order-ids";
import { foundVia, siteOf } from "@/lib/view";
export const revalidate = 300;
export const metadata = { title: "Trades" };
export default async function P() {
  const [rows, s] = await Promise.all([db().select({ t: trades, score: signals.score, seen: signals.evidenceUrl }).from(trades).leftJoin(signals, eq(signals.id, trades.signalId)).orderBy(desc(trades.createdAt)).limit(500), getSession()]);
  const empty = s.open ? "The first one appears here with its news link and written reason." : s.nextOpen ? `The market opens at ${clockIst(s.nextOpen)} IST. The first trade appears here with its news link and written reason.` : "The market is closed.";
  const end = +closeOf(s.cal, s.win.gradedEnd), table = (list: typeof rows) => <Card><TradeTable empty={empty} rows={list.map(({ t, score, seen }) => ({ id: t.id, symbol: t.symbol, company: t.companyName, state: LIVE.includes(t.status) ? "open" : t.status === "closed" ? "closed" : "other", status: words(t.status), at: +(t.entryTime ?? t.createdAt), when: `${whenShort(t.entryTime ?? t.createdAt)} IST`, entry: t.entryPrice, exit: t.exitPrice, pnl: t.pnlUsd, pnlPct: t.pnlPct, days: t.entryTime && t.exitTime ? (+t.exitTime - +t.entryTime) / 864e5 : null, exitReason: t.exitReason ? words(t.exitReason) : "", score, order: entryOrderId(t), source: foundVia(t.source), site: siteOf(t.newsUrl), firstSeen: seen && seen !== t.newsUrl ? seen : null, event: words(t.eventType), url: t.newsUrl, judge: t.judgeVerdict?.pass ?? null }))} /></Card>;
  return <><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold tracking-tight">Trades</h1><PeriodSwitch {...periodNames} /></div>
    <Card className="mb-4"><FindOrder /><p className="mt-2 text-[13px] text-mute">Orders are named AL-trade-stock-news-step, for example AL-9F3C2A71-RTX-CONT-E. The last letter is E for the purchase, X for the sale, T for a trim and P for the stop and target. Trades from 15 December have longer names. Either number from Alpaca works here.</p></Card>
    <ByPeriod graded={table(rows.filter(({ t }) => +t.createdAt <= end))} full={table(rows)} /></>;
}
