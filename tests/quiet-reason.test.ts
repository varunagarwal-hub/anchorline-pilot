import { describe, expect, it } from "vitest";
import { render, templateProse, type Facts } from "../lib/jobs/report";
import { correctionFor, quietFacts, quietText, WRONG_CLAIM, type QuietInput, type QuietSignal } from "../lib/quiet";

const at = (s: string) => new Date(s), cal = ["14", "15", "16", "17", "18"].map((d) => ({ date: `2026-12-${d}`, open: "09:30", close: "16:00" }));
const sig = (symbol: string, o: Partial<QuietSignal> = {}): QuietSignal => ({ symbol, eventType: "earnings_beat", source: "sec_8k", direction: "bullish", confidence: 0.9, publishedAt: at("2026-12-15T10:00:00Z"), createdAt: at("2026-12-15T10:05:00Z"), decidedAt: null, decision: "pending", reason: null, score: null, ...o });
// Tonight's real situation: live from 11:20 AM IST on 15 Dec, report at 7:30 PM IST, market opens 8:00 PM IST.
const tonight: QuietInput = { since: at("2026-12-14T05:00:00Z"), liveFrom: at("2026-12-15T05:50:00Z"), now: at("2026-12-15T14:00:30Z"), cal, signals: [], newsScanned: 100, weights: new Map(), kill: { on: false, reason: "", at: "" }, breakerDay: null, pausedAt: () => false, unfilled: [] };
// The next evening: a full session lies between the two reports.
const tomorrow: QuietInput = { ...tonight, since: at("2026-12-15T14:00:36Z"), now: at("2026-12-16T14:00:30Z") };
const day2 = { publishedAt: at("2026-12-15T15:00:00Z"), createdAt: at("2026-12-15T15:02:00Z"), decidedAt: at("2026-12-15T15:10:00Z"), decision: "rejected" };
const text = (i: QuietInput) => quietText(quietFacts(i));

describe("market not open yet", () => {
  it("says so, counts the queue and names the best three", () => {
    const signals = [sig("LOW", { confidence: 0.5 }), sig("TOP", { eventType: "mna_target" }), sig("MID", { eventType: "guidance_raise" }), sig("THREE"), sig("BAD", { direction: "bearish" }), sig("OLD", { publishedAt: at("2026-12-14T15:00:00Z") })];
    expect(text({ ...tonight, signals })).toBe("No trades yet: the US market hasn't opened since the system went live; 4 good-news candidates are queued for the 8:00 PM IST open, led by TOP, MID and THREE.");
  });
  it("ignores the 14 Dec session, which ended before the system was running", () => { expect(quietFacts(tonight).market).toBe("not_open_since_live"); });
  it("handles one and none", () => {
    expect(text({ ...tonight, signals: [sig("ONE")] })).toContain("1 good-news candidate is queued for the 8:00 PM IST open: ONE.");
    expect(text(tonight)).toContain("no good-news candidates are queued.");
  });
  it("does not promise buying while a pause is on", () => { expect(text({ ...tonight, signals: [sig("ONE")], pausedAt: () => true })).toContain("They will not be bought while the hold lasts: buying was paused by the rules in force."); });
});

describe("open but nothing passed", () => {
  it("gives the rule that stopped each of the top candidates", () => {
    const signals = [sig("AAA", { ...day2, score: 0.31, reason: "Score 0.31 is below the 0.45 bar" }), sig("BBB", { ...day2, score: 0.6, reason: "Sector Energy is blocked" }), sig("CCC", { ...day2, score: 0.5, reason: "Waiting: No usable price or account value", decision: "pending", decidedAt: null }), sig("DDD", { ...day2, score: 0.2, reason: "Score 0.20 is below the 0.45 bar" }), sig("BAD", { ...day2, direction: "bearish", reason: "Bearish: we never short" })];
    expect(text({ ...tomorrow, signals })).toBe("No trades today because none of the 4 good-news candidates passed every rule. Top candidates: BBB (earnings beat), sector Energy is blocked; CCC (earnings beat), no usable price or account value; AAA (earnings beat), score 0.31 is below the 0.45 bar.");
  });
  it("reports unfilled orders instead of claiming nothing passed", () => { expect(text({ ...tomorrow, unfilled: ["AAA"] })).toBe("No trades today because the order for AAA did not fill."); });
  it("says there was no good news only when that is true", () => {
    const flat = { createdAt: day2.createdAt, decision: "rejected", reason: "Neutral: no expected price move" };
    expect(text({ ...tomorrow, signals: [sig("N", { ...flat, direction: "neutral" }), sig("B", { ...flat, direction: "bearish" })] })).toContain("none of the 2 news events assessed was good news (1 neutral, 1 bad)");
    expect(text({ ...tomorrow, signals: [sig("G", { createdAt: at("2026-12-16T13:00:00Z") })] })).toContain("no good-news candidate has been decided yet");
  });
});

