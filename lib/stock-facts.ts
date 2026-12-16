/** Facts about one stock that the risk check needs: its sector and how much it normally moves in a day. */
import { eq } from "drizzle-orm";
import { broker } from "./broker";
import { assetCache, db } from "./db";
import { atrPct } from "./sizing";
import { fetchSector } from "./sources";
import { getState, setState } from "./state";
import { withTimeout } from "./util";

/** SEC lookups sometimes fail, so a missing sector is asked for again at the moment it matters. */
export async function sectorOf(symbol: string): Promise<string | null> {
  const [a] = await db().select({ s: assetCache.sector }).from(assetCache).where(eq(assetCache.symbol, symbol));
  if (a?.s) return a.s;
  const s = await withTimeout(fetchSector(symbol), 8000).catch(() => null);
  if (s && a) await db().update(assetCache).set({ sector: s }).where(eq(assetCache.symbol, symbol));
  return s;
}
type AtrDay = { day: string; values: Record<string, number> };
/** Worked out once per stock per day. A failed lookup is not stored, so the next run tries again. */
export async function todaysAtr(symbol: string, day: string): Promise<number | null> {
  const c = await getState<AtrDay>("atr"), values = c?.day === day ? c.values : {};
  if (values[symbol] != null) return values[symbol];
  const v = await broker().dailyBars(symbol).then(atrPct).catch(() => null);
  if (v != null) await setState("atr", { day, values: { ...values, [symbol]: v } } satisfies AtrDay);
  return v;
}
