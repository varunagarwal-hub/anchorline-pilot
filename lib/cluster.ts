import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db, newsClusters, newsItems } from "./db";
const STOP = new Set("the a an of to in on for and or with by at from as is are its it after inc corp co ltd plc company shares stock announces announced says".split(" "));
export const tokens = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9%$. ]/g, " ").split(/\s+/).map((t) => t.replace(/^\.+|\.+$/g, "")).filter((t) => t.length > 1 && !STOP.has(t)));
export function jaccard(a: string, b: string) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  const n = [...A].filter((x) => B.has(x)).length;
  return n / (A.size + B.size - n);
}
/** Same stock, within 6 hours, similar headline (or same filing) = one event, so one event can never be traded twice. */
export async function assignCluster(item: { id: number; headline: string; publishedAt: Date; accession?: string }, symbol: string) {
  const near = await db().select().from(newsClusters).where(and(eq(newsClusters.primarySymbol, symbol), gte(newsClusters.firstSeenAt, new Date(item.publishedAt.getTime() - 6 * 3600e3)))).orderBy(desc(newsClusters.firstSeenAt)).limit(40);
  const match = near.find((c) => Math.abs(+c.firstSeenAt - +item.publishedAt) <= 6 * 3600e3 && ((item.accession && c.eventKey === item.accession) || jaccard(c.eventKey, item.headline) >= 0.5));
  if (match) {
    await db().update(newsClusters).set({ itemIds: sql`array_append(${newsClusters.itemIds}, ${item.id})` }).where(and(eq(newsClusters.id, match.id), sql`not (${item.id} = any(${newsClusters.itemIds}))`));
    await db().update(newsItems).set({ clusterId: match.id, status: match.status === "classified" ? "classified" : "pending" }).where(eq(newsItems.id, item.id));
    return { id: match.id, isNew: false };
  }
  const [c] = await db().insert(newsClusters).values({ primarySymbol: symbol, eventKey: item.accession ?? item.headline, firstSeenAt: item.publishedAt, itemIds: [item.id] }).returning({ id: newsClusters.id });
  await db().update(newsItems).set({ clusterId: c.id }).where(eq(newsItems.id, item.id));
  return { id: c.id, isNew: true };
}
