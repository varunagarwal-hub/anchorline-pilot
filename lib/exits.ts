import type { Rules } from "./rules";
import type { ExitReason } from "./db/schema";
import { etDate, lastTradingDay, nthTradingDay, timeOnDay, type TradingDay } from "./time";

/** The holding limit always ends 15 minutes before the real close. The planned sale can be set earlier in the day. */
export const DAILY_EXIT_ET = "15:45";

/** plannedExitAt = when we intend to sell; plannedExitBy = the last moment the rules allow. */
export function exitTimes(cal: TradingDay[], entry: Date, r: Rules, pilotEnd: string) {
  const entryDay = etDate(entry);
  const final = timeOnDay(lastTradingDay(cal, pilotEnd), r.final_day_flatten_et);
  // A morning sale time only makes sense on a later day than the purchase.
  const at = (n: number, hhmm = DAILY_EXIT_ET) => { const t = timeOnDay(nthTradingDay(cal, entryDay, n), n > 1 ? hhmm : DAILY_EXIT_ET); return t < final ? t : final; };
  return { plannedExitAt: at(r.planned_hold_trading_days, r.time_exit_et), plannedExitBy: at(r.max_hold_trading_days) };
}

export type ExitInput = {
  now: Date; nextCheckMs: number; rules: Rules; cal: TradingDay[]; pilotEnd: string; equity: number;
  symbol: string; sector: string | null; entryTime: Date; /** when the buy order was sent, so "sell everything" also catches an order that filled a moment later */ orderedAt?: Date; plannedExitAt: Date; plannedExitBy: Date; qty: number; price: number; stopPrice: number; takeProfitPrice: number;
  bearishSignalAfterEntry: boolean; exitRequested?: ExitReason | null;
};
export type ExitAction = { kind: "hold" } | { kind: "close"; reason: ExitReason } | { kind: "trim"; sellQty: number; reason: ExitReason };

/** Pure. No LLM, network or database, so exits still work when every model provider is down. */
export function decideExit(i: ExitInput): ExitAction {
  const close = (reason: ExitReason): ExitAction => ({ kind: "close", reason });
  const due = (t: Date) => i.now.getTime() + i.nextCheckMs >= t.getTime();
  const r = i.rules;
  if (i.exitRequested) return close(i.exitRequested);

  const final = timeOnDay(lastTradingDay(i.cal, i.pilotEnd), r.final_day_flatten_et);
  if (due(final)) return close("final_day_flatten");
  if (r.sell_everything_at) { const t = new Date(r.sell_everything_at); if ((i.orderedAt ?? i.entryTime) < t && i.now >= t) return close("rule_change"); }
  if (r.blocked_symbols.includes(i.symbol)) return close("rule_change");
  if (i.sector && (r.blocked_sectors.includes(i.sector as never) || (r.allowed_sectors && !r.allowed_sectors.includes(i.sector as never)))) return close("rule_change");

  if (due(i.plannedExitAt) || due(i.plannedExitBy)) return close("time_limit");
  // A tightened holding rule applies to existing trades; a loosened one never extends them.
  if (due(exitTimes(i.cal, i.entryTime, r, i.pilotEnd).plannedExitBy)) return close("rule_change");

  if (i.bearishSignalAfterEntry) return close("news_reversal");
  // Backstop for the broker's own stop/target legs.
  if (i.price > 0 && i.price <= i.stopPrice) return close("stop_loss");
  if (i.price > 0 && i.price >= i.takeProfitPrice) return close("take_profit");

  const weight = (i.qty * i.price * 100) / i.equity;
  if (weight > r.max_position_pct * 0.95) {
    const keep = Math.floor((i.equity * r.max_position_pct * 0.8) / 100 / i.price);
    if (keep < 1) return close("rule_change");
    if (keep < i.qty) return { kind: "trim", sellQty: i.qty - keep, reason: r.max_position_pct < 10 ? "rule_change" : "trim" };
  }
  return { kind: "hold" };
}

export function closeStats(a: { entryPrice: number; exitPrice: number; qty: number; spyReturnPct: number | null }) {
  const pnlUsd = (a.exitPrice - a.entryPrice) * a.qty, pnlPct = (a.exitPrice / a.entryPrice - 1) * 100;
  const excess = pnlPct - (a.spyReturnPct ?? 0);
  return { pnlUsd, pnlPct, spyReturnPct: a.spyReturnPct, excessReturnPct: excess, outcome: (excess > 0 ? "win" : "loss") as "win" | "loss" };
}
