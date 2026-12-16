import { formatInTimeZone } from "date-fns-tz";
import { ET } from "./time";
/**
 * The one definition of the schedule, in New York time. scripts/cron-setup.ts creates these entries at cron-job.org and the Costs page forecasts from them.
 *   Market hours  (9:30-16:00 ET, 8:00 PM-2:30 AM IST): everything at full speed.
 *   Before the open (7:00-9:30 ET, 5:30-8:00 PM IST):   news is read every 10 minutes, so the report and the first decisions are up to date.
 *   Quiet hours   (nights and weekends):                 jobs share the same few minutes, so the database can sleep in between.
 * The first eight entries keep the job order of the earlier schedule, so cron-setup.ts updates those entries instead of adding new ones.
 */
export type Cron = { job: string; part: string; hours: number[]; wdays: number[]; minutes: number[] };
const every = (n: number, from = 0) => Array.from({ length: 60 / n }, (_, i) => i * n + from), range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const WD = [1, 2, 3, 4, 5], WE = [0, 6], ALL = [0, ...WD, 6], after930 = (m: number) => m >= 30, NIGHT = [...range(0, 6), ...range(16, 23)], DAY = range(7, 15), RUSH = range(10, 15);
const quiet = (job: string, minutes: number[]): Cron[] => [{ job, part: "nights", hours: NIGHT, wdays: ALL, minutes }, { job, part: "weekend days", hours: DAY, wdays: WE, minutes }];
const manage = every(5, 1), decide = every(10, 4), snap = every(15, 8), classify = every(5, 2);
export const CRONS: Cron[] = [
  { job: "ingest", part: "before the open and market hours", hours: DAY, wdays: WD, minutes: every(10) },
  { job: "classify", part: "market hours", hours: RUSH, wdays: WD, minutes: classify },
  { job: "decide", part: "market hours", hours: RUSH, wdays: WD, minutes: decide },
  { job: "manage", part: "market hours", hours: RUSH, wdays: WD, minutes: manage },
  { job: "inbox", part: "before the open and market hours", hours: DAY, wdays: WD, minutes: [3, 11, 18, 26, 33, 41, 48, 56] },
  { job: "snapshot", part: "market hours", hours: RUSH, wdays: WD, minutes: snap },
  { job: "learn", part: "before the open and market hours", hours: DAY, wdays: WD, minutes: [19] },
  { job: "report", part: "all week; sends each report and summary once, when it is due", hours: range(0, 23), wdays: ALL, minutes: every(15) },
  // The session opens at half past nine, so that hour has its own entries.
  { job: "classify", part: "before the open", hours: [7, 8], wdays: WD, minutes: every(10, 2) },
  { job: "classify", part: "the opening hour", hours: [9], wdays: WD, minutes: [2, 12, 22, ...classify.filter(after930)] },
  { job: "decide", part: "the opening hour", hours: [9], wdays: WD, minutes: decide.filter(after930) },
  { job: "manage", part: "the opening hour", hours: [9], wdays: WD, minutes: manage.filter(after930) },
  // A stop that fills in the last minutes is recorded the same night. Nothing is sold after the close.
  { job: "manage", part: "once, 5 minutes after the close", hours: [16], wdays: WD, minutes: [5] },
  { job: "snapshot", part: "the opening hour", hours: [9], wdays: WD, minutes: snap.filter(after930) },
  { job: "snapshot", part: "before the open", hours: [7, 8], wdays: WD, minutes: [1] },
  ...quiet("ingest", [0, 30]), ...quiet("classify", [2, 32]), ...quiet("inbox", every(15)), ...quiet("snapshot", [1]), ...quiet("learn", [1]),
];
const runsOn = (wd: number) => CRONS.filter((c) => c.wdays.includes(wd)).reduce((s, c) => s + c.minutes.length * c.hours.length, 0);
export const RUNS = { weekday: runsOn(1), weekend: runsOn(6) };

/** Days the New York exchange is closed during the run. Cron entries only know weekdays. */
export const HOLIDAYS = ["2026-12-25", "2027-01-01"];
export const isTradingDay = (etDay: string) => ![0, 6].includes(new Date(`${etDay}T12:00:00Z`).getUTCDay()) && !HOLIDAYS.includes(etDay);
/** On a market holiday the weekday entries still fire, so jobs thin themselves out to the quiet pace. Decided from the clock alone: asking the database would wake it. */
export function resting(job: string, now = new Date()): boolean {
  const day = formatInTimeZone(now, ET, "yyyy-MM-dd"), h = Number(formatInTimeZone(now, ET, "H")), m = now.getUTCMinutes();
  if (!HOLIDAYS.includes(day)) return false;
  if (job === "decide" || job === "manage") return true;
  if (!DAY.includes(h)) return false;
  return job === "ingest" || job === "classify" ? m % 30 >= 5 : job === "inbox" || job === "report" ? m % 15 >= 5 : job === "snapshot" ? m >= 15 : false;
}

/** Minutes the database is awake on one day: it sleeps five minutes after the last query. Worked out from the same entries that run. */
export function awakeHours(etDay: string, sleepAfter = 5): number {
  const trading = isTradingDay(etDay), wd = new Date(`${etDay}T12:00:00Z`).getUTCDay(), weekend = wd === 0 || wd === 6 || !trading, on = new Set<number>();
  for (const c of CRONS) if (c.wdays.includes(weekend ? 6 : wd)) for (const h of c.hours) for (const m of c.minutes) for (let k = 0; k <= sleepAfter; k++) on.add(h * 60 + m + k);
  return on.size / 60;
}
export const runsOnDay = (etDay: string) => (isTradingDay(etDay) ? RUNS.weekday : RUNS.weekend);
