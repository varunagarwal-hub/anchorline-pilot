import { eq } from "drizzle-orm";
import { db, rulesVersions } from "../db";
import { currentRules } from "../rules";
import { getState } from "../state";
import type { TradingDay } from "../time";
import { closeOf, runWindow, type Window } from "../window";

/** After the last session nothing is bought, so collecting and reading news would only use up free quota. */
export async function runEnded(now = new Date()) {
  const [w, c] = await Promise.all([runWindow(), getState<{ cal: TradingDay[] }>("calendar")]);
  return now >= closeOf(c?.cal ?? [], w.runEnd);
}
/** Once, after the last session: pause buying for good and leave a record of why. Extending the run later needs a new end date and a resume. */
export async function pauseAfterRun(now: Date, cal: TradingDay[], w: Window): Promise<boolean> {
  if (now < closeOf(cal, w.runEnd)) return false;
  const by = `system:run-end:${w.runEnd}`, [old] = await db().select({ id: rulesVersions.id }).from(rulesVersions).where(eq(rulesVersions.createdBy, by));
  if (old) return false;
  const { raw } = await currentRules(now), patch = { trading_paused: true, pause_until: null };
  await db().insert(rulesVersions).values({ effectiveFrom: now, createdBy: by, patch, params: { ...raw, ...patch }, diffSummary: `Buying paused for good: the run ended on ${w.runEnd}` });
  return true;
}
