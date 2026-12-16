import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, like, sql } from "drizzle-orm";
import { ACTIVE, broker, flatten, HttpError, type Order, type OrderRequest } from "./broker";
import { assetCache, db, orders, signals, sourceStats, sourceStatsHistory, trades, type ExitReason } from "./db";
import { closeStats, exitTimes } from "./exits";
import { belongsTo, clientOrderId, DECIDED_RE, entryOrderId, kindOf, type OrderKind } from "./order-ids";
import { weightOf } from "./score";
import { SOURCE_PRIORS } from "./seed-data";
import { fmtTime, type TradingDay } from "./time";
import type { CurrentRules } from "./rules";
import type { GateResult } from "./risk";
import { errMsg, sleep, words } from "./util";

export type Trade = typeof trades.$inferSelect;
export type Signal = typeof signals.$inferSelect;
export const liveTrades = () => db().select().from(trades).where(inArray(trades.status, ["pending_entry", "open", "closing"]));
export const SOURCE_NAMES: Record<string, string> = { alpaca_benzinga: "Benzinga", sec_8k: "an SEC 8-K filing", globenewswire: "GlobeNewswire", prnewswire: "PR Newswire", businesswire: "Business Wire", fed: "the Federal Reserve", finnhub: "Finnhub" };
const round2 = (n: number) => Math.round(n * 100) / 100;
/** The broker said a clear no, as opposed to a timeout where the order may exist. */
const isRejection = (e: unknown) => e instanceof HttpError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;

export async function mirror(list: Order[], tradeId: string) {
  for (const o of flatten(list)) {
    const row = { id: o.id, clientOrderId: o.clientOrderId, tradeId, symbol: o.symbol, side: o.side, type: o.type, qty: o.qty, filledQty: o.filledQty, status: o.status, filledAvgPrice: o.filledAvgPrice, submittedAt: o.submittedAt ? new Date(o.submittedAt) : null, filledAt: o.filledAt ? new Date(o.filledAt) : null, raw: o.raw ?? null };
    await db().insert(orders).values(row).onConflictDoUpdate({ target: orders.id, set: row });
  }
}
/** Entries, exits and trims in the last hour. Protective legs do not count: they only ever reduce risk. */
export async function ordersLastHour(now: Date) {
  const [r] = await db().select({ n: sql<number>`count(*)::int` }).from(orders).where(and(gte(orders.submittedAt, new Date(+now - 3600e3)), sql`${orders.clientOrderId} ~ ${DECIDED_RE}`));
  return r.n;
}
/** A lost response is never answered with a blind resend: look the order up by its client_order_id first. */
async function submitOnce(req: OrderRequest): Promise<Order> {
  for (let n = 0; ; n++) {
    try { return await broker().submit(req); }
    catch (e) {
      const found = await broker().orderByClientId(req.clientOrderId).catch(() => null);
      if (found) return found;
      if (isRejection(e) || n >= 1) throw e;
      await sleep(800);
    }
  }
}

