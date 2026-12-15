import { desc, eq } from "drizzle-orm";
import { TradeTable } from "@/components/trade-table";
import { Card } from "@/components/ui";
import { db, signals, trades } from "@/lib/db";
import { fmtTime } from "@/lib/time";
import { words } from "@/lib/util";
import { sourceName } from "@/lib/view";
export const revalidate = 60;
export const metadata = { title: "Trades" };
export default async function P() {
  const rows = await db().select({ t: trades, score: signals.score }).from(trades).leftJoin(signals, eq(signals.id, trades.signalId)).orderBy(desc(trades.createdAt)).limit(500);
  return <Card title="Every trade" note="Open a stock for the full reason, score and order numbers."><TradeTable rows={rows.map(({ t, score }) => ({ id: t.id, symbol: t.symbol, status: words(t.status), when: fmtTime(t.entryTime ?? t.createdAt), entry: t.entryPrice, exit: t.exitPrice, pnl: t.pnlUsd, pnlPct: t.pnlPct, days: t.entryTime && t.exitTime ? (+t.exitTime - +t.entryTime) / 864e5 : null, exitReason: t.exitReason ? words(t.exitReason) : "", score, source: sourceName(t.source), event: words(t.eventType), url: t.newsUrl, judge: t.judgeVerdict?.pass ?? null }))} /></Card>;
}
