import { formatInTimeZone } from "date-fns-tz";
import type { EventType } from "./rules";
import { isFresh, scoreSignal } from "./score";
import { etToUtc, IST, istDate, type TradingDay } from "./time";
import { words } from "./util";

/** Why a report has no purchases, worked out from what actually happened. Pure: everything comes in as data. */
export type QuietSignal = { symbol: string; eventType: string; source: string; direction: string; confidence: number; publishedAt: Date; createdAt: Date; decidedAt: Date | null; decision: string; reason: string | null; score: number | null };
export type QuietInput = {
  since: Date; now: Date; liveFrom: Date; cal: TradingDay[]; signals: QuietSignal[]; newsScanned: number; weights: Map<string, number>;
  kill: { on: boolean; reason: string; at: string }; breakerDay: string | null; pausedAt: (t: Date) => boolean; unfilled: string[];
};
type Named = { symbol: string; event: string; why: string };
export type Quiet = {
  market: "not_open_since_live" | "not_open_since_report" | "opened"; next_open: string | null; queued: number; queued_top: string[];
  hold: string | null; considered: number; top: Named[]; unfilled: string[]; assessed: number; neutral: number; bearish: number; scanned: number;
};

/** Sessions that overlap the period. Time before the system was running does not count. */
export const sessionsBetween = (cal: TradingDay[], from: Date, to: Date) => cal.map((d) => ({ date: d.date, open: etToUtc(d.date, d.open), close: etToUtc(d.date, d.close) })).filter((s) => s.open < to && s.close > from);
const list = (a: string[]) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`;
const lower = (s: string) => /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;

/** Good news waiting at a moment, best first. News that will be too old by the open is not a candidate. */
export function waitingAt(i: Pick<QuietInput, "signals" | "cal" | "weights">, at: Date) {
  const day = i.cal.find((d) => etToUtc(d.date, d.open) > at), open = day ? etToUtc(day.date, day.open) : null;
  const w = (k: string) => i.weights.get(k) ?? 1;
  const expected = (s: QuietSignal) => scoreSignal({ confidence: s.confidence, eventType: s.eventType as EventType, sourceWeight: w(`source:${s.source}`), eventWeight: w(`event:${s.eventType}`), minutesSincePublish: (+(open ?? at) - +s.publishedAt) / 60e3, independentSources: 1, movePct: 0 }).score;
  const all = open ? i.signals.filter((s) => s.direction === "bullish" && s.createdAt <= at && (s.decision === "pending" || (s.decidedAt != null && s.decidedAt > at)) && isFresh(s.publishedAt, open, open)) : [];
  return { open, count: all.length, top: [...new Set(all.map((s) => ({ s, x: expected(s) })).sort((a, b) => b.x - a.x || +b.s.publishedAt - +a.s.publishedAt).map(({ s }) => s.symbol))].slice(0, 3) };
}

export function quietFacts(i: QuietInput): Quiet {
  const from = new Date(Math.max(+i.since, +i.liveFrom)), sessions = sessionsBetween(i.cal, from, i.now), last = sessions.at(-1), q = waitingAt(i, i.now);
  const end = last ? new Date(Math.min(+last.close, +i.now)) : i.now, start = last ? new Date(Math.max(+last.open, +from)) : i.now;
  const breaker = i.breakerDay != null && sessions.some((s) => s.date === i.breakerDay);
  const hold = i.kill.on && (!i.kill.at || new Date(i.kill.at) <= end) ? `the kill switch was on (${i.kill.reason})`
    : breaker ? `the daily loss limit was reached on ${formatInTimeZone(etToUtc(i.breakerDay!, "12:00"), IST, "d MMM")}, which stops buying for the rest of that session`
    : i.pausedAt(start) && i.pausedAt(end) ? "buying was paused by the rules in force" : i.pausedAt(start) || i.pausedAt(end) ? "buying was paused by the rules for part of the session" : null;
  const period = i.signals.filter((s) => s.createdAt >= i.since);
  // Only candidates a rule really stopped: rejected in this period, or held back with a recorded reason.
  const stopped = i.signals.filter((s) => s.direction === "bullish" && s.reason && (s.decision === "rejected" ? (s.decidedAt ?? s.createdAt) >= i.since : s.decision === "pending")).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.confidence - a.confidence);
  const seen = new Set<string>(), top = stopped.filter((s) => !seen.has(s.symbol) && seen.add(s.symbol)).slice(0, 3);
  return {
    market: sessions.length ? "opened" : +from === +i.liveFrom ? "not_open_since_live" : "not_open_since_report",
    next_open: q.open ? formatInTimeZone(q.open, IST, istDate(q.open) === istDate(i.now) ? "h:mm a 'IST'" : "EEE d MMM, h:mm a 'IST'") : null, queued: q.count, queued_top: q.top,
    hold, considered: stopped.length, top: top.map((s) => ({ symbol: s.symbol, event: words(s.eventType), why: s.reason!.replace(/^Waiting: /, "").replace(/\.$/, "") })),
    unfilled: [...new Set(i.unfilled)], assessed: period.length, neutral: period.filter((s) => s.direction === "neutral").length, bearish: period.filter((s) => s.direction === "bearish").length, scanned: i.newsScanned,
  };
}

/** One exact explanation, used in the summary, the tables and the plain-text email. */
export function quietText(q: Quiet): string {
  if (q.market !== "opened") {
    const n = q.queued, cand = `${n} good-news ${n === 1 ? "candidate is" : "candidates are"} queued for the ${q.next_open ?? "next"} open`;
    return `${q.market === "not_open_since_live" ? "No trades yet: the US market hasn't opened since the system went live" : "No trades today: the US market hasn't opened since the last report"}; ${n ? `${cand}${n > q.queued_top.length ? ", led by " : ": "}${list(q.queued_top)}` : "no good-news candidates are queued"}.${q.hold ? ` They will not be bought while the hold lasts: ${q.hold}.` : ""}`;
  }
  const why = q.top.length ? `${q.hold || q.unfilled.length ? "Top candidates that were stopped" : "Top candidates"}: ${q.top.map((t) => `${t.symbol} (${t.event}), ${lower(t.why)}`).join("; ")}.` : "";
  const because = q.hold ?? (q.unfilled.length ? `${q.unfilled.length === 1 ? "the order" : "the orders"} for ${list(q.unfilled)} did not fill`
    : q.considered ? (q.considered === 1 ? "the only good-news candidate did not pass every rule" : `none of the ${q.considered} good-news candidates passed every rule`)
    : q.scanned === 0 ? "no news had been collected in this period" : q.assessed === 0 ? `none of the ${q.scanned} news items scanned was about an eligible stock`
    : q.neutral + q.bearish === q.assessed ? `none of the ${q.assessed} news events assessed was good news (${q.neutral} neutral, ${q.bearish} bad)` : "no good-news candidate has been decided yet");
  return `No trades today because ${because}.${why ? ` ${why}` : ""}`;
}

export const WRONG_CLAIM = "had clear, checkable evidence of good news";
/** Corrects one specific sentence in the previous report, only if it was sent and only if the market really had not opened. */
export function correctionFor(prev: { at: Date; body: string } | undefined, i: Pick<QuietInput, "signals" | "cal" | "weights" | "liveFrom" | "now">): string | null {
  if (!prev?.body.includes(WRONG_CLAIM) || sessionsBetween(i.cal, i.liveFrom, prev.at).length) return null;
  const n = waitingAt(i, prev.at).count, yesterday = istDate(new Date(+i.now - 864e5)) === istDate(prev.at);
  return `Correction: ${yesterday ? "yesterday's report" : `the ${formatInTimeZone(prev.at, IST, "d MMM")} report`} said no events had clear good news. In fact the market had not opened yet; ${n} ${n === 1 ? "candidate was" : "candidates were"} waiting.`;
}
