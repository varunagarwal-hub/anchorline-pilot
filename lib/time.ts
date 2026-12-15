import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export const ET = "America/New_York";
export const IST = "Asia/Kolkata";
export type TradingDay = { date: string; open: string; close: string };

export const etDate = (d: Date) => formatInTimeZone(d, ET, "yyyy-MM-dd");
export const istDate = (d: Date) => formatInTimeZone(d, IST, "yyyy-MM-dd");
export const etTime = (d: Date) => formatInTimeZone(d, ET, "HH:mm");
export const etToUtc = (date: string, hhmm: string) => fromZonedTime(`${date}T${hhmm}:00`, ET);
export const istToUtc = (date: string, hhmm: string) => fromZonedTime(`${date}T${hhmm}:00`, IST);
export const istMidnight = (d: Date) => fromZonedTime(`${istDate(d)}T00:00:00`, IST);
/** "15 Dec, 8:10 PM IST (9:40 AM ET)" */
export const fmtTime = (d: Date) => `${formatInTimeZone(d, IST, "d MMM, h:mm a")} IST (${formatInTimeZone(d, ET, istDate(d) === etDate(d) ? "h:mm a" : "d MMM h:mm a")} ET)`;
export const fmtIst = (d: Date) => `${formatInTimeZone(d, IST, "d MMM, h:mm a")} IST`;

export const findDay = (cal: TradingDay[], date: string) => cal.find((d) => d.date === date);
const minus = (hhmm: string, min: number) => { const [h, m] = hhmm.split(":").map(Number); const t = h * 60 + m - min; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
/** A configured ET time on a day, never later than this many minutes before that day's real close. Sales use 15, purchases 30. */
export function timeOnDay(day: TradingDay, hhmm: string, beforeClose = 15): Date {
  const latest = minus(day.close, beforeClose);
  return etToUtc(day.date, hhmm < latest ? hhmm : latest);
}
/** The last trading day on or before a date, so an end date that falls on a holiday still ends on a session. */
export function lastTradingDay(cal: TradingDay[], end: string): TradingDay {
  const d = cal.filter((x) => x.date <= end).at(-1);
  if (!d) throw new Error(`No trading day on or before ${end}`);
  return d;
}
/** Entry day counts as trading day 1. Uses the broker calendar, so weekends and holidays never count. */
export function nthTradingDay(cal: TradingDay[], entryDate: string, n: number): TradingDay {
  const i = cal.findIndex((d) => d.date >= entryDate);
  const day = i < 0 ? undefined : cal[i + n - 1];
  if (!day) throw new Error(`Calendar does not reach trading day ${n} from ${entryDate}`);
  return day;
}
export function tradingDaysHeld(cal: TradingDay[], entryDate: string, nowDate: string) {
  return cal.filter((d) => d.date >= entryDate && d.date <= nowDate).length;
}
export const pilotDays = (cal: TradingDay[], start: string, end: string) => cal.filter((d) => d.date >= start && d.date <= end);
