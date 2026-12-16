import type { EventType } from "./rules";

/** Base rate: how reliably each event type has moved prices upward, historically. */
export const EVENT_PRIOR: Record<EventType, number> = {
  mna_target: 0.9, fda_approval: 0.85, guidance_raise: 0.8, earnings_beat: 0.7, major_contract_win: 0.65, buyback_dividend_increase: 0.55,
  legal_regulatory_positive: 0.55, analyst_upgrade: 0.5, partnership: 0.4, product_launch: 0.35, nonbinding_agreement: 0.25, mna_acquirer: 0.3, macro: 0.2, other: 0.2,
  earnings_miss: 0.2, guidance_cut: 0.2, fda_rejection: 0.2, contract_loss: 0.2, analyst_downgrade: 0.2, equity_offering_dilution: 0.2, exec_departure: 0.2, legal_regulatory_negative: 0.2,
};
export const HARD_SCORE_FLOOR = 0.35;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * Beta posterior mean -> weight in [0.25, 1.0]. A neutral record (0.5) maps to full weight and losses pull it down.
 * Deviation from the brief's straight-line mapping, which gives neutral = 0.625 and therefore a best possible
 * score of 0.35 on day one, i.e. a system that can never trade. See README "Assumptions".
 */
export const weightOf = (alpha: number, beta: number) => clamp(0.25 + 1.5 * (alpha / (alpha + beta)), 0.25, 1);

export function freshness(minutes: number) {
  if (minutes <= 60) return 1;
  return Math.max(0.5, 1 - 0.5 * ((minutes - 60) / (18 * 60 - 60)));
}
export type ScoreInput = { confidence: number; eventType: EventType; sourceWeight: number; eventWeight: number; minutesSincePublish: number; independentSources: number; movePct: number; english?: boolean };
export type ScoreResult = { score: number; pricedIn: boolean; breakdown: Record<string, number> };

export function scoreSignal(i: ScoreInput): ScoreResult {
  const prior = EVENT_PRIOR[i.eventType], fresh = freshness(i.minutesSincePublish);
  const corroboration = i.independentSources >= 2 ? 1.15 : 1;
  const chase = i.movePct >= 8 ? 0.5 : 1;
  const language = i.english === false ? 0.9 : 1; // harder to check, so slightly less sure
  const score = clamp(i.confidence * prior * i.sourceWeight * i.eventWeight * fresh * corroboration * chase * language, 0, 1);
  return { score: Math.round(score * 1e4) / 1e4, pricedIn: i.movePct >= 15,
    breakdown: { confidence: i.confidence, event_prior: prior, source_weight: i.sourceWeight, event_weight: i.eventWeight, freshness: fresh, corroboration, chase_penalty: chase, language_penalty: language, move_since_news_pct: i.movePct } };
}

/**
 * Linear plan to 20 completed trades. `dayIndex` counts sessions that have FINISHED, so the bar can only fall after a full session ended short of the plan,
 * never because today has just begun. `hold` keeps the normal bar regardless. Relief is at most 0.10 and the bar never goes below 0.35.
 */
export function pacing(a: { started: number; completed: number; dayIndex: number; totalDays: number; minScore: number; goal?: number; hold?: boolean }) {
  const goal = a.goal ?? 20;
  const planned = a.totalDays ? Math.round((goal * clamp(a.dayIndex, 0, a.totalDays)) / a.totalDays) : 0;
  const behind = Math.max(0, planned - a.started);
  const relief = a.hold ? 0 : Math.min(0.1, behind * 0.02);
  return { goal, planned, started: a.started, completed: a.completed, behind, threshold: Math.round(Math.max(HARD_SCORE_FLOOR, a.minScore - relief) * 1e4) / 1e4 };
}

export type Queued = { id: number; publishedAt: Date; llmConfidence: number; eventType: string; source: string; symbol: string };
/** Best expected score first, newest first on a tie. Old news is set aside before anything is counted, so it cannot crowd out a good story. */
export function rankQueue<T extends Queued>(all: T[], weight: (key: string) => number, now: Date, sessionOpen: Date, limit = 100) {
  const fresh = all.filter((s) => isFresh(s.publishedAt, now, sessionOpen)), old = all.filter((s) => !fresh.includes(s));
  const x = (s: T) => s.llmConfidence * (EVENT_PRIOR[s.eventType as EventType] ?? 0) * weight(`source:${s.source}`) * weight(`event:${s.eventType}`) * freshness((+now - +s.publishedAt) / 60e3);
  const ranked = fresh.map((s) => ({ s, x: x(s) })).sort((a, b) => b.x - a.x || +b.s.publishedAt - +a.s.publishedAt).map(({ s }) => s);
  return { old, queue: ranked.slice(0, limit), later: ranked.slice(limit) };
}

/** Intraday: last 3h. At the open: anything from the previous 18h, for the first 90 minutes of the session. */
export function isFresh(published: Date, now: Date, sessionOpen: Date) {
  const h = 3600e3, age = now.getTime() - published.getTime();
  if (age < -5 * 60e3) return false;
  if (age <= 3 * h) return true;
  return published < sessionOpen && sessionOpen.getTime() - published.getTime() <= 18 * h && now.getTime() - sessionOpen.getTime() <= 1.5 * h;
}
