import { z } from "zod";
import { asc, lte } from "drizzle-orm";
import { db, rulesVersions } from "./db";

export const EVENT_TYPES = ["earnings_beat", "earnings_miss", "guidance_raise", "guidance_cut", "mna_target", "mna_acquirer", "fda_approval", "fda_rejection", "major_contract_win", "contract_loss", "analyst_upgrade", "analyst_downgrade", "buyback_dividend_increase", "equity_offering_dilution", "exec_departure", "legal_regulatory_negative", "legal_regulatory_positive", "product_launch", "partnership", "nonbinding_agreement", "macro", "other"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export const SOURCES = ["alpaca_benzinga", "sec_8k", "globenewswire", "prnewswire", "businesswire", "fed", "finnhub"] as const;
export const SECTORS = ["technology", "healthcare", "financials", "energy", "utilities", "real_estate", "consumer", "industrials", "materials", "communications", "other"] as const;

/** Reports may only ever go to the school's own domain. */
export const REPORT_DOMAIN = /^[a-z0-9._%-]+(\+[a-z0-9._-]+)?@pg27\.mesaschool\.co$/;
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM, 24-hour");
const symbols = z.array(z.string().trim().toUpperCase().regex(/^[A-Z][A-Z.]{0,6}$/));
const iso = z.iso.datetime({ offset: true });

/**
 * Every tunable rule. The min/max here ARE the hard bounds: nothing outside them can be applied,
 * whoever asks. There is deliberately no key for margin, shorting, options, crypto or live trading.
 */
export const RulesSchema = z.strictObject({
  max_position_pct: z.number().min(0.5).max(25),
  target_position_pct: z.number().min(0.3).max(24),
  min_cash_pct: z.number().min(5).max(100),
  max_open_positions: z.int().min(0).max(20),
  max_new_trades_per_day: z.int().min(0).max(20),
  max_hold_trading_days: z.int().min(1).max(5),
  planned_hold_trading_days: z.int().min(1).max(5),
  stop_loss_pct: z.number().min(0.5).max(10),
  take_profit_pct: z.number().min(0.5).max(30),
  stop_mode: z.enum(["atr", "fixed"]),
  max_positions_per_sector: z.int().min(1).max(20),
  max_sector_pct: z.number().min(5).max(100),
  no_entry_first_minutes: z.int().min(0).max(390),
  no_entry_after_et: hhmm,
  final_day_no_entry_after_et: hhmm,
  final_day_flatten_et: hhmm,
  time_exit_et: hhmm,
  daily_loss_circuit_breaker_pct: z.number().min(0.5).max(10),
  max_orders_per_hour: z.int().min(1).max(40),
  min_score: z.number().min(0.35).max(1),
  blocked_symbols: symbols,
  blocked_sectors: z.array(z.enum(SECTORS)),
  allowed_sectors: z.array(z.enum(SECTORS)).nullable(),
  allowed_event_types: z.array(z.enum(EVENT_TYPES)).nullable(),
  blocked_event_types: z.array(z.enum(EVENT_TYPES)),
  blocked_sources: z.array(z.enum(SOURCES)),
  min_independent_sources: z.int().min(1).max(3),
  min_price_usd: z.number().min(5).max(1000),
  max_price_usd: z.number().min(5).max(1e6).nullable(),
  min_avg_dollar_volume_usd: z.number().min(20e6).max(5e9),
  trading_paused: z.boolean(),
  pause_until: iso.nullable(),
  sell_everything_at: iso.nullable(),
  no_trading_days: z.array(z.iso.date()).max(60),
  report_time_ist: hhmm,
  report_extra_recipients: z.array(z.string().trim().toLowerCase().regex(REPORT_DOMAIN)).max(10),
});
export type Rules = z.infer<typeof RulesSchema>;
export const RulesPatch = RulesSchema.partial();
export type RulesPatch = z.infer<typeof RulesPatch>;

export const DEFAULT_RULES: Rules = {
  max_position_pct: 10, target_position_pct: 7, min_cash_pct: 15, max_open_positions: 10, max_new_trades_per_day: 10,
  max_hold_trading_days: 3, planned_hold_trading_days: 2, stop_loss_pct: 3, take_profit_pct: 5,
  // Version 5 switched these on. Here they are off, so versions 1 to 4 still read as they were.
  stop_mode: "fixed", max_positions_per_sector: 20, max_sector_pct: 100,
  no_entry_first_minutes: 10, no_entry_after_et: "15:30", final_day_no_entry_after_et: "12:00", final_day_flatten_et: "15:45", time_exit_et: "15:45",
  daily_loss_circuit_breaker_pct: 3, max_orders_per_hour: 20, min_score: 0.45,
  blocked_symbols: [], blocked_sectors: [], allowed_sectors: null, allowed_event_types: null, blocked_event_types: [], blocked_sources: [], min_independent_sources: 1,
  min_price_usd: 5, max_price_usd: null, min_avg_dollar_volume_usd: 20e6, trading_paused: false, pause_until: null, sell_everything_at: null, no_trading_days: [], report_time_ist: "19:30", report_extra_recipients: [],
};

/** What version 5 added on 16 Dec: limits per sector, and stops sized to each stock. */
export const V5: RulesPatch = { stop_mode: "atr", max_positions_per_sector: 2, max_sector_pct: 20 };
/** What "back to normal" means in an email: the starting rules plus version 5. */
export const NORMAL_RULES: Rules = { ...DEFAULT_RULES, ...V5 };

/** Cross-field consistency: a smaller cap drags the target and planned hold down with it. */
export function normaliseRules(r: Rules): Rules {
  return { ...r,
    target_position_pct: Math.min(r.target_position_pct, Math.round(r.max_position_pct * 70) / 100),
    planned_hold_trading_days: Math.min(r.planned_hold_trading_days, r.max_hold_trading_days),
    pause_until: r.trading_paused ? r.pause_until : null };
}
export const applyPatch = (base: Rules, patch: RulesPatch): Rules => normaliseRules(RulesSchema.parse({ ...base, ...patch }));
export const isPaused = (r: Rules, now: Date) => r.trading_paused && (!r.pause_until || now < new Date(r.pause_until));

export type CurrentRules = { id: number; params: Rules; raw: Rules };
/** `raw` is what was asked for; `params` adds cross-field limits. Keeping both means lifting a cap restores the old target size. */
export function foldRules(patches: RulesPatch[]): { params: Rules; raw: Rules } {
  const raw = RulesSchema.parse(patches.reduce<object>((a, p) => ({ ...a, ...p }), DEFAULT_RULES));
  return { raw, params: normaliseRules(raw) };
}
/** Folds every effective change in order, so a future-dated change never undoes one made in between. */
export async function currentRules(now = new Date()): Promise<CurrentRules> {
  const rows = await db().select({ id: rulesVersions.id, patch: rulesVersions.patch }).from(rulesVersions).where(lte(rulesVersions.effectiveFrom, now)).orderBy(asc(rulesVersions.effectiveFrom), asc(rulesVersions.id));
  if (!rows.length) throw new Error("No rules version in the database: run the seed script");
  return { id: rows.at(-1)!.id, ...foldRules(rows.map((r) => RulesPatch.parse(r.patch))) };
}
export function diffRules(a: Rules, b: Rules): { key: keyof Rules; from: unknown; to: unknown }[] {
  return (Object.keys(a) as (keyof Rules)[]).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((key) => ({ key, from: a[key], to: b[key] }));
}
