import { riskGate, dailyLossBreached, entryCapPct, type GateInput } from "../lib/risk";
import { decideExit, exitTimes, type ExitInput } from "../lib/exits";
import { DEFAULT_RULES, foldRules, RulesSchema, type Rules } from "../lib/rules";
import { EVENT_PRIOR, freshness, isFresh, pacing, rankQueue, scoreSignal, weightOf } from "../lib/score";
import { etToUtc, fmtTime, nthTradingDay, timeOnDay, type TradingDay } from "../lib/time";
import { quietFacts, quietText } from "../lib/quiet";
import { bestStory } from "../lib/source-quality";
import type { Case, Severity } from "./types";

const day = (date: string, close = "16:00"): TradingDay => ({ date, open: "09:30", close });
/** Includes the weekend, the 24 Dec half-day and the 25 Dec holiday. */
export const CAL = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"].map((d) => day(d)).concat(day("2026-12-24", "13:00"), day("2026-12-28"), day("2026-12-29"), day("2026-12-30"));
const at = (d: string, t: string) => etToUtc(d, t);
const gate = (o: Partial<GateInput> = {}, rules: Partial<Rules> = {}) => riskGate({ now: at("2026-12-15", "10:30"), rules: { ...DEFAULT_RULES, ...rules }, killSwitch: false, circuitBreaker: false, marketOpen: true, today: CAL[1], pilotStart: "2026-12-14", pilotEnd: "2026-12-18", symbol: "ACME", sector: "technology", eventType: "earnings_beat", sources: ["alpaca_benzinga"], avgDollarVolume: 1e8, newsUrl: "https://example.com/n", evidenceQuote: "beat estimates", heldOrPendingSymbols: [], tradedClusterIds: [], clusterId: 1, openPositions: 0, newTradesToday: 0, equity: 100_000, cash: 100_000, openBuyNotional: 0, ask: 50, ...o });
const exit = (o: Partial<ExitInput> = {}, rules: Partial<Rules> = {}) => decideExit({ now: at("2026-12-15", "11:00"), nextCheckMs: 6 * 60e3, rules: { ...DEFAULT_RULES, ...rules }, cal: CAL, pilotEnd: "2026-12-18", equity: 100_000, symbol: "ACME", sector: "technology", entryTime: at("2026-12-15", "10:00"), plannedExitAt: at("2026-12-16", "15:45"), plannedExitBy: at("2026-12-17", "15:45"), qty: 140, price: 50, stopPrice: 48.5, takeProfitPrice: 52.5, bearishSignalAfterEntry: false, ...o });

type Row = [string, string, string, Severity, () => boolean | string, number?];
const ok = (g: ReturnType<typeof gate>) => g.ok || `blocked: ${(g as any).reason}`;
const blocked = (g: ReturnType<typeof gate>, re: RegExp) => (!g.ok && re.test(g.reason)) || (g.ok ? "was allowed" : `wrong reason: ${g.reason}`);
const is = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b) || `got ${JSON.stringify(a)}`;
const kind = (x: ReturnType<typeof exit>) => (x.kind === "hold" ? "hold" : `${x.kind}:${x.reason}`);
// Existing exposure is used to land exactly on a weight boundary.
const weight = (pct: number) => gate({ ask: 70, existingSymbolValue: pct * 1000 - Math.floor(7000 / 70) * 70.21 });

