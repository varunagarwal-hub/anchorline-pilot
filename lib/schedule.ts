import { formatInTimeZone } from "date-fns-tz";
import { env } from "./env";
import { ET } from "./time";
/** Scheduled calls on a weekday, from scripts/cron-schedule.ts. A test keeps the two in step. */
export const CRON_RUNS = 902;
const SLEEPY = new Set(["ingest", "classify", "inbox", "learn", "report"]);
/**
 * After the graded week, outside US hours, jobs only run in the first five minutes of each quarter hour. The database then sleeps in between, which keeps it inside
 * Neon's free monthly hours. Decided from the clock and the environment alone: asking the database would wake it.
 */
export function resting(job: string, now = new Date()): boolean {
  const day = formatInTimeZone(now, ET, "yyyy-MM-dd"), hm = formatInTimeZone(now, ET, "HH:mm"), wd = formatInTimeZone(now, ET, "i");
  if (!SLEEPY.has(job) || day <= env().PILOT_END_DATE || (wd < "6" && hm >= "07:30" && hm < "17:00")) return false;
  return now.getUTCMinutes() % 15 >= 5;
}
