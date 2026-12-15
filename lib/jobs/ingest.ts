import { and, eq, inArray, isNull } from "drizzle-orm";
import { assetCache, db, newsItems } from "../db";
import { broker } from "../broker";
import { missingEnv } from "../env";
import { assignCluster } from "../cluster";
import { fetch8k, fetchAlpacaNews, fetchRss, fetchSector, filingSnippet, RSS_FEEDS, type RawItem } from "../sources";
import { getState, setState } from "../state";
import { isListingUrl } from "../source-quality";
import { errMsg, sha } from "../util";
import { runEnded } from "./end";

const ETF = /\b(ETF|ETN|iShares|ProShares|SPDR|Direxion|WisdomTree|Index Fund|Grayscale|Trust Units|\dX (?:Long|Short|Bull|Bear))\b/i;
export type Universe = { ok: true; asset: typeof assetCache.$inferSelect } | { ok: false; reason: string };
export async function universe(symbol: string): Promise<Universe> {
  if (!/^[A-Z]{1,5}(\.[A-Z])?$/.test(symbol)) return { ok: false, reason: "not a US-listed stock symbol" };
  let [a] = await db().select().from(assetCache).where(eq(assetCache.symbol, symbol));
  if (!a || Date.now() - +a.updatedAt > 20 * 3600e3) {
    const x = await broker().asset(symbol);
    const good = !!x && x.tradable && x.class === "us_equity";
    const stats = good ? await broker().dailyStats(symbol) : null;
    const liquid = stats && stats.last >= 5 && stats.avgDollarVolume >= 20e6;
    const row = { symbol, name: x?.name ?? null, exchange: x?.exchange ?? null, tradable: good, lastPrice: stats?.last ?? null, avgDollarVolume: stats?.avgDollarVolume ?? null, updatedAt: new Date(),
      sector: a?.sector ?? (liquid ? await fetchSector(symbol).catch(() => null) : null) };
    [a] = await db().insert(assetCache).values(row).onConflictDoUpdate({ target: assetCache.symbol, set: row }).returning();
  }
  if (!a.tradable) return { ok: false, reason: "not tradable at the broker" };
  if (!["NASDAQ", "NYSE", "ARCA"].includes(a.exchange ?? "")) return { ok: false, reason: `exchange ${a.exchange} not followed` };
  if (a.exchange === "ARCA" || ETF.test(a.name ?? "")) return { ok: false, reason: "fund or ETF, not a company" };
  if (a.lastPrice == null || a.avgDollarVolume == null) return { ok: false, reason: "no price history" };
  if (a.lastPrice < 5) return { ok: false, reason: "price under $5" };
  if (a.avgDollarVolume < 20e6) return { ok: false, reason: "trades under $20M a day" };
  return { ok: true, asset: a };
}

