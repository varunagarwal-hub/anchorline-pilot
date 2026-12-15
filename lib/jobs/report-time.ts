import { etToUtc, fmtTime, istToUtc, type TradingDay } from "../time";
export const BEFORE_OPEN_MS = 10 * 60e3;
/** When the report for a trading day goes out: the chosen India time, but never later than 10 minutes before the market opens. */
export function reportDue(day: TradingDay, istTime: string): { at: Date; moved: boolean } {
  const want = istToUtc(day.date, istTime), last = new Date(+etToUtc(day.date, day.open) - BEFORE_OPEN_MS);
  return want <= last ? { at: want, moved: false } : { at: last, moved: true };
}
export const movedWhy = (istTime: string, at: Date) => `You asked for ${istTime} India time, but the US market opens before that. The report goes out 10 minutes before the open, at ${fmtTime(at)}, so you can read it before any trading.`;
export function reportPlan(istTime: string, cal: TradingDay[], now: Date, sent: string[] = []) {
  const next = cal.map((d) => ({ d, ...reportDue(d, istTime) })).find((x) => etToUtc(x.d.date, x.d.open) > now && !sent.includes(x.d.date));
  if (!next) return { at: null, note: `The daily report time is now ${istTime} India time.` };
  if (next.at <= now) return { at: now, note: "That time has passed for today and today's report has not gone out yet, so it will be sent within 15 minutes." };
  return { at: next.at, note: next.moved ? movedWhy(istTime, next.at) : `The next report goes out at ${fmtTime(next.at)}.` };
}
