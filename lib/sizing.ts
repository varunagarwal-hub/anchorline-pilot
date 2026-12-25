import type { Rules } from "./rules";
/** Where the stop, the target and the share count come from. Pure, so every step is covered by a test. */
export const ATR_DAYS = 14, ATR_MULTIPLE = 1.5, STOP_MIN = 2.5, STOP_MAX = 6, TARGET_RATIO = 5 / 3, BASE_STOP = 3;
export type DayBar = { date: string; high: number; low: number; close: number };
/** Average true range of the last 14 finished days, as a percentage of the last close. Null when there are too few days. */
export function atrPct(bars: DayBar[]): number | null {
  const b = [...bars].sort((x, y) => x.date.localeCompare(y.date)).slice(-(ATR_DAYS + 1));
  if (b.length < ATR_DAYS + 1) return null;
  const tr = b.slice(1).map((d, i) => Math.max(d.high - d.low, Math.abs(d.high - b[i].close), Math.abs(d.low - b[i].close))), last = b.at(-1)!.close;
  const out = (tr.reduce((s, x) => s + x, 0) / ATR_DAYS / last) * 100;
  return Number.isFinite(out) && out > 0 ? Math.round(out * 100) / 100 : null;
}
export type StopPlan = { mode: "atr" | "fixed"; atrPct: number | null; stopPct: number; targetPct: number; note: string };
const r2 = (n: number) => Math.round(n * 100) / 100;
/** The stop follows the stock's normal daily movement. A fixed stop from Karthik always wins, and is also the fallback. */
export function stopPlan(r: Rules, atr: number | null | undefined): StopPlan {
  const fixed = { mode: "fixed" as const, atrPct: atr ?? null, stopPct: r.stop_loss_pct, targetPct: r.take_profit_pct };
  if (r.stop_mode === "fixed") return { ...fixed, note: "fixed stop set by the rules" };
  if (atr == null) return { ...fixed, note: "ATR unavailable" };
  const raw = ATR_MULTIPLE * atr, stopPct = r2(Math.min(STOP_MAX, Math.max(STOP_MIN, raw)));
  return { mode: "atr", atrPct: atr, stopPct, targetPct: r2(stopPct * TARGET_RATIO), note: raw < STOP_MIN ? "raised to the smallest stop allowed" : raw > STOP_MAX ? "lowered to the largest stop allowed" : "1.5 times the normal daily movement" };
}
/** The loss we accept on one trade, as a share of the account: the usual position with a 3% stop. 7% x 3% = 0.21%. */
export const riskBudgetPct = (r: Rules) => (r.target_position_pct * BASE_STOP) / 100;
export type Size = { qty: number; riskUsd: number; budgetPct: number; capped: boolean; formula: string };
/** A wider stop buys fewer shares, so each trade risks about the same money. Never more than the usual position size. */
export function sizeFor(equity: number, ask: number, r: Rules, stopPct: number): Size {
  const budgetPct = riskBudgetPct(r), byRisk = (equity * budgetPct) / (ask * stopPct), byWeight = (equity * r.target_position_pct) / 100 / ask, capped = byRisk > byWeight + 1e-9;
  const qty = Math.floor(Math.min(byRisk, byWeight) + 1e-9), n = (x: number, d = 2) => x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return { qty, riskUsd: r2((qty * ask * stopPct) / 100), budgetPct, capped, formula: `$${n(equity, 0)} × ${n(budgetPct)}% ÷ ($${n(ask)} × ${n(stopPct)}%) = ${n(byRisk, 1)} shares${capped ? `, limited to ${qty} by the ${n(r.target_position_pct, 1)}% usual position size` : `, so ${qty}`}` };
}

/** Event types that look like a firm contract but are not one. Runs before scoring, and no AI answer can override it. */
const PARTNER = /partnership|collaboration/i;
const SOFT = /memorand(?:um|a) of understanding|\bmous?\b|letters? of intent|\blois?\b|non-?binding|framework agreement|co-?operation agreement|exercis\w*\b[^.]{0,40}\boptions?\b|\boption to\b|pilot program(?:me)?\b/i;
export const GUARD_NOTE = "event type corrected by keyword guard";
export function guardEvent<T extends string>(eventType: T, text: string, url = ""): { eventType: T | "nonbinding_agreement" | "partnership"; note: string | null } {
  if (eventType !== "major_contract_win") return { eventType, note: null };
  const hit = text.match(SOFT)?.[0] ?? url.match(/(?:^|[-_/])(mous?|memorandum-of-understanding|letter-of-intent)(?=[-_/.]|$)/i)?.[1];
  if (hit) return { eventType: "nonbinding_agreement", note: `${GUARD_NOTE}: "${hit}" is not a signed contract win` };
  const soft = text.match(PARTNER)?.[0];
  return soft ? { eventType: "partnership", note: `${GUARD_NOTE}: "${soft}" is not a signed contract win` } : { eventType, note: null };
}

/** Rumours, and stories about a price move that already happened. The prompt asks for at most 0.4 on these; this makes sure of it, whichever model reads the news. */
export const HYPE_CAP = 0.4;
const RUMOUR = /\breportedly\b|\brumou?r(?:s|ed)\b|\bsources?(?: close to [\w ]{1,30})? (?:say|says|said|tell|told|familiar)\b|\b(?:people|person) familiar\b|\bspeculation\b|\bchatter\b|\bunconfirmed\b|\bsaid to be\b|\bin (?:\w+ ){0,2}talks\b|\b(?:considering|considers|weighs|weighing|mulls|mulling|eyes|eyeing|courting)\b|\bexplor(?:es|ing) (?:an? |its )?(?:\w+ )?(?:sale|merger|buyout|takeover|deal|options|alternatives|spin-?off)\b|\b(?:could|may|might) (?:be|become) (?:an? |the )?(?:\w+ )?(?:takeover|acquisition|buyout)\b/i;
const RECAP = /\bwhy\b.{0,70}\b(?:stock|shares?)\b|\bhere(?:'|’)?s why\b|\bwhat(?:'|’)?s (?:going on|happening|driving|behind)\b|\b(?:stock|shares) (?:is|are|was|were) (?:\w+ )?(?:soaring|surging|jumping|rallying|climbing|rising|spiking|popping|skyrocketing|moving|up|higher|trading higher)\b/i;
/** In the body only plain signs of anonymous sourcing count: ordinary press releases are full of "may" and "could". */
const ANONYMOUS = /\b(?:people|person|sources?) (?:with knowledge|close to|familiar)\b|\baccording to (?:\w+ )?(?:people|sources?)\b|\bciting (?:\w+ )?(?:people|sources?)\b|\b(?:not|yet to be|neither company has) (?:been )?confirmed\b|\bno (?:final )?(?:decision|agreement|deal) has been (?:made|reached|signed)\b/i;
export function hypeGuard(confidence: number, headline: string, snippet = ""): { confidence: number; note: string | null } {
  const hit = headline.match(RUMOUR)?.[0] ?? headline.match(RECAP)?.[0] ?? snippet.match(ANONYMOUS)?.[0];
  return hit && confidence > HYPE_CAP ? { confidence: HYPE_CAP, note: `confidence lowered from ${confidence} to ${HYPE_CAP} by keyword guard: "${hit}" is a rumour or a recap, not a new event` } : { confidence, note: null };
}