export async function ingest() {
  if (await runEnded()) return { skipped: "the run has ended" };
  const now = new Date(), deadline = Date.now() + 42_000, errors: Record<string, string> = {}, fetched: Record<string, number> = {};
  const since = new Date((await getState<string>("alpaca_news_cursor")) ?? now.getTime() - 18 * 3600e3);
  const jobs: [string, () => Promise<RawItem[]>][] = [["alpaca_benzinga", () => fetchAlpacaNews(since)], ["sec_8k", fetch8k], ...RSS_FEEDS.map(([s, u]) => [s, () => fetchRss(s, u)] as [string, () => Promise<RawItem[]>])];
  // Sources are independent: one being down never stops the others.
  const results = await Promise.allSettled(jobs.map(([, f]) => f()));
  const items: RawItem[] = [];
  results.forEach((r, i) => { if (r.status === "fulfilled") { items.push(...r.value); fetched[jobs[i][0]] = (fetched[jobs[i][0]] ?? 0) + r.value.length; } else errors[jobs[i][0]] = errMsg(r.reason); });
  if (results.every((r) => r.status === "rejected")) throw new Error("Every news source failed: " + JSON.stringify(errors));

  const recent = items.filter((i) => i.headline && !isNaN(+i.publishedAt) && now.getTime() - +i.publishedAt < 24 * 3600e3).sort((a, b) => +a.publishedAt - +b.publishedAt);
  const unique = [...new Map(recent.map((i) => [i.url, i])).values()];
  let inserted = 0;
  for (let k = 0; k < unique.length; k += 100) {
    const rows = await db().insert(newsItems).values(unique.slice(k, k + 100).map((i) => ({ source: i.source, sourceSubtype: i.accession ? `${i.sourceSubtype}|${i.accession}` : i.sourceSubtype, url: i.url, headline: i.headline.slice(0, 500), snippet: i.snippet.slice(0, 1500), symbols: i.symbols.slice(0, 10), publishedAt: i.publishedAt, contentHash: sha(`${i.source}|${i.headline.toLowerCase()}|${i.symbols.join()}`) }))).onConflictDoNothing({ target: newsItems.url }).returning({ id: newsItems.id });
    inserted += rows.length;
  }
  const bz = items.filter((i) => i.source === "alpaca_benzinga");
  if (bz.length) await setState("alpaca_news_cursor", new Date(Math.max(...bz.map((i) => +i.publishedAt))).toISOString());

  // Triage works off the table, so anything cut short by the time limit is picked up by the next run.
  const todo = await db().select().from(newsItems).where(and(eq(newsItems.status, "pending"), isNull(newsItems.clusterId))).orderBy(newsItems.publishedAt).limit(250);
  let clustered = 0, skipped = 0, left = todo.length, filings = 0;
  const skip = async (id: number, reason: string) => { skipped++; await db().update(newsItems).set({ status: "skipped", skipReason: reason }).where(eq(newsItems.id, id)); };
  const triage = async (it: (typeof todo)[number]) => {
    if (Date.now() > deadline) return;
    try {
      if (now.getTime() - +it.publishedAt > 18 * 3600e3) return await skip(it.id, "older than 18 hours");
      if (isListingUrl(it.url)) return await skip(it.id, "the link is a listing page, not a story");
      if (!it.symbols.length) return await skip(it.id, it.source === "fed" ? "macro news: no single stock to trade" : "no explicit stock ticker");
      if (it.symbols.length > 3) return await skip(it.id, `round-up covering ${it.symbols.length} stocks`);
      const dup = await db().select({ id: newsItems.id }).from(newsItems).where(and(eq(newsItems.contentHash, it.contentHash), inArray(newsItems.status, ["pending", "classified", "queued_retry"]))).limit(2);
      if (dup.some((d) => d.id < it.id)) return await skip(it.id, "duplicate story");
      const reasons: string[] = [];
      let used = false;
      for (const s of it.symbols.slice(0, 2)) {
        const u = await universe(s);
        if (!u.ok) { reasons.push(`${s}: ${u.reason}`); continue; }
        const accession = it.sourceSubtype?.split("|")[1];
        if (accession && !it.snippet && filings < 12) { filings++; const sn = await filingSnippet(it.url).catch(() => ""); if (sn) await db().update(newsItems).set({ snippet: sn }).where(eq(newsItems.id, it.id)); }
        await assignCluster({ id: it.id, headline: it.headline, publishedAt: it.publishedAt, accession }, s);
        used = true;
      }
      if (used) clustered++; else await skip(it.id, reasons.join("; "));
    } catch (e) { errors.triage = errMsg(e); } finally { left--; }
  };
  // One symbol's items must be clustered in order, so parallelise by first symbol.
  const groups = [...Map.groupBy(todo, (t) => t.symbols[0] ?? "").values()];
  await Promise.all(Array.from({ length: 5 }, async () => { for (let g = groups.pop(); g; g = groups.pop()) for (const it of g) await triage(it); }));
  return { fetched, inserted, clustered, skipped_items: skipped, carried_over: left, errors, ...(missingEnv("alpaca").length ? { warning: "Alpaca keys missing" } : {}) };
}
