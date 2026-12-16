/**
 * Rules version 5: sector cap, and stops sized to each stock. New purchases only. To undo: scripts/operator-exit.ts --prod --undo
 *   npx tsx scripts/operator-v5.ts --prod            shows what would change
 *   npx tsx scripts/operator-v5.ts --prod --apply    makes the change. Only after the new app is live.
 */
import { PROD } from "./_env";
const { applyV5, V5_REASON } = await import("../lib/operator"), { currentRules, diffRules, V5 } = await import("../lib/rules"), { db, rulesVersions } = await import("../lib/db"), { desc } = await import("drizzle-orm");
const apply = process.argv.includes("--apply"), { raw } = await currentRules(new Date());
if (apply && PROD) {
  const h = await (await fetch(`${process.env.APP_BASE_URL?.replace(/\/$/, "")}/api/health`)).json();
  if (!h.rules_features?.includes("stop_mode")) throw new Error("The live app does not know these rules yet. Deploy first.");
}
console.log(diffRules(raw, { ...raw, ...V5 }), `\n${V5_REASON}`);
console.log(apply ? `applied: ${await applyV5()}` : "nothing changed (add --apply)");
const [v] = await db().select().from(rulesVersions).orderBy(desc(rulesVersions.id)).limit(1);
console.log(`latest version: ${v.id}, ${v.createdBy}, from ${v.effectiveFrom.toISOString()}`);
process.exit(0);
