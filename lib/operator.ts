import { and, eq, gt, inArray } from "drizzle-orm";
import { market } from "./market";
import { db, rulesVersions, signals, trades } from "./db";
import { exitTimes } from "./exits";
import { currentRules, diffRules, RulesSchema, V5 } from "./rules";
import { etDate, fmtTime } from "./time";
import { finalFor } from "./window";

/** Rules added on 16 Dec. The version of the app before that cannot read a rules row that contains any of them. */
const NEW_KEYS = ["time_exit_et", "blocked_event_types", "max_price_usd", "no_trading_days", "report_time_ist", "report_extra_recipients", "stop_mode", "max_positions_per_sector", "max_sector_pct"];
const BY = "operator", LIVE = ["pending_entry", "open"] as const, TAG = "\nPlanned sale moved";
type Move = { id: string; symbol: string; from: Date; to: Date };
/** Open trades whose planned sale would move, with the last allowed time left alone. */
export async function earlyExitMoves(et: string, now = new Date()): Promise<Move[]> {
  const { cal, win } = await market(), { params } = await currentRules(now), rules = { ...params, time_exit_et: et };
  const live = await db().select().from(trades).where(and(inArray(trades.status, [...LIVE]), gt(trades.plannedExitAt, now)));
  return live.flatMap((t) => { const at = t.entryTime ?? t.createdAt, to = exitTimes(cal, at, rules, finalFor(win, etDate(at))).plannedExitAt; return to > now && +to !== +t.plannedExitAt && to <= t.plannedExitBy ? [{ id: t.id, symbol: t.symbol, from: t.plannedExitAt, to }] : []; });
}
/** One recorded rules version with its reason, then the open trades it covers. Safe to run twice. */
export async function moveExit(et: string, now = new Date()): Promise<Move[]> {
  const moves = await earlyExitMoves(et, now), { raw } = await currentRules(now), patch = { time_exit_et: et };
  RulesSchema.parse({ ...raw, ...patch });
  if (raw.time_exit_et !== et) await db().insert(rulesVersions).values({ effectiveFrom: now, createdBy: BY, patch, params: { ...raw, ...patch },
    diffSummary: `Planned sale on a trade's last planned day: ${raw.time_exit_et} → ${et} New York time. Reason: free capital for new news within the same session. ${moves.length ? `This includes the ${moves.length} positions already held (${moves.map((m) => m.symbol).join(", ")}). ` : ""}Stops, targets and the three-day limit are unchanged.` });
  for (const m of moves) {
    const [t] = await db().select().from(trades).where(eq(trades.id, m.id));
    await db().update(trades).set({ plannedExitAt: m.to, rationaleText: `${t.rationaleText.split(TAG)[0]}${TAG} to ${fmtTime(m.to)} on ${fmtTime(now)} by the pilot team, to free capital for new news within the same session.`, rationaleJson: { ...t.rationaleJson, planned_exit_moved: { from: m.from.toISOString(), to: m.to.toISOString(), at: now.toISOString() } } }).where(and(eq(trades.id, m.id), inArray(trades.status, [...LIVE])));
  }
  return moves;
}
export const V5_REASON = "After 3 defence stocks were bought together and stopped out together, and all 5 stops hit within hours of the open, add a sector cap and size stops to each stock's normal daily movement, keeping the dollar risk per trade the same.";
/** Rules version 5: sector cap and stops sized to the stock. For new purchases only: no open trade is touched. Safe to run twice. */
export async function applyV5(now = new Date()): Promise<boolean> {
  const { raw } = await currentRules(now), patch = V5;
  if (diffRules(raw, { ...raw, ...patch }).length === 0) return false;
  await db().insert(rulesVersions).values({ effectiveFrom: now, createdBy: BY, patch, params: RulesSchema.parse({ ...raw, ...patch }), diffSummary: `${V5_REASON} At most 2 stocks and 20% of the account in one sector. Stop: 1.5 times the average daily movement, between 2.5% and 6%. Target: 5/3 of the stop. About 0.21% of the account is at risk on each trade. New purchases only; positions already held keep their stops, targets and planned sales.` });
  return true;
}
/** Run before going back to the older app: takes the new rules out of every version and puts the planned sales back. */
export async function undoForRollback(): Promise<{ versions: number; trades: number }> {
  let versions = 0, n = 0;
  for (const v of await db().select().from(rulesVersions)) {
    if (!NEW_KEYS.some((k) => k in v.patch || k in v.params)) continue;
    const strip = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([k]) => !NEW_KEYS.includes(k)));
    await db().update(rulesVersions).set({ patch: strip(v.patch), params: strip(v.params), diffSummary: `${v.diffSummary} (undone when the app went back to its earlier version)` }).where(eq(rulesVersions.id, v.id)); versions++;
  }
  // The older app has no such event type.
  await db().update(signals).set({ eventType: "other" }).where(and(eq(signals.eventType, "nonbinding_agreement"), eq(signals.decision, "pending")));
  for (const t of await db().select().from(trades).where(inArray(trades.status, [...LIVE]))) {
    const from = t.rationaleJson.planned_exit_moved?.from; if (!from) continue;
    const json = { ...t.rationaleJson }; delete json.planned_exit_moved;
    await db().update(trades).set({ plannedExitAt: new Date(from), rationaleText: t.rationaleText.split(TAG)[0], rationaleJson: json }).where(eq(trades.id, t.id)); n++;
  }
  return { versions, trades: n };
}
