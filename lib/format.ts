/** Every number and date shown on the pages is formatted here. Negative numbers use a true minus sign. */
import { formatInTimeZone } from "date-fns-tz";
import { ET, etDate, IST, istDate } from "./time";
const M = "−";
const nf = (d: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
/** Rounds first, so a tiny loss never prints as minus zero. */
const sgn = (n: number, d: number) => { const r = Number(n.toFixed(d)); return r > 0 ? 1 : r < 0 ? -1 : 0; };
export const num = (n: number, d = 0) => (sgn(n, d) < 0 ? M : "") + nf(d).format(Math.abs(n));
export const usd = (n: number, d = 2) => `${sgn(n, d) < 0 ? M : ""}$${nf(d).format(Math.abs(n))}`;
export const signedUsd = (n: number, d = 2) => `${["", "+", M].at(sgn(n, d))}$${nf(d).format(Math.abs(n))}`;
export const pct = (n: number, d = 1) => `${num(n, d)}%`;
export const signedPct = (n: number, d = 2) => `${["", "+", M].at(sgn(n, d))}${nf(d).format(Math.abs(n))}%`;
export const direction = sgn;
/** "15 Dec, 8:10 PM IST (9:40 AM ET)" */
export const when = (d: Date) => `${formatInTimeZone(d, IST, "d MMM, h:mm a")} IST (${formatInTimeZone(d, ET, istDate(d) === etDate(d) ? "h:mm a" : "d MMM h:mm a")} ET)`;
export const whenShort = (d: Date) => formatInTimeZone(d, IST, "d MMM, h:mm a");
export const clockIst = (d: Date) => formatInTimeZone(d, IST, "h:mm a");
export const clockEt = (d: Date) => formatInTimeZone(d, ET, "h:mm a");
export const dayName = (d: string) => formatInTimeZone(new Date(`${d}T12:00:00Z`), "UTC", "EEE d MMM");
export function ago(ms: number) {
  const m = Math.max(0, Math.round(ms / 60e3));
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
}