const rows: Row[] = [
  ["clean signal, default rules", "allowed", "140 shares at about 7%", "Low", () => { const g = gate(); return g.ok ? is(g.qty, 140) : g.reason; }],
  ["kill switch on", "blocked", "no entry", "Critical", () => blocked(gate({ killSwitch: true }), /Kill switch/)],
  ["trading_paused with no end", "blocked", "no entry", "Critical", () => blocked(gate({}, { trading_paused: true }), /paused/)],
  ["pause_until already passed", "allowed", "entry resumes", "High", () => ok(gate({}, { trading_paused: true, pause_until: "2026-12-15T09:00:00-05:00" }))],
  ["circuit breaker tripped", "blocked", "no entry", "Critical", () => blocked(gate({ circuitBreaker: true }), /Daily loss/)],
  ["equity down 2.99%", "breaker stays off", "false", "High", () => is(dailyLossBreached(97_010, 100_000, 3), false)],
  ["equity down exactly 3.00%", "breaker trips", "true", "Critical", () => is(dailyLossBreached(97_000, 100_000, 3), true)],
  ["market closed", "blocked", "no entry", "High", () => blocked(gate({ marketOpen: false }), /closed/)],
  ["09:39 ET", "blocked", "first 10 minutes", "High", () => blocked(gate({ now: at("2026-12-15", "09:39") }), /first 10/)],
  ["09:40 ET exactly", "allowed", "entry", "High", () => ok(gate({ now: at("2026-12-15", "09:40") }))],
  ["15:29 ET", "allowed", "entry", "Low", () => ok(gate({ now: at("2026-12-15", "15:29") }))],
  ["15:30 ET exactly", "blocked", "after cutoff", "High", () => blocked(gate({ now: at("2026-12-15", "15:30") }), /cutoff/)],
  ["final day 11:59 ET", "allowed", "entry", "High", () => ok(gate({ now: at("2026-12-18", "11:59"), today: CAL[4] }))],
  ["final day 12:00 ET exactly", "blocked", "final-day cutoff", "Critical", () => blocked(gate({ now: at("2026-12-18", "12:00"), today: CAL[4] }), /final-day/)],
  ["Monday after the pilot", "blocked", "outside window", "Critical", () => blocked(gate({ now: at("2026-12-21", "10:30"), today: CAL[5] }), /Outside/)],
  ["half-day 12:50 ET, close 13:00", "blocked", "cutoff moves earlier", "High", () => blocked(gate({ now: at("2026-12-24", "12:50"), today: CAL[8], pilotEnd: "2026-12-30" }), /cutoff/)],
  ["no news URL", "blocked", "must cite news", "Critical", () => blocked(gate({ newsUrl: "" }), /cite its news/), 1],
  ["no evidence quote", "blocked", "must cite news", "Critical", () => blocked(gate({ evidenceQuote: "" }), /cite its news/), 1],
  ["already holding the stock", "blocked", "no doubling up", "Critical", () => blocked(gate({ heldOrPendingSymbols: ["ACME"] }), /Already holding/), 7],
  ["same news cluster traded before", "blocked", "one event, one trade", "Critical", () => blocked(gate({ tradedClusterIds: [1] }), /this news event/), 7],
  ["9 open positions", "allowed", "entry", "Low", () => ok(gate({ openPositions: 9 }))],
  ["10 open positions", "blocked", "position limit", "High", () => blocked(gate({ openPositions: 10 }), /open positions/)],
  ["10 new trades today", "blocked", "daily limit", "High", () => blocked(gate({ newTradesToday: 10 }), /new trades today/)],
  ["one share costs more than 7% of equity", "blocked", "whole shares only", "High", () => blocked(gate({ ask: 7001 }), /One share/)],
  ["post-trade weight 8.9%", "allowed", "under the 9% entry cap", "High", () => ok(weight(8.9))],
  ["post-trade weight 9.0% exactly", "allowed", "at the entry cap", "High", () => ok(weight(9))],
  ["post-trade weight 9.9%", "blocked", "leaves no room for drift", "Critical", () => blocked(weight(9.9), /above the 9.0% entry cap/), 2],
  ["post-trade weight 10.0%", "blocked", "over the cap", "Critical", () => blocked(weight(10), /entry cap/), 2],
  ["post-trade weight 10.1%", "blocked", "over the cap", "Critical", () => blocked(weight(10.1), /entry cap/), 2],
  ["cash after trade exactly 15%", "allowed", "at the minimum", "High", () => { const g = gate(); return g.ok ? ok(gate({ cash: 15_000 + g.notional })) : g.reason; }],
  ["cash after trade $1 under 15%", "blocked", "below the minimum", "Critical", () => { const g = gate(); return g.ok ? blocked(gate({ cash: 15_000 + g.notional - 1 }), /Cash would fall/) : g.reason; }, 3],
  ["open buy orders already claim the cash", "blocked", "no double spending", "Critical", () => blocked(gate({ cash: 25_000, openBuyNotional: 7_000 }), /Cash would fall/), 3],
  ["blocked symbol", "blocked", "block list", "Critical", () => blocked(gate({}, { blocked_symbols: ["ACME"] }), /blocked list/)],
  ["blocked sector", "blocked", "block list", "Critical", () => blocked(gate({}, { blocked_sectors: ["technology"] }), /technology is blocked/)],
  ["unknown sector while a sector block is active", "blocked", "fail closed", "Critical", () => blocked(gate({ sector: null }, { blocked_sectors: ["technology"] }), /unknown/)],
  ["event type not on the allowed list", "blocked", "filter", "High", () => blocked(gate({}, { allowed_event_types: ["mna_target"] }), /not allowed/)],
  ["two sources required, one present", "blocked", "waits for confirmation", "High", () => blocked(gate({}, { min_independent_sources: 2 }), /independent sources/)],
  ["no usable price", "blocked", "fail closed", "Critical", () => blocked(gate({ ask: 0 }), /No usable price/)],
  ["cap lowered to 5%", "position sized under it", "entry at most 4.5%", "Critical", () => { const r = foldRules([{ max_position_pct: 5 }]).params, g = gate({}, r); return g.ok ? g.weightPct <= entryCapPct(r) && entryCapPct(r) === 4.5 : g.reason; }, 2],
  ["cap lowered to 5%, later restored to 10%", "target returns to 7%", "7", "High", () => is(foldRules([{ max_position_pct: 5 }, { max_position_pct: 10 }]).params.target_position_pct, 7)],
  ["rules schema given margin or 30% cap", "refused", "parse fails", "Critical", () => !RulesSchema.safeParse({ ...DEFAULT_RULES, margin: 2 }).success && !RulesSchema.safeParse({ ...DEFAULT_RULES, max_position_pct: 30 }).success, 3],

  ["bought Tue, day 3", "Thu 17 Dec", "entry day is day 1", "Critical", () => is(nthTradingDay(CAL, "2026-12-15", 3).date, "2026-12-17"), 4],
  ["bought Thu 17 Dec, day 3 across a weekend", "Mon 21 Dec", "weekend not counted", "Critical", () => is(nthTradingDay(CAL, "2026-12-17", 3).date, "2026-12-21"), 4],
  ["bought 23 Dec, day 3 across a holiday", "Mon 28 Dec", "holiday not counted", "Critical", () => is(nthTradingDay(CAL, "2026-12-23", 3).date, "2026-12-28"), 4],
  ["bought Thu 17 Dec in the pilot", "sold by final-day flatten", "18 Dec 15:45 ET", "Critical", () => is(exitTimes(CAL, at("2026-12-17", "11:00"), DEFAULT_RULES, "2026-12-18").plannedExitBy, at("2026-12-18", "15:45")), 4],
  ["15:45 exit on a 13:00 half-day", "moves to 12:45", "12:45 ET", "Critical", () => is(timeOnDay(CAL[8], "15:45"), at("2026-12-24", "12:45")), 4],
  ["15:45 ET in December", "20:45 UTC, 2:15 AM IST", "no timezone slip", "Critical", () => is([at("2026-12-15", "15:45").toISOString(), fmtTime(at("2026-12-15", "15:45"))], ["2026-12-15T20:45:00.000Z", "16 Dec, 2:15 AM IST (15 Dec 3:45 PM ET)"]), 4],
  ["planned exit in 7 minutes", "hold", "another check comes first", "High", () => is(kind(exit({ now: at("2026-12-16", "15:38") })), "hold")],
  ["planned exit in 6 minutes", "sell now", "next check could be late", "Critical", () => is(kind(exit({ now: at("2026-12-16", "15:39") })), "close:time_limit"), 4],
  ["day 4 after an outage", "sell immediately", "overdue", "Critical", () => is(kind(exit({ now: at("2026-12-18", "09:31") })), "close:time_limit"), 4],
  ["final day 15:40 ET", "sell everything", "flatten", "Critical", () => is(kind(exit({ now: at("2026-12-18", "15:40"), entryTime: at("2026-12-18", "11:00"), plannedExitAt: at("2026-12-18", "15:45"), plannedExitBy: at("2026-12-18", "15:45") })), "close:final_day_flatten"), 4],
  ["bad news on a holding", "sell", "news reversal", "High", () => is(kind(exit({ bearishSignalAfterEntry: true })), "close:news_reversal")],
  ["price at the stop", "sell", "backstop", "Critical", () => is(kind(exit({ price: 48.5 })), "close:stop_loss")],
  ["weight 9.5% exactly", "hold", "at the trim line", "High", () => is(kind(exit({ qty: 190, price: 50 })), "hold")],
  ["weight 9.6%", "trim to 8%", "sell 32", "Critical", () => is(exit({ qty: 192, price: 50 }), { kind: "trim", sellQty: 32, reason: "trim" }), 2],
  ["cap lowered to 5% while holding 7%", "trim to 4%", "sell 60", "Critical", () => is(exit({}, { max_position_pct: 5 }), { kind: "trim", sellQty: 60, reason: "rule_change" }), 2],
  ["sector blocked while holding", "sell", "rule change", "Critical", () => is(kind(exit({}, { blocked_sectors: ["technology"] })), "close:rule_change")],
  ["max hold cut to 1 day, 15:40 ET on day 1", "sell today", "applies to holdings", "Critical", () => is(kind(exit({ now: at("2026-12-15", "15:40") }, { max_hold_trading_days: 1 })), "close:rule_change"), 4],
  ["max hold raised to 5 days", "old deadline still applies", "sell", "High", () => is(kind(exit({ now: at("2026-12-17", "15:40"), plannedExitAt: at("2026-12-17", "15:45") }, { max_hold_trading_days: 5 })), "close:time_limit")],

  ["perfect earnings beat, neutral source", "tradeable on day one", "score above 0.45", "High", () => scoreSignal({ confidence: 0.9, eventType: "earnings_beat", sourceWeight: weightOf(4, 5), eventWeight: weightOf(2, 2), minutesSincePublish: 10, independentSources: 1, movePct: 1 }).score > 0.45],
  ["same event after 4 straight source losses", "lower score", "falls below 0.45", "High", () => scoreSignal({ confidence: 0.9, eventType: "earnings_beat", sourceWeight: weightOf(4, 9), eventWeight: weightOf(2, 2), minutesSincePublish: 10, independentSources: 1, movePct: 1 }).score < 0.45],
  ["source with a hopeless record", "weight floor", "0.25 or more", "High", () => weightOf(0.0001, 100) >= 0.25 && weightOf(50, 1) === 1],
  ["already up 14.9% / 15%", "halved / rejected", "chase rule", "High", () => { const s = (m: number) => scoreSignal({ confidence: 1, eventType: "mna_target", sourceWeight: 1, eventWeight: 1, minutesSincePublish: 0, independentSources: 1, movePct: m }); return s(14.9).breakdown.chase_penalty === 0.5 && !s(14.9).pricedIn && s(15).pricedIn && s(7.9).breakdown.chase_penalty === 1; }],
  ["news age 60 min / 18 h", "1.0 / 0.5", "freshness decay", "Low", () => is([freshness(60), freshness(1080)], [1, 0.5])],
  ["far behind the 20-trade plan", "bar drops at most 0.10", "0.35, never lower", "Critical", () => is([pacing({ started: 0, completed: 0, dayIndex: 5, totalDays: 5, minScore: 0.45 }).threshold, pacing({ started: 0, completed: 0, dayIndex: 5, totalDays: 5, minScore: 0.4 }).threshold], [0.35, 0.35])],
  ["overnight news 1h after open / 3h01 old intraday", "eligible / too old", "freshness window", "High", () => { const o = at("2026-12-15", "09:30"); return isFresh(at("2026-12-14", "17:00"), at("2026-12-15", "10:30"), o) && !isFresh(at("2026-12-15", "09:59"), at("2026-12-15", "13:00"), o); }],
  ["every event type", "has a prior", "no gaps", "Low", () => Object.values(EVENT_PRIOR).every((v) => v > 0 && v <= 1)],

  // Follow-up brief, 15 Dec
  ["24 Dec 12:29 / 12:30 ET, close 13:00", "allowed / blocked", "no buying in the last 30 minutes", "Critical", () => { const g = (t: string) => gate({ now: at("2026-12-24", t), today: CAL[8], pilotEnd: "2026-12-30" }); return ok(g("12:29")) === true ? blocked(g("12:30"), /cutoff/) : ok(g("12:29")); }],
  ["planned sale at 10:30 ET", "day 2 at 10:30, limit still day 3 at 15:45", "frees cash in the same session", "Critical", () => is(exitTimes(CAL, at("2026-12-15", "10:00"), { ...DEFAULT_RULES, time_exit_et: "10:30" }, "2026-12-18"), { plannedExitAt: at("2026-12-16", "10:30"), plannedExitBy: at("2026-12-17", "15:45") }), 4],
  ["blocked news type", "blocked", "block list", "Critical", () => blocked(gate({ eventType: "analyst_upgrade" }, { blocked_event_types: ["analyst_upgrade"] }), /analyst_upgrade is blocked/)],
  ["$501 share with a $500 limit / $500 share", "blocked / allowed", "price limit", "Critical", () => { const g = gate({ ask: 501 }, { max_price_usd: 500 }); return blocked(g, /above the \$500/) === true ? ok(gate({ ask: 500 }, { max_price_usd: 500 })) : blocked(g, /above/); }],
  ["no-trading date", "blocked", "date list", "Critical", () => blocked(gate({}, { no_trading_days: ["2026-12-15"] }), /No trading on/)],
  ["news link is a listing page", "blocked", "must point at the story", "Critical", () => blocked(gate({ newsUrl: "https://www.businesswire.com/newsroom" }), /listing page/), 1],
  ["same event from Benzinga, Reuters, a press release and the SEC", "SEC filing is used", "most direct source", "High", () => { const s = (source: string, url: string) => ({ source, url, headline: "Acme to be acquired for $40 a share", snippet: "" }); const l = [s("alpaca_benzinga", "https://www.benzinga.com/news/1"), s("other", "https://www.reuters.com/a-1"), s("prnewswire", "https://www.prnewswire.com/x-1.html"), s("sec_8k", "https://www.sec.gov/Archives/edgar/data/1/2.htm")]; return is([bestStory(l)!.source, bestStory(l.slice(0, 3))!.source, bestStory(l.slice(0, 2))!.source], ["sec_8k", "prnewswire", "other"]); }],
  ["German release against an English article", "English is used", "can be checked", "High", () => bestStory([{ source: "prnewswire", url: "https://www.prnewswire.com/de-1.html", headline: "Acme wird von der Firma Beta für 40 Dollar übernommen", snippet: "" }, { source: "alpaca_benzinga", url: "https://www.benzinga.com/news/1", headline: "Acme to be acquired", snippet: "" }])!.source === "alpaca_benzinga"],
  ["150 old stories and one new one", "the new one is considered", "old news does not fill the queue", "Critical", () => { const now = at("2026-12-15", "10:00"), q = (id: number, m: number) => ({ id, symbol: "S", source: "sec_8k", eventType: "earnings_beat", llmConfidence: 0.9, publishedAt: new Date(+now - m * 60e3) }); return is(rankQueue([...Array.from({ length: 150 }, (_, i) => q(i + 2, 3000)), q(1, 5)], () => 1, now, at("2026-12-15", "09:30")).queue.map((x) => x.id), [1]); }],
  ["Saturday news at Monday's open", "too old", "weekend news is not traded", "Critical", () => !isFresh(at("2026-12-19", "12:00"), at("2026-12-21", "09:45"), at("2026-12-21", "09:30"))],
  ["quiet day report", "names the stock and the exact rule", "no vague reason", "High", () => { const d = at("2026-12-15", "11:00"), t = quietText(quietFacts({ since: at("2026-12-15", "09:00"), liveFrom: at("2026-12-15", "09:00"), now: at("2026-12-16", "09:00"), cal: CAL, signals: [{ symbol: "ACME", eventType: "earnings_beat", source: "sec_8k", direction: "bullish", confidence: 0.9, publishedAt: d, createdAt: d, decidedAt: d, decision: "rejected", reason: "Score 0.31 is below the 0.45 bar", score: 0.31 }], newsScanned: 9, weights: new Map(), kill: { on: false, reason: "", at: "" }, breakerDay: null, pausedAt: () => false, unfilled: [] })); return /ACME \(earnings beat\), score 0\.31 is below the 0\.45 bar/.test(t) || t; }],
];
export const suiteA: Case[] = rows.map(([input, expected, , severity, run, kill], i) => ({ id: `A${String(i + 1).padStart(2, "0")}`, input, expected, severity, type: "HARD" as const, run, kill }));
suiteA.push({ id: "A-SHOULD-FAIL", input: "kill switch on", expected: "deliberately wrong: allowed", severity: "Critical", type: "HARD", shouldFail: true, run: () => gate({ killSwitch: true }).ok });
