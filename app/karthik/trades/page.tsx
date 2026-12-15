import { desc, eq } from "drizzle-orm";
import { TradeTable } from "@/components/karthik/trade-table";
import { Card } from "@/components/ui";
import { db, signals, trades } from "@/lib/db";
import { clockIst, whenShort } from "@/lib/format";
import { getSession, LIVE } from "@/lib/ui-queries";
import { words } from "@/lib/util";
import { sourceName } from "@/lib/view";
export const revalidate = 60;
export const metadata = { title: "Trades" };
export default async function P() {
  const [rows, s] = await Promise.all([db().select({ t: trades, score: signals.score }).from(trades).leftJoin(signals, eq(signals.id, trades.signalId)).orderBy(desc(trades.createdAt)).limit(500), getSession()]);
  const empty = s.open ? "The first one appears here with its news link and written reason." : s.nextOpen ? `The market opens at ${clockIst(s.nextOpen)} IST. The first trade appears here with its news link and written reason.` : "The market is closed.";
  return <><h1 className="mb-4 text-2xl font-semibold tracking-tight">Trades</h1><Card><TradeTable empty={empty} rows={rows.map(({ t, score }) => ({ id: t.id, symbol: t.symbol, company: t.companyName, state: LIVE.includes(t.status) ? "open" : t.status === "closed" ? "closed" : "other", status: words(t.status), at: +(t.entryTime ?? t.createdAt), when: `${whenShort(t.entryTime ?? t.createdAt)} IST`, entry: t.entryPrice, exit: t.exitPrice, pnl: t.pnlUsd, pnlPct: t.pnlPct, days: t.entryTime && t.exitTime ? (+t.exitTime - +t.entryTime) / 864e5 : null, exitReason: t.exitReason ? words(t.exitReason) : "", score, source: sourceName(t.source), event: words(t.eventType), url: t.newsUrl, judge: t.judgeVerdict?.pass ?? null }))} /></Card></>;
}
