import { count, eq } from "drizzle-orm";
import { db, families, rulesVersions, sourceStats, sourceStatsHistory } from "./db";
import { DEFAULT_RULES } from "./rules";
import { weightOf } from "./score";
import { FAMILIES, NAV_START, SOURCE_PRIORS } from "./seed-data";
import { etToUtc } from "./time";
import { env } from "./env";
/** Safe to run again: never overwrites anything already learned or changed. */
export async function seed() {
  const start = etToUtc(env().PILOT_START_DATE, "00:00");
  await db().insert(families).values(FAMILIES.map(([slug, displayName, usd]) => ({ slug, displayName, contributionUsd: usd, units: usd / NAV_START, joinedAt: start }))).onConflictDoNothing();
  const [r] = await db().select({ n: count() }).from(rulesVersions).where(eq(rulesVersions.createdBy, "seed"));
  if (!r.n) await db().insert(rulesVersions).values({ effectiveFrom: start, createdBy: "seed", patch: {}, params: DEFAULT_RULES, diffSummary: "Starting rules agreed with the client" });
  for (const [key, [alpha, beta]] of Object.entries(SOURCE_PRIORS)) {
    const [n] = await db().insert(sourceStats).values({ key, alpha, beta, weight: weightOf(alpha, beta) }).onConflictDoNothing().returning();
    if (n) await db().insert(sourceStatsHistory).values({ key, alpha, beta, weight: weightOf(alpha, beta), at: start });
  }
}