export type Review = { pass: boolean; event_type_correct: boolean; evidence_supports_rise: boolean; firm_and_new: boolean; reasoning: string; model: string; at: string };
export async function enterTrade(a: { signal: Signal; gate: Extract<GateResult, { ok: true }>; rules: CurrentRules; cal: TradingDay[]; pilotEnd: string; now: Date; ask: number; equity: number; independentSources: string[]; review?: Review }): Promise<{ ok: boolean; tradeId?: string; reason?: string }> {
  const { signal: s, gate: g, rules } = a, p = rules.params, id = randomUUID(), orderId = clientOrderId({ id, symbol: s.symbol, eventType: s.eventType }, "entry");
  const { plannedExitAt, plannedExitBy } = exitTimes(a.cal, a.now, p, a.pilotEnd);
  const stop = round2(a.ask * (1 - g.plan.stopPct / 100)), take = round2(Math.max(a.ask * (1 + g.plan.targetPct / 100), g.limitPrice + 0.02));
  const [asset] = await db().select().from(assetCache).where(eq(assetCache.symbol, s.symbol));
  const trust = Number(s.scoreBreakdown?.source_weight ?? 0);
  const rationale = `Bought ${g.qty} ${s.symbol} at ~$${a.ask.toFixed(2)} because ${SOURCE_NAMES[s.source] ?? s.source} reported ${words(s.eventType)} on ${fmtTime(s.publishedAt)}: "${s.evidenceQuote}". Score ${s.score!.toFixed(2)} (confidence ${s.llmConfidence.toFixed(2)}, source trust ${trust.toFixed(2)}). Plan: exit by ${fmtTime(plannedExitAt)} or at +${g.plan.targetPct}% or -${g.plan.stopPct}%${g.plan.mode === "atr" ? ` (it normally moves ${g.plan.atrPct}% a day)` : g.plan.note === "ATR unavailable" ? " (ATR unavailable, so the standard stop)" : ""}. About $${g.size.riskUsd.toFixed(0)} is at risk. News: ${s.evidenceUrl}`;
  // The reason is written down before the order exists, so an unexplained trade is impossible.
  const [row] = await db().insert(trades).values({
    id, symbol: s.symbol, companyName: asset?.name, sector: asset?.sector, signalId: s.id, clusterId: s.clusterId, source: s.source, eventType: s.eventType, newsUrl: s.evidenceUrl, evidenceQuote: s.evidenceQuote,
    qty: g.qty, remainingQty: g.qty, notional: g.notional, targetWeightPct: g.weightPct, stopPrice: stop, takeProfitPrice: take, plannedExitAt, plannedExitBy, rationaleText: rationale,
    rationaleJson: { why_it_moves_price: s.whyItMovesPrice, checks: g.checks, score_breakdown: s.scoreBreakdown, sources: a.independentSources, equity_at_entry: a.equity, entry_client_order_id: orderId, risk: { ...g.plan, ...g.size, sector: g.sector }, ...(a.review ? { pre_trade_review: a.review } : {}) }, rulesVersionId: rules.id, createdAt: a.now,
  }).onConflictDoNothing().returning({ id: trades.id });
  if (!row) return { ok: false, reason: "Already traded on this event or already holding the stock" };
  await db().update(signals).set({ decision: "traded", rejectReason: null, decidedAt: new Date() }).where(eq(signals.id, s.id));
  try {
    const o = await submitOnce({ symbol: s.symbol, qty: g.qty, side: "buy", type: "limit", limitPrice: g.limitPrice, timeInForce: "day", orderClass: "bracket", takeProfit: take, stopLoss: stop, clientOrderId: orderId });
    await mirror([o], id);
    await db().update(trades).set({ entryOrderId: o.id }).where(eq(trades.id, id));
    return { ok: true, tradeId: id };
  } catch (e) {
    // Unknown outcome: leave it pending. manage asks the broker what really happened.
    if (isRejection(e)) await db().update(trades).set({ status: "entry_failed", rationaleJson: sql`${trades.rationaleJson} || ${JSON.stringify({ entry_error: errMsg(e) })}::jsonb` }).where(eq(trades.id, id));
    return { ok: false, tradeId: id, reason: errMsg(e) };
  }
}

