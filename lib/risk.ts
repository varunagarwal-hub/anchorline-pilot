import { isPaused, type EventType, type Rules } from "./rules";
import { sizeFor, stopPlan, type Size, type StopPlan } from "./sizing";
import { isListingUrl } from "./source-quality";
import { etDate, etToUtc, timeOnDay, type TradingDay } from "./time";
import { words } from "./util";

export type GateInput = {
  now: Date; rules: Rules; killSwitch: boolean; circuitBreaker: boolean; marketOpen: boolean; today: TradingDay | undefined; pilotStart: string; pilotEnd: string;
  symbol: string; sector: string | null; eventType: EventType; sources: string[]; avgDollarVolume: number | null; newsUrl: string; evidenceQuote: string;
  heldOrPendingSymbols: string[]; tradedClusterIds: number[]; clusterId: number; openPositions: number; newTradesToday: number;
  equity: number; cash: number; openBuyNotional: number; ask: number; existingSymbolValue?: number;
  /** Average daily movement in %, or null when it could not be worked out. */ atrPct?: number | null;
  /** Every stock held or being bought, with its sector and value. A missing sector counts as "unknown". */ sectorHeld?: SectorHolding[];
};
export type SectorHolding = { symbol: string; sector: string | null; value: number };
export type SectorUse = { sector: string; positions: number; pct: number };
/** A stock whose sector is not known is a group of its own: it never blocks, or is blocked by, another unknown stock. */
export const sectorGroup = (symbol: string, sector: string | null) => sector ?? `unknown (${symbol})`;
export function sectorUse(list: SectorHolding[], equity: number): SectorUse[] {
  return [...Map.groupBy(list, (x) => sectorGroup(x.symbol, x.sector))].map(([sector, v]) => ({ sector, positions: v.length, pct: (v.reduce((s, x) => s + x.value, 0) / equity) * 100 })).sort((a, b) => b.pct - a.pct);
}
/** `retry` means the block is temporary: the signal stays queued instead of being rejected. */
export type GateResult = { ok: true; qty: number; limitPrice: number; notional: number; weightPct: number; plan: StopPlan; size: Size; sector: SectorUse; checks: string[] } | { ok: false; reason: string; retry: boolean; checks: string[] };

export const limitFor = (ask: number) => Math.round(ask * 1.003 * 100) / 100;
/** Entry headroom under the cap: 1 point at the default 10%, proportionally less when the cap is tightened. */
export const entryCapPct = (r: Rules) => r.max_position_pct - Math.min(1, r.max_position_pct * 0.1);

export function dailyLossBreached(equity: number, priorClose: number, limitPct: number) {
  return priorClose > 0 && Math.round(((equity - priorClose) / priorClose) * 1e6) / 1e4 <= -limitPct;
}

