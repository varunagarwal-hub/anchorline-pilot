/** Looks up the sector of every tradable stock that has none yet (SEC industry codes). Only fills blanks in the stock list; trades are not touched. Safe to run again. */
import "./_env";
const { assetCache, db } = await import("../lib/db"), { eq, isNull } = await import("drizzle-orm"), { fetchSector } = await import("../lib/sources");
const todo = await db().select({ s: assetCache.symbol }).from(assetCache).where(isNull(assetCache.sector));
console.log(`${todo.length} stocks without a sector`);
let found = 0; const left: string[] = [];
for (const { s } of todo) {
  const sector = await fetchSector(s).catch(() => null);
  if (sector) { await db().update(assetCache).set({ sector }).where(eq(assetCache.symbol, s)); found++; } else left.push(s);
  await new Promise((r) => setTimeout(r, 200)); // the SEC allows 10 requests a second
}
console.log(`filled ${found}. Still unknown (${left.length}): ${left.join(" ")}`);
process.exit(0);
