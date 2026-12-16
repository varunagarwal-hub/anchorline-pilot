/**
 * Rules version 6: more, smaller positions. Data only, no deploy needed. New purchases only: no open trade is touched. Safe to run twice.
 *   npx tsx scripts/operator-v6.ts --prod            shows what would change
 *   npx tsx scripts/operator-v6.ts --prod --apply    makes the change
 * To undo: add a further version with the old three values.
 */
import "./_env";
const { currentRules, diffRules, RulesSchema } = await import("../lib/rules"), { db, rulesVersions, trades } = await import("../lib/db"), { riskBudgetPct } = await import("../lib/sizing"), { desc, inArray } = await import("drizzle-orm"), { fmtTime } = await import("../lib/time");
const PATCH = { max_open_positions: 14, max_new_trades_per_day: 14, target_position_pct: 6 };
const REASON = "More, smaller positions so more well-evidenced news can be acted on within the graded window; risk per trade reduced; quality bar unchanged.";
const now = new Date(), { raw } = await currentRules(now), next = RulesSchema.parse({ ...raw, ...PATCH }), diff = diffRules(raw, next);
const held = () => db().select({ s: trades.symbol, qty: trades.qty, stop: trades.stopPrice, sale: trades.plannedExitAt, by: trades.plannedExitBy, status: trades.status }).from(trades).where(inArray(trades.status, ["open", "closing", "pending_entry"])).orderBy(trades.symbol);
const before = await held();
console.log(diff, `\nrisk per trade: ${riskBudgetPct(raw)}% -> ${riskBudgetPct(next)}%; full book ${next.max_open_positions * next.target_position_pct}% + cash floor ${next.min_cash_pct}%`);
if (next.max_open_positions * next.target_position_pct + next.min_cash_pct > 100) throw new Error("A full book would break the cash floor");
if (process.argv.includes("--apply") && diff.length) await db().insert(rulesVersions).values({ effectiveFrom: now, createdBy: "operator", patch: PATCH, params: next,
  diffSummary: `${REASON} Open positions: at most 10 → 14. New trades a day: at most 10 → 14. Usual position: 7% → 6% of the account (the 10% maximum is unchanged). About 0.18% of the account is at risk on each trade, down from 0.21%. New purchases only; positions already held keep their stops, targets and planned sales.` });
const { params } = await currentRules(new Date()), [v] = await db().select().from(rulesVersions).orderBy(desc(rulesVersions.id)).limit(1);
console.log(`latest version: ${v.id}, ${v.createdBy}, from ${v.effectiveFrom.toISOString()}\n${v.diffSummary}`);
console.log(Object.fromEntries((["max_open_positions", "max_new_trades_per_day", "target_position_pct", "max_position_pct", "min_cash_pct", "min_score", "max_positions_per_sector", "max_sector_pct", "daily_loss_circuit_breaker_pct", "max_hold_trading_days", "max_orders_per_hour", "stop_mode", "time_exit_et"] as const).map((k) => [k, params[k]])));
const after = await held();
console.log(JSON.stringify(before) === JSON.stringify(after) ? "held positions unchanged" : "HELD POSITIONS CHANGED");
console.table(after.map((t) => ({ ...t, sale: fmtTime(t.sale), by: fmtTime(t.by) })));
process.exit(0);