/** Pure, ordered and fail-closed. Nothing an LLM produces can skip a step here. */
export function riskGate(i: GateInput): GateResult {
  const checks: string[] = [], r = i.rules;
  const no = (reason: string, retry = false): GateResult => ({ ok: false, reason, retry, checks });
  const pass = (s: string) => checks.push(s);

  if (i.killSwitch) return no("Kill switch is ON: no new entries", true);
  if (isPaused(r, i.now)) return no("Trading is paused by the current rules", true);
  pass("kill switch off, not paused");
  if (i.circuitBreaker) return no(`Daily loss limit of ${r.daily_loss_circuit_breaker_pct}% reached: no new entries today`);
  pass("daily loss limit not hit");

  if (!i.marketOpen || !i.today) return no("Market is closed", true);
  const d = i.today.date;
  if (d < i.pilotStart || d > i.pilotEnd) return no("Outside the run dates");
  if (r.no_trading_days.includes(d)) return no(`No trading on ${d}: the rules say so`);
  const first = new Date(etToUtc(d, i.today.open).getTime() + r.no_entry_first_minutes * 60e3);
  if (i.now < first) return no(`No entries in the first ${r.no_entry_first_minutes} minutes`, true);
  const cutoff = timeOnDay(i.today, d === i.pilotEnd && r.final_day_no_entry_after_et < r.no_entry_after_et ? r.final_day_no_entry_after_et : r.no_entry_after_et, 30);
  if (i.now >= cutoff) return no(d === i.pilotEnd ? "After the final-day entry cutoff" : "After the daily entry cutoff", d !== i.pilotEnd);
  if (r.sell_everything_at && i.now >= new Date(r.sell_everything_at) && etDate(new Date(r.sell_everything_at)) === d) return no("Sell-everything instruction is active today");
  pass("inside the entry window");

  if (!i.newsUrl || !i.evidenceQuote) return no("No news link or evidence quote: a trade must cite its news");
  if (isListingUrl(i.newsUrl)) return no("The news link is a listing page, not the story itself");
  if (i.heldOrPendingSymbols.includes(i.symbol)) return no("Already holding or buying this stock");
  if (i.tradedClusterIds.includes(i.clusterId)) return no("Already traded on this news event");
  pass("news cited, no duplicate");
  if (i.openPositions >= r.max_open_positions) return no(`Already at the limit of ${r.max_open_positions} open positions`, true);
  if (i.newTradesToday >= r.max_new_trades_per_day) return no(`Already at the limit of ${r.max_new_trades_per_day} new trades today`);
  pass("position and daily trade counts within limits");

  if (!(i.ask > 0) || !(i.equity > 0)) return no("No usable price or account value", true);
  const limitPrice = limitFor(i.ask);
  const plan = stopPlan(r, i.atrPct), size = sizeFor(i.equity, i.ask, r, plan.stopPct), qty = size.qty;
  if (qty < 1) return no("One share costs more than the target position size");
  const notional = qty * limitPrice;
  const weightPct = ((notional + (i.existingSymbolValue ?? 0)) / i.equity) * 100;
  if (weightPct > entryCapPct(r) + 1e-9) return no(`Position would be ${weightPct.toFixed(2)}% of the portfolio, above the ${entryCapPct(r).toFixed(1)}% entry cap`);
  pass(`size ${qty} shares, ${weightPct.toFixed(2)}% of portfolio, $${size.riskUsd.toFixed(0)} at risk with a ${plan.stopPct}% stop`);
  // Three defence stocks bought together were stopped out together on 15 Dec. A position that closes frees its place, so this block is temporary.
  const name = sectorGroup(i.symbol, i.sector), use = sectorUse(i.sectorHeld ?? [], i.equity).find((x) => x.sector === name) ?? { sector: name, positions: 0, pct: 0 }, most = i.sector ? r.max_positions_per_sector : Math.min(1, r.max_positions_per_sector);
  const sector = { sector: name, positions: use.positions + 1, pct: use.pct + (notional / i.equity) * 100 }, capped = r.max_positions_per_sector < 20 || r.max_sector_pct < 100;
  if (capped && (sector.positions > most || sector.pct > r.max_sector_pct + 1e-9)) return no(`sector cap: ${words(name)} already has ${use.positions} position${use.positions === 1 ? "" : "s"} / ${use.pct.toFixed(1)}%`, true);
  if (capped) pass(`sector ${words(name)}: ${sector.positions} of ${most} positions, ${sector.pct.toFixed(1)}% of ${r.max_sector_pct}%`);
  const cashAfterPct = ((i.cash - i.openBuyNotional - notional) / i.equity) * 100;
  if (cashAfterPct < r.min_cash_pct - 1e-9) return no(`Cash would fall to ${cashAfterPct.toFixed(1)}%, below the ${r.min_cash_pct}% minimum`, true);
  pass(`cash after trade ${cashAfterPct.toFixed(1)}%`);

  if (r.blocked_symbols.includes(i.symbol)) return no(`${i.symbol} is on the blocked list`);
  const sectorRule = r.blocked_sectors.length > 0 || r.allowed_sectors;
  if (sectorRule && !i.sector) return no("Sector is unknown while a sector rule is active");
  if (i.sector && r.blocked_sectors.includes(i.sector as never)) return no(`Sector ${i.sector} is blocked`);
  if (r.allowed_sectors && !r.allowed_sectors.includes(i.sector as never)) return no(`Sector ${i.sector} is not on the allowed list`);
  if (r.allowed_event_types && !r.allowed_event_types.includes(i.eventType)) return no(`Event type ${i.eventType} is not allowed`);
  if (r.blocked_event_types.includes(i.eventType)) return no(`Event type ${i.eventType} is blocked`);
  const usable = [...new Set(i.sources)].filter((s) => !r.blocked_sources.includes(s as never));
  if (!usable.length) return no("The only source for this news is blocked");
  if (usable.length < r.min_independent_sources) return no(`Needs ${r.min_independent_sources} independent sources, has ${usable.length}`, true);
  if (i.ask < r.min_price_usd) return no(`Price is below the $${r.min_price_usd} minimum`);
  if (r.max_price_usd != null && i.ask > r.max_price_usd) return no(`Price is above the $${r.max_price_usd} maximum`);
  if ((i.avgDollarVolume ?? 0) < r.min_avg_dollar_volume_usd) return no("Average daily trading value is below the minimum");
  pass("block lists and filters clear");
  return { ok: true, qty, limitPrice, notional, weightPct, plan, size, sector, checks };
}
