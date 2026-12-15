import "./_env";
import { count } from "drizzle-orm";
import { seed } from "../lib/seed";
import { db, families, rulesVersions, sourceStats } from "../lib/db";
await seed();
for (const [n, t] of [["families", families], ["rules_versions", rulesVersions], ["source_stats", sourceStats]] as const) console.log(n, (await db().select({ c: count() }).from(t))[0].c);