describe("circuit breaker, pause and kill switch", () => {
  const signals = [sig("AAA", { ...day2, score: 0.7, reason: "Daily loss limit of 3% reached: no new entries today" })];
  it("names the daily loss limit and its day", () => {
    expect(text({ ...tomorrow, signals, breakerDay: "2026-12-15" })).toBe("No trades today because the daily loss limit was reached on 15 Dec, which stops buying for the rest of that session. Top candidates that were stopped: AAA (earnings beat), daily loss limit of 3% reached: no new entries today.");
    expect(quietFacts({ ...tomorrow, breakerDay: "2026-12-14" }).hold).toBeNull();
  });
  it("names a pause, whole session or part of it", () => {
    expect(text({ ...tomorrow, pausedAt: () => true })).toContain("because buying was paused by the rules in force.");
    expect(text({ ...tomorrow, pausedAt: (t) => t > at("2026-12-15T20:00:00Z") })).toContain("for part of the session.");
  });
  it("names the kill switch, but not one turned on after the session", () => {
    const kill = { on: true, reason: "Order-rate brake", at: "2026-12-15T16:00:00Z" };
    expect(text({ ...tomorrow, kill })).toContain("because the kill switch was on (Order-rate brake).");
    expect(quietFacts({ ...tomorrow, kill: { ...kill, at: "2026-12-16T09:00:00Z" } }).hold).toBeNull();
  });
});

describe("correction", () => {
  const prev = { at: at("2026-12-15T14:00:36Z"), body: `none of the 561 news events assessed ${WRONG_CLAIM}.` };
  // By the next evening tonight's candidates have been decided. They must still count as waiting at 7:30 PM.
  const signals = [sig("AAA", { decision: "traded", decidedAt: at("2026-12-15T14:45:00Z") }), sig("BBB", { decision: "rejected", decidedAt: at("2026-12-15T14:45:00Z") }), sig("LATE", day2)];
  it("appears once, the next day, with the number that was waiting", () => {
    expect(correctionFor(prev, { ...tomorrow, signals })).toBe("Correction: yesterday's report said no events had clear good news. In fact the market had not opened yet; 2 candidates were waiting.");
    expect(correctionFor({ ...prev, body: "No trades yet" }, { ...tomorrow, signals })).toBeNull();
    expect(correctionFor(undefined, { ...tomorrow, signals })).toBeNull();
  });
  it("is not made if the market had in fact been open", () => { expect(correctionFor({ ...prev, at: at("2026-12-15T21:30:00Z") }, { ...tomorrow, signals })).toBeNull(); });
  it("reaches the summary, the HTML and the plain text", () => {
    const f = { kind: "daily", phase: "graded", graded_end: "2026-12-18", timing_note: null, plain_changes: [], signals_scored: 0, date: "2026-12-16", as_of: "now", covers_since: "then", equity: 1e5, cash: 1e5, cash_pct: 100, last_session_pl_usd: 0, last_session_pl_pct: 0, since_start_pl_usd: 0, since_start_pl_pct: 0, spy_since_start_pct: 0, opened: [], closed: [], open_positions: [], news_scanned: 1, signals_assessed: 1, top_rejected: [], rule_changes: [], trades_completed: 0, trades_target: 20, trades_planned_by_now: 8, goal_outlook: "Expected to reach 20 on Fri 18 Dec.", running_cost_yesterday_usd: 0, model_calls_yesterday: 0, health_issues: [], dashboard: "https://example.test", quiet: quietFacts(tonight), correction: correctionFor(prev, { ...tomorrow, signals }) } as Facts;
    const r = render(f, templateProse(f));
    expect(r.text.match(/Correction:/g)).toHaveLength(1); expect(r.html.match(/Correction:/g)).toHaveLength(1);
    expect(templateProse(f)).toContain("No trades yet:"); expect(r.html).not.toContain(WRONG_CLAIM);
  });
});
