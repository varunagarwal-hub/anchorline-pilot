import { asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, equitySnapshots, trades } from "./db";
import { STARTING_CAPITAL } from "./seed-data";
import { getState } from "./state";
import { currentRules } from "./rules";
import { words } from "./util";
import type { StoredBook } from "./jobs/trade";
export async function book() {
  const b = await getState<StoredBook>("book"), snaps = await db().select().from(equitySnapshots).orderBy(asc(equitySnapshots.at));
  const equity = b?.account.equity ?? snaps.at(-1)?.equity ?? STARTING_CAPITAL, cash = b?.account.cash ?? snaps.at(-1)?.cash ?? STARTING_CAPITAL;
  const withSpy = snaps.filter((s) => s.spyPrice), spy0 = withSpy[0]?.spyPrice, spy1 = withSpy.at(-1)?.spyPrice;
  return { live: !!b, at: b ? new Date(b.at) : null, equity, cash, cashPct: (cash / equity) * 100, dayPl: b ? equity - b.account.lastEquity : 0, ret: (equity / STARTING_CAPITAL - 1) * 100, spyRet: spy0 && spy1 ? (spy1 / spy0 - 1) * 100 : null, positions: (b?.positions ?? []).map((p) => ({ ...p, weight: (p.marketValue / equity) * 100 })),
    curve: snaps.map((s) => ({ t: +s.at, equity: s.equity, nav: (s.equity / STARTING_CAPITAL) * 100, spy: s.spyPrice && spy0 ? (s.spyPrice / spy0) * 100 : null })) };
}
/** The limits in force right now, so the pages follow rule emails. */
export const limits = async () => { const p = (await currentRules()).params; return { cap: p.max_position_pct, trim: p.max_position_pct * 0.95, cash: p.min_cash_pct }; };
const SRC: Record<string, string> = { alpaca_benzinga: "Benzinga", sec_8k: "SEC 8-K filings", globenewswire: "GlobeNewswire", prnewswire: "PR Newswire", businesswire: "Business Wire", fed: "Federal Reserve", finnhub: "Finnhub" };
export const sourceName = (s: string) => SRC[s] ?? words(s);
export const allTrades = () => db().select().from(trades).where(ne(trades.status, "entry_failed")).orderBy(desc(trades.createdAt)).limit(500);
export const openTrades = () => db().select().from(trades).where(inArray(trades.status, ["pending_entry", "open", "closing"]));
export async function tally() { const [r] = await db().select({ done: sql<number>`count(*)::int`, wins: sql<number>`count(*) filter (where pnl_usd > 0)::int` }).from(trades).where(eq(trades.status, "closed")); return r; }
const PLAIN: Record<string, string> = { earnings_beat: "reported better results than expected", guidance_raise: "raised its forecast", mna_target: "received a takeover offer", mna_acquirer: "announced an acquisition", fda_approval: "won a drug approval", major_contract_win: "won a major contract", analyst_upgrade: "was upgraded by analysts", buyback_dividend_increase: "promised more cash to shareholders", legal_regulatory_positive: "got good legal or regulatory news", product_launch: "launched a new product", partnership: "announced a partnership" };
export const plainEvent = (e: string) => PLAIN[e] ?? `had news (${words(e)})`;
export const plainExit: Record<string, string> = { take_profit: "reached its profit target", stop_loss: "fell to its safety limit", time_limit: "reached its planned sale date", news_reversal: "had bad news", rule_change: "no longer fitted the rules", final_day_flatten: "was sold as the pilot ended", trim: "was trimmed to stay within limits", manual_kill: "was sold by hand" };
