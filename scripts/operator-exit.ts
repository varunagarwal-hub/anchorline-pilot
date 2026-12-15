/**
 * Moves the planned sale to 10:30 New York time, for new trades and the ones already held, as one recorded rules version.
 *   npx tsx scripts/operator-exit.ts --prod            shows what would change
 *   npx tsx scripts/operator-exit.ts --prod --apply    makes the change. Only after the new app is live.
 *   npx tsx scripts/operator-exit.ts --prod --undo     run before rolling the app back
 */
import { PROD } from "./_env";
const { earlyExitMoves, moveExit, undoForRollback } = await import("../lib/operator"), { fmtTime } = await import("../lib/time"), ET = "10:30";
const has = (f: string) => process.argv.includes(f);
if (has("--undo")) console.log("undone:", await undoForRollback());
else {
  if (has("--apply") && PROD) {
    const h = await (await fetch(`${process.env.APP_BASE_URL?.replace(/\/$/, "")}/api/health`)).json();
    if (!h.rules_features?.includes("time_exit_et")) throw new Error("The live app does not know this rule yet. Deploy first.");
  }
  const m = has("--apply") ? await moveExit(ET) : await earlyExitMoves(ET);
  console.log(has("--apply") ? "changed:" : "would change (add --apply to do it):");
  for (const x of m) console.log(`  ${x.symbol.padEnd(6)} ${fmtTime(x.from)}  ->  ${fmtTime(x.to)}`);
  console.log(`${m.length} open trades`);
}
process.exit(0);