const ENTRY_TIMEOUT = 15 * 60e3;
/** The broker is the source of truth. Returns the refreshed trade. */
export async function reconcile(t: Trade, now: Date): Promise<Trade> {
  const save = async (v: Partial<typeof trades.$inferInsert>) => (await db().update(trades).set(v).where(eq(trades.id, t.id)).returning())[0];
  const entry = await broker().orderByClientId(entryOrderId(t));
  if (!entry) return t.status === "pending_entry" && +now - +t.createdAt > 3 * 60e3 ? save({ status: "entry_failed" }) : t;
  await mirror([entry], t.id);

  if (t.status === "pending_entry") {
    if (ACTIVE.has(entry.status)) {
      // The next pass sees the final state, including any partial fill.
      if (+now - +t.createdAt >= ENTRY_TIMEOUT) await broker().cancel(entry.id);
      return t;
    }
    if (!entry.filledQty) return save({ status: "entry_failed", entryOrderId: entry.id });
    t = await save({ status: "open", entryOrderId: entry.id, qty: entry.filledQty, remainingQty: entry.filledQty, entryPrice: entry.filledAvgPrice, entryTime: new Date(entry.filledAt ?? entry.submittedAt), notional: entry.filledQty * (entry.filledAvgPrice ?? 0) });
  }
  const since = new Date(+new Date(entry.submittedAt) - 1000);
  const mine = flatten(await broker().orders({ status: "all", symbol: t.symbol, after: since })).concat(flatten(entry.legs));
  const sells = [...new Map(mine.filter((o) => o.side === "sell").map((o) => [o.id, o])).values()];
  await mirror(sells, t.id);
  const when = (o: Order) => +new Date(o.filledAt ?? o.submittedAt);
  const filled = sells.filter((o) => o.filledQty > 0 && o.filledAvgPrice).sort((a, b) => when(a) - when(b));
  const sold = filled.reduce((n, o) => n + o.filledQty, 0);
  if (sold < t.qty) return t.qty - sold !== t.remainingQty ? save({ remainingQty: t.qty - sold }) : t;

  const last = filled.at(-1)!, exitPrice = filled.reduce((s, o) => s + o.filledQty * o.filledAvgPrice!, 0) / sold, exitTime = new Date(when(last));
  const byUs = ["exit", "trim"].includes(kindOf(last.clientOrderId) ?? "");
  const reason: ExitReason = byUs ? (t.exitRequested ?? "time_limit") : last.type.startsWith("stop") ? "stop_loss" : last.type === "limit" ? "take_profit" : (t.exitRequested ?? "manual_kill");
  const [a, b] = await Promise.all([broker().priceAt("SPY", t.entryTime!), broker().priceAt("SPY", exitTime)]).catch(() => [null, null]);
  const st = closeStats({ entryPrice: t.entryPrice!, exitPrice, qty: t.qty, spyReturnPct: a && b ? (b / a - 1) * 100 : null });
  const closed = await save({ status: "closed", remainingQty: 0, exitPrice, exitTime, exitReason: reason, ...st });
  await learnFrom(closed);
  return closed;
}

const ordersOf = async (t: Trade) => flatten(await broker().orders({ status: "all", symbol: t.symbol, after: new Date(+t.createdAt - 60e3) }));
const count = (all: Order[], t: Trade, kind: OrderKind) => all.filter((o) => belongsTo(o.clientOrderId, t) && kindOf(o.clientOrderId) === kind).length;

