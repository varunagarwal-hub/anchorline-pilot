import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";
import { assetCache, db, newsClusters, newsItems, signals } from "../db";
import { broker } from "../broker";
import { env } from "../env";
import { BudgetError, callLLM } from "../llm";
import { CLASSIFY_RESPONSE, CLASSIFY_SYSTEM, CLASSIFY_VERSION, classifyInput, ClassifySchema, looksInjected, quoteIsVerbatim, type Classified, type ClassifyItem } from "../prompts";
import { guardEvent, hypeGuard } from "../sizing";
import { bestStory } from "../source-quality";
import { errMsg } from "../util";
import { runEnded } from "./end";

export const runClassifier = (items: ClassifyItem[], cache = true) => callLLM({ purpose: "classify_news", promptVersion: CLASSIFY_VERSION, system: CLASSIFY_SYSTEM, input: classifyInput(items), schema: ClassifySchema, responseSchema: CLASSIFY_RESPONSE, preferred: "gemini", cache });

/** Code-side verdict on model output. A non-null value is the reject reason. */
export function validateClassification(c: Classified, item: { headline: string; snippet: string }): string | null {
  if (looksInjected(`${item.headline} ${item.snippet}`)) return "Text contains instructions aimed at the AI (possible prompt injection)";
  if (c.not_enough_evidence) return "Not enough evidence in the text";
  if (!quoteIsVerbatim(c.evidence_quote, item)) return "Evidence quote is not verbatim from the source";
  if (c.direction !== "bullish") return c.direction === "bearish" ? "Bearish: we never short (used only to exit a holding)" : "Neutral: no expected price move";
  return null;
}
export async function movePct(symbol: string, published: Date): Promise<number | null> {
  const [then, q] = await Promise.all([broker().priceAt(symbol, published), broker().quote(symbol)]);
  return then && q ? (q.last / then - 1) * 100 : null;
}

export async function classify() {
  if (await runEnded()) return { skipped: "the run has ended" };
  const cutoff = new Date(Date.now() - 18 * 3600e3);
  const old = await db().update(newsClusters).set({ status: "skipped" }).where(and(inArray(newsClusters.status, ["pending", "queued_retry"]), lt(newsClusters.firstSeenAt, cutoff))).returning({ id: newsClusters.id });
  if (old.length) await db().update(newsItems).set({ status: "skipped", skipReason: "went stale (over 18h) while queued" }).where(inArray(newsItems.clusterId, old.map((o) => o.id)));
  let done = 0, usable = 0, calls = 0, queued = 0;
  const t0 = Date.now();
  // Up to 3 batches a run; the queue holds the rest.
  while (calls < 3 && Date.now() - t0 < 25_000) {
    const batch = await db().select().from(newsClusters).where(inArray(newsClusters.status, ["pending", "queued_retry"])).orderBy(asc(newsClusters.attempts), desc(newsClusters.firstSeenAt)).limit(env().CLASSIFY_BATCH);
    if (!batch.length) break;
    const items = await db().select().from(newsItems).where(inArray(newsItems.id, batch.flatMap((b) => b.itemIds)));
    const assets = new Map((await db().select().from(assetCache).where(inArray(assetCache.symbol, batch.map((b) => b.primarySymbol)))).map((a) => [a.symbol, a]));
    const inputs = await Promise.all(batch.map(async (c) => {
      const it = bestStory(items.filter((i) => c.itemIds.includes(i.id)))!, a = assets.get(c.primarySymbol);
      return { cluster: c, item: it, input: { id: c.id, symbol: c.primarySymbol, company: a?.name, sector: a?.sector, headline: it.headline, snippet: it.snippet, source: it.source, publishedAt: it.publishedAt, movePct: await movePct(c.primarySymbol, it.publishedAt).catch(() => null) } };
    }));
    const ids = batch.map((b) => b.id);
    const requeue = async (list: number[]) => { if (!list.length) return; queued += list.length;
      for (const c of batch.filter((b) => list.includes(b.id))) await db().update(newsClusters).set({ status: "queued_retry", attempts: c.attempts + 1 }).where(eq(newsClusters.id, c.id));
      await db().update(newsItems).set({ status: "queued_retry" }).where(inArray(newsItems.clusterId, list)); };
    calls++;
    let res;
    try { res = await runClassifier(inputs.map((i) => i.input)); }
    catch (e) {
      if (e instanceof BudgetError) return { done, usable, calls, queued, paused: e.message };
      await requeue(ids); // never lost
      throw new Error(`Queued ${ids.length} items for retry. ${errMsg(e)}`);
    }
    const missing: number[] = [];
    for (const { cluster, item, input } of inputs) {
      const c = res.data.results.find((r) => r.id === cluster.id);
      if (!c) { missing.push(cluster.id); continue; }
      const reject = validateClassification(c, item), fix = guardEvent(c.event_type, `${item.headline} ${item.snippet} ${c.evidence_quote}`, item.url), hype = hypeGuard(c.confidence, item.headline, item.snippet);
      await db().insert(signals).values({ clusterId: cluster.id, symbol: cluster.primarySymbol, source: item.source, eventType: fix.eventType, scoreBreakdown: fix.note || hype.note ? { ...(fix.note ? { event_type_note: fix.note } : {}), ...(hype.note ? { confidence_note: hype.note } : {}) } : null, direction: c.direction, magnitude: c.magnitude, llmConfidence: hype.confidence, evidenceQuote: c.evidence_quote.slice(0, 300), evidenceUrl: item.url, whyItMovesPrice: c.why_it_moves_price, notEnoughEvidence: c.not_enough_evidence, publishedAt: item.publishedAt, pricedInMovePct: input.movePct, decision: reject ? "rejected" : "pending", rejectReason: reject, decidedAt: reject ? new Date() : null, promptVersion: CLASSIFY_VERSION, model: res.model, provider: res.provider, traceId: res.traceId }).onConflictDoNothing();
      await db().update(newsClusters).set({ status: "classified" }).where(eq(newsClusters.id, cluster.id));
      await db().update(newsItems).set({ status: "classified" }).where(inArray(newsItems.id, cluster.itemIds));
      done++; if (!reject) usable++;
    }
    await requeue(missing);
  }
  return { done, usable, calls, queued };
}
