/**
 * Rules version 8: hold one session longer. Data only, no deploy needed. New purchases only: no open trade is touched. Safe to run twice.
 *   npx tsx scripts/operator-v8.ts --prod            shows what would change
 *   npx tsx scripts/operator-v8.ts --prod --apply    makes the change
 * To undo: add a further version with planned_hold_trading_days 2.
 */
import "./_env";
const { currentRules, diffRules, RulesSchema } = await import("../lib/rules"), { db, rulesVersions, trades } = await import("../lib/db"), { riskBudgetPct } = await import("../lib/sizing"), { desc, inArray } = await import("drizzle-orm"), { fmtTime } = await import("../lib/time");
const PATCH = { planned_hold_trading_days: 3 };
const REASON = "Give each trade one more session to work. Replaying the actual trades and all scored signals from 15 to 22 December on real prices, selling on day 3 did better than day 2 in absolute terms.";
const now = new Date(), { raw } = await currentRules(now), next = RulesSchema.parse({ ...raw, ...PATCH }), diff = diffRules(raw, next);
const held = () => db().select({ s: trades.symbol, qty: trades.qty, stop: trades.stopPrice, sale: trades.plannedExitAt, by: trades.plannedExitBy, status: trades.status }).from(trades).where(inArray(trades.status, ["open", "closing", "pending_entry"])).orderBy(trades.symbol);
const before = await held();
console.log(diff, `\nrisk per trade: ${riskBudgetPct(raw)}% -> ${riskBudgetPct(next)}%; full book ${next.max_open_positions * next.target_position_pct}% + cash floor ${next.min_cash_pct}%`);
if (next.max_open_positions * next.target_position_pct + next.min_cash_pct > 100) throw new Error("A full book would break the cash floor");
if (process.argv.includes("--apply") && diff.length) await db().insert(rulesVersions).values({ effectiveFrom: now, createdBy: "operator", patch: PATCH, params: next,
  diffSummary: `${REASON} Planned sale: 10:30 AM New York time on trading day 2 → day 3. The 3-day maximum, stops, targets, position size and score bar are unchanged. New purchases only.` });
const { params } = await currentRules(new Date()), [v] = await db().select().from(rulesVersions).orderBy(desc(rulesVersions.id)).limit(1);
console.log(`latest version: ${v.id}, ${v.createdBy}, from ${v.effectiveFrom.toISOString()}\n${v.diffSummary}`);
console.log(Object.fromEntries((["max_open_positions", "max_new_trades_per_day", "target_position_pct", "max_position_pct", "min_cash_pct", "min_score", "max_positions_per_sector", "max_sector_pct", "daily_loss_circuit_breaker_pct", "max_hold_trading_days", "max_orders_per_hour", "stop_mode", "time_exit_et", "planned_hold_trading_days"] as const).map((k) => [k, params[k]])));
const after = await held();
console.log(JSON.stringify(before) === JSON.stringify(after) ? "held positions unchanged" : "HELD POSITIONS CHANGED");
console.table(after.map((t) => ({ ...t, sale: fmtTime(t.sale), by: fmtTime(t.by) })));
process.exit(0);