/** Bracket legs reserve the shares, so they are cancelled, and confirmed cancelled, before we sell. */
async function clearSells(t: Trade): Promise<{ state: "clear" | "in_flight" | "waiting"; all: Order[] }> {
  let all: Order[] = [];
  for (let i = 0; i < 10; i++) {
    all = await ordersOf(t);
    const act = all.filter((o) => o.side === "sell" && ACTIVE.has(o.status));
    if (act.some((o) => ["exit", "trim"].includes(kindOf(o.clientOrderId) ?? ""))) return { state: "in_flight", all };
    if (!act.length) return { state: "clear", all };
    if (i % 5 === 0) for (const o of act) await broker().cancel(o.id);
    await sleep(400);
  }
  return { state: "waiting", all };
}
export async function sell(t: Trade, qty: number | "all", reason: ExitReason): Promise<string> {
  const kind = qty === "all" ? "exit" : "trim";
  if (kind === "exit") await db().update(trades).set({ status: "closing", exitRequested: reason }).where(eq(trades.id, t.id));
  const c = await clearSells(t);
  if (c.state === "in_flight") return "exit already in flight";
  if (c.state === "waiting") return "waiting for protective orders to cancel";
  const held = (await broker().positions()).find((p) => p.symbol === t.symbol)?.qty ?? 0;
  // Never sell more than we hold: that would open a short.
  const n = Math.min(held, qty === "all" ? t.remainingQty : qty);
  if (n < 1) return "nothing left to sell";
  const o = await submitOnce({ symbol: t.symbol, qty: n, side: "sell", type: "market", timeInForce: "day", clientOrderId: clientOrderId(t, kind, count(c.all, t, kind) + 1) });
  await mirror([o], t.id);
  if (kind === "trim") {
    const trims = [...(t.rationaleJson.trims ?? []), { qty: n, reason, at: new Date().toISOString() }];
    await db().update(trades).set({ rationaleJson: { ...t.rationaleJson, trims } }).where(eq(trades.id, t.id));
  }
  return `${kind} submitted: ${n} shares`;
}
/** Day-order bracket legs expire at the close. Re-arm the stop and target so no holding stays unprotected. */
export async function protect(t: Trade): Promise<boolean> {
  const all = await ordersOf(t);
  if (all.some((o) => o.side === "sell" && ACTIVE.has(o.status))) return false;
  const held = (await broker().positions()).find((p) => p.symbol === t.symbol)?.qty ?? 0, qty = Math.min(held, t.remainingQty);
  if (qty < 1) return false;
  await mirror([await submitOnce({ symbol: t.symbol, qty, side: "sell", type: "limit", timeInForce: "gtc", orderClass: "oco", takeProfit: t.takeProfitPrice, stopLoss: t.stopPrice, clientOrderId: clientOrderId(t, "protect", count(all, t, "protect") + 1) })], t.id);
  return true;
}

export const statKeys = (source: string, event: string) => [`source:${source}`, `event:${event}`, `source_event:${source}|${event}`];
const priorOf = (key: string) => SOURCE_PRIORS[key] ?? [2, 2];
export async function statWeight(key: string) {
  const [r] = await db().select().from(sourceStats).where(eq(sourceStats.key, key));
  return r?.weight ?? weightOf(...(priorOf(key) as [number, number]));
}
/** Each closed trade teaches exactly once: the history row is unique per (key, trade). */
export async function learnFrom(t: Trade) {
  if (!t.outcome || t.learnedAt) return false;
  const win = t.outcome === "win" ? 1 : 0;
  for (const key of statKeys(t.source, t.eventType)) {
    const [a0, b0] = priorOf(key);
    const [old] = await db().select().from(sourceStats).where(eq(sourceStats.key, key));
    const alpha = (old?.alpha ?? a0) + win, beta = (old?.beta ?? b0) + 1 - win, weight = weightOf(alpha, beta);
    const [h] = await db().insert(sourceStatsHistory).values({ key, weight, alpha, beta, tradeId: t.id }).onConflictDoNothing().returning({ id: sourceStatsHistory.id });
    if (!h) continue;
    const row = { key, alpha, beta, weight, wins: (old?.wins ?? 0) + win, losses: (old?.losses ?? 0) + 1 - win, nTrades: (old?.nTrades ?? 0) + 1, updatedAt: new Date() };
    await db().insert(sourceStats).values(row).onConflictDoUpdate({ target: sourceStats.key, set: row });
  }
  await db().update(trades).set({ learnedAt: new Date() }).where(eq(trades.id, t.id));
  return true;
}
export const unlearned = () => db().select().from(trades).where(and(eq(trades.status, "closed"), isNull(trades.learnedAt))).limit(50);
/** Only signals that passed the verbatim-quote and injection checks count, so a planted story can't force a sale. */
export async function bearishAfter(t: Trade) {
  const [s] = await db().select({ id: signals.id }).from(signals).where(and(eq(signals.symbol, t.symbol), eq(signals.direction, "bearish"), gte(signals.llmConfidence, 0.6), like(signals.rejectReason, "Bearish%"), gte(signals.createdAt, t.createdAt))).orderBy(desc(signals.createdAt)).limit(1);
  return !!s;
}
