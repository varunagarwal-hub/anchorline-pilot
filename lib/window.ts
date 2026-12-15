import { z } from "zod";
import { env } from "./env";
import { getState, setState } from "./state";
import { etToUtc, type TradingDay } from "./time";

/** Two periods: the graded window (14-18 Dec) and the longer run that keeps the pilot alive for review. */
export type Window = { start: string; gradedEnd: string; runEnd: string };
const Stored = z.object({ start: z.iso.date(), gradedEnd: z.iso.date(), runEnd: z.iso.date() }).partial();
const valid = (w: Window) => w.start <= w.gradedEnd && w.gradedEnd <= w.runEnd;
/** The database wins over the environment, so dates can change without a redeploy. A bad stored value is ignored. */
export async function runWindow(): Promise<Window> {
  const e = env(), base: Window = { start: e.PILOT_START_DATE, gradedEnd: e.PILOT_END_DATE, runEnd: e.RUN_END_DATE > e.PILOT_END_DATE ? e.RUN_END_DATE : e.PILOT_END_DATE };
  const s = Stored.safeParse((await getState("run_window")) ?? {}), w = s.success ? { ...base, ...s.data } : base;
  return valid(w) ? w : base;
}
export async function setRunWindow(w: Window) { if (!valid(Stored.required().parse(w))) throw new Error("Dates must be in order: start, graded end, run end"); await setState("run_window", w); }

/** The last day that applies to something happening on this date. Both periods end flat, so nothing is carried from one into the other. */
export const finalFor = (w: Window, date: string) => (date <= w.gradedEnd ? w.gradedEnd : w.runEnd);
export const inGraded = (w: Window, date: string) => date >= w.start && date <= w.gradedEnd;
/** When the last session on or before this date closes. */
export function closeOf(cal: TradingDay[], date: string): Date {
  const d = cal.filter((x) => x.date <= date).at(-1);
  return d ? etToUtc(d.date, d.close) : etToUtc(date, "16:00");
}
export type Phase = "graded" | "extended" | "ended";
export const phaseAt = (w: Window, cal: TradingDay[], now: Date): Phase => (now < closeOf(cal, w.gradedEnd) ? "graded" : now < closeOf(cal, w.runEnd) ? "extended" : "ended");
