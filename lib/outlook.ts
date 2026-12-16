import { formatInTimeZone } from "date-fns-tz";
import type { Rules } from "./rules";
import { etDate, etToUtc, pilotDays, type TradingDay } from "./time";
import type { Window } from "./window";

type T = { status: string; createdAt: Date; plannedExitAt: Date };
export type Outlook = { completed: number; goal: number; perSession: number | null; reached: boolean; date: string | null; forecast: string; text: string };
const LIVE = ["pending_entry", "open", "closing"];
const day = (d: string) => formatInTimeZone(etToUtc(d, "12:00"), "America/New_York", "EEE d MMM");
/**
 * When the goal of completed trades is likely to be reached, from records only: trades already held finish on their planned day,
 * and each coming session is assumed to start as many trades as an average session of the window has so far. Never used to decide a trade.
 */
export function outlook(all: T[], cal: TradingDay[], w: Window, r: Pick<Rules, "max_open_positions" | "max_new_trades_per_day" | "planned_hold_trading_days">, now: Date, goal = 20): Outlook {
  const days = pilotDays(cal, w.start, w.gradedEnd), over = (d: TradingDay) => etToUtc(d.date, d.close) <= now, past = days.filter(over), left = days.filter((d) => !over(d));
  const ts = all.filter((t) => etDate(t.createdAt) >= w.start && etDate(t.createdAt) <= w.gradedEnd && [...LIVE, "closed"].includes(t.status));
  const completed = ts.filter((t) => t.status === "closed").length, live = ts.filter((t) => LIVE.includes(t.status)), today = etDate(now), end = day(w.gradedEnd), so = `${completed} of ${goal} completed so far.`;
  const out = (o: Partial<Outlook>, text: string): Outlook => ({ completed, goal, perSession: null, reached: false, date: null, ...o, forecast: text, text: `${so} ${text}` });
  if (completed >= goal) return out({ reached: true }, "The goal is reached.");
  if (!left.length) return out({}, "The graded window has ended.");
  if (!past.length) return out({}, "An expected date will appear after the first session.");
  const per = ts.filter((t) => etDate(t.createdAt) <= past.at(-1)!.date).length / past.length, startedToday = ts.filter((t) => etDate(t.createdAt) === today).length;
  const rate = `${Math.round(per * 10) / 10} new trades a session so far`, buys: number[] = [];
  let done = completed, open = live.length;
  for (const [i, d] of left.entries()) {
    const last = i === left.length - 1, sold = live.filter((t) => { const x = etDate(t.plannedExitAt); return last || x <= d.date ? i === 0 || x > left[i - 1].date : false; }).length + (buys[i - (r.planned_hold_trading_days - 1)] ?? 0);
    done += sold; open -= sold;
    if (done >= goal - 1e-9) return out({ perSession: per, date: d.date }, `Expected to reach ${goal} on ${day(d.date)}, at ${rate}.`);
    buys.push(Math.max(0, Math.min(per, r.max_new_trades_per_day, r.max_open_positions - open) - (d.date === today ? startedToday : 0))); open += buys[i];
  }
  return out({ perSession: per }, `At ${rate}, ${goal} would not be reached by ${end}, when the graded window ends.`);
}
