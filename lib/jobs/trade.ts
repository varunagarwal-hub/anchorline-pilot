import { and, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { broker, type Account, type Position } from "../broker";
import { assetCache, db, equitySnapshots, newsClusters, newsItems, signals, trades } from "../db";
import { alert } from "../email";
import { bearishAfter, enterTrade, learnFrom, liveTrades, ordersLastHour, protect, reconcile, sell, statWeight, unlearned, type Trade } from "../engine";
import { env } from "../env";
import { decideExit } from "../exits";
import { callLLM } from "../llm";
import { market } from "../market";
import { JUDGE_RESPONSE, JUDGE_SYSTEM, JUDGE_VERSION, JudgeSchema, neutralise } from "../prompts";
import { dailyLossBreached, riskGate } from "../risk";
import { currentRules, type EventType } from "../rules";
import { isFresh, pacing, scoreSignal } from "../score";
import { TOTAL_UNITS } from "../seed-data";
import { getState, killSwitch, setKillSwitch, setState } from "../state";
import { etDate, etToUtc, pilotDays } from "../time";
import { errMsg, sleep } from "../util";
import { movePct } from "./classify";

export async function pacingNow(minScore: number, day: string, days: string[]) {
  const [r] = await db().select({ started: sql<number>`count(*) filter (where status in ('open','closing','closed','pending_entry'))::int`, completed: sql<number>`count(*) filter (where status='closed')::int` }).from(trades);
  return pacing({ started: r.started, completed: r.completed, dayIndex: days.filter((d) => d <= day).length, totalDays: days.length, minScore });
}

export async function decide() {
  const m = await market(), e = env();
  if (!m.clock.isOpen || !m.today) return { skipped: "market closed" };
  const [rules, kill, acct, positions, live] = await Promise.all([currentRules(m.now), killSwitch(), broker().account(), broker().positions(), liveTrades()]);
  const p = rules.params, open = etToUtc(m.today.date, m.today.open), day = m.today.date;

  let breaker = (await getState<{ day: string }>("circuit_breaker"))?.day === day;
  if (!breaker && dailyLossBreached(acct.equity, acct.lastEquity, p.daily_loss_circuit_breaker_pct)) {
    breaker = true;
    await setState("circuit_breaker", { day, equity: acct.equity, priorClose: acct.lastEquity });
    await alert(`breaker:${day}`, "Daily loss limit reached", `The account is down ${((1 - acct.equity / acct.lastEquity) * 100).toFixed(2)}% against yesterday's close. No new positions will be opened today. Existing positions are still managed and sold on schedule.`);
  }
  const pace = await pacingNow(p.min_score, day, pilotDays(m.cal, e.PILOT_START_DATE, e.PILOT_END_DATE).map((d) => d.date));
  await setState("pacing", pace);

  const pending = await db().select().from(signals).where(eq(signals.decision, "pending")).limit(100);
  const reject = async (id: number, reason: string) => { rejected++; await db().update(signals).set({ decision: "rejected", rejectReason: reason, decidedAt: new Date() }).where(eq(signals.id, id)); };
  let rejected = 0, waiting = 0, entered = 0;
  const scored: { s: typeof signals.$inferSelect; sources: string[] }[] = [];
  for (const s of pending) {
    if (!isFresh(s.publishedAt, m.now, open)) { await reject(s.id, "News is too old to act on"); continue; }
    const [c] = await db().select().from(newsClusters).where(eq(newsClusters.id, s.clusterId));
    const sources = [...new Set((await db().select({ s: newsItems.source }).from(newsItems).where(inArray(newsItems.id, c.itemIds))).map((x) => x.s))];
    const move = await movePct(s.symbol, s.publishedAt).catch(() => null);
    if (move == null) { waiting++; continue; } // without a price the "already priced in" check cannot run
    const r = scoreSignal({ confidence: s.llmConfidence, eventType: s.eventType as EventType, sourceWeight: await statWeight(`source:${s.source}`), eventWeight: await statWeight(`event:${s.eventType}`), minutesSincePublish: (+m.now - +s.publishedAt) / 60e3, independentSources: sources.length, movePct: move });
    const scoreBreakdown = { ...r.breakdown, threshold: pace.threshold };
    await db().update(signals).set({ score: r.score, scoreBreakdown, pricedInMovePct: move }).where(eq(signals.id, s.id));
    if (r.pricedIn) { await reject(s.id, `Priced in: already up ${move.toFixed(1)}% since the news`); continue; }
    if (r.score < pace.threshold) { await reject(s.id, `Score ${r.score.toFixed(2)} is below the ${pace.threshold.toFixed(2)} bar`); continue; }
    scored.push({ s: { ...s, score: r.score, scoreBreakdown }, sources });
  }
  scored.sort((a, b) => b.s.score! - a.s.score!);

  // Committed cash is tracked here too, so a burst of orders can't spend the same dollar twice.
  const openBuyOrders = (await broker().orders({ status: "open" })).filter((o) => o.side === "buy");
  let openBuys = openBuyOrders.reduce((n, o) => n + (o.qty - o.filledQty) * (o.limitPrice ?? 0), 0);
  const held = new Set([...positions.map((x) => x.symbol), ...live.map((t) => t.symbol), ...openBuyOrders.map((o) => o.symbol)]);
  const clusterIds = (await db().select({ c: trades.clusterId }).from(trades)).map((x) => x.c);
  let [{ today }] = await db().select({ today: sql<number>`count(*)::int` }).from(trades).where(and(gte(trades.createdAt, etToUtc(day, "00:00")), ne(trades.status, "entry_failed")));
  let placedHour = await ordersLastHour(m.now), killed = kill.on;
  const blocks: Record<string, number> = {};
  for (const { s, sources } of scored) {
    const [quote, [asset]] = await Promise.all([broker().quote(s.symbol), db().select().from(assetCache).where(eq(assetCache.symbol, s.symbol))]);
    const g = riskGate({
      now: m.now, rules: p, killSwitch: killed, circuitBreaker: breaker, marketOpen: true, today: m.today, pilotStart: e.PILOT_START_DATE, pilotEnd: e.PILOT_END_DATE,
      symbol: s.symbol, sector: asset?.sector ?? null, eventType: s.eventType as EventType, sources, avgDollarVolume: asset?.avgDollarVolume ?? null, newsUrl: s.evidenceUrl, evidenceQuote: s.evidenceQuote,
      heldOrPendingSymbols: [...held], tradedClusterIds: clusterIds, clusterId: s.clusterId, openPositions: held.size, newTradesToday: today, equity: acct.equity, cash: acct.cash, openBuyNotional: openBuys, ask: quote?.ask ?? 0,
    });
    if (!g.ok) {
      blocks[g.reason] = (blocks[g.reason] ?? 0) + 1;
      if (g.retry) { waiting++; await db().update(signals).set({ rejectReason: `Waiting: ${g.reason}` }).where(eq(signals.id, s.id)); } else await reject(s.id, g.reason);
      continue;
    }
    if (placedHour + 1 > p.max_orders_per_hour) {
      killed = true; waiting++;
      await setKillSwitch(true, `Order-rate brake: more than ${p.max_orders_per_hour} orders in an hour`);
      await alert(`brake:${new Date().toISOString().slice(0, 13)}`, "Order-rate brake tripped", `More than ${p.max_orders_per_hour} orders were attempted within an hour, so the kill switch is now ON. No new positions will be opened until someone turns it off. Exits still run.`);
      continue;
    }
    const r = await enterTrade({ signal: s, gate: g, rules, cal: m.cal, pilotEnd: e.PILOT_END_DATE, now: m.now, ask: quote!.ask, equity: acct.equity, independentSources: sources });
    if (!r.tradeId) { await reject(s.id, r.reason!); continue; }
    if (r.ok) entered++;
    today++; placedHour++; openBuys += g.notional; held.add(s.symbol); clusterIds.push(s.clusterId);
  }
  return { considered: pending.length, entered, rejected, waiting, threshold: pace.threshold, blocks };
}

export const NEXT_CHECK_MS = 6 * 60e3;
export async function manage() {
  const m = await market(), e = env(), errors: Record<string, string> = {}, actions: string[] = [];
  const sync = async () => {
    const out: Trade[] = [];
    for (const t of await liveTrades()) { try { out.push(await reconcile(t, m.now)); } catch (x) { errors[t.symbol] = errMsg(x); out.push(t); } }
    return out.filter((t) => t.status === "open" || t.status === "closing");
  };
  let held = await sync();
  if (m.clock.isOpen) {
    const [rules, acct, positions] = await Promise.all([currentRules(m.now), broker().account(), broker().positions()]);
    for (const t of held) {
      // Each holding is independent: one failure must not strand the others.
      try {
        const pos = positions.find((x) => x.symbol === t.symbol);
        if (!pos) { errors[t.symbol] = "open in our records but not at the broker"; continue; }
        const act = decideExit({
          now: m.now, nextCheckMs: NEXT_CHECK_MS, rules: rules.params, cal: m.cal, pilotEnd: e.PILOT_END_DATE, equity: acct.equity, symbol: t.symbol, sector: t.sector,
          entryTime: t.entryTime!, plannedExitAt: t.plannedExitAt, plannedExitBy: t.plannedExitBy, qty: pos.qty, price: pos.currentPrice, stopPrice: t.stopPrice, takeProfitPrice: t.takeProfitPrice,
          bearishSignalAfterEntry: await bearishAfter(t), exitRequested: t.status === "closing" ? t.exitRequested : null,
        });
        if (act.kind === "close") actions.push(`${t.symbol} ${act.reason}: ${await sell(t, "all", act.reason)}`);
        else if (act.kind === "trim") actions.push(`${t.symbol} ${act.reason}: ${await sell(t, act.sellQty, act.reason)}`);
        else if (await protect(t)) actions.push(`${t.symbol} stop and target re-armed`);
      } catch (x) { errors[t.symbol] = errMsg(x); }
    }
    if (actions.length) {
      await sleep(2000);
      held = await sync();
      // A trim cancelled the old stop and target, so put new ones on the smaller holding straight away.
      for (const t of held.filter((x) => x.status === "open")) await protect(t).catch((x) => { errors[t.symbol] = errMsg(x); });
    }
    const ours = new Set((await db().select({ s: trades.symbol }).from(trades).where(ne(trades.status, "entry_failed"))).map((t) => t.s));
    const orphans = positions.filter((x) => !ours.has(x.symbol)).map((x) => x.symbol);
    if (orphans.length) { errors.unexplained = orphans.join(", "); await alert(`orphan:${etDate(m.now)}`, "Position without a recorded reason", `The broker shows positions this system did not open: ${errors.unexplained}. They are not touched automatically. Please check the account.`); }
  }
  await storePositions();
  if (Object.keys(errors).length) {
    await alert(`manage:${etDate(m.now)}:${Object.keys(errors).sort().join()}`, "Problem while managing positions", `The position manager hit a problem and retries every 5 minutes:\n\n${Object.entries(errors).map(([k, v]) => `${k}: ${v}`).join("\n")}`);
    throw new Error(JSON.stringify({ errors, actions }));
  }
  return { live: held.length, actions, marketOpen: m.clock.isOpen };
}

export type StoredBook = { at: string; account: Account; positions: Position[] };
export async function storePositions() {
  const [account, positions] = await Promise.all([broker().account(), broker().positions()]);
  await setState("book", { at: new Date().toISOString(), account, positions } satisfies StoredBook);
  return { account, positions };
}
export async function snapshot() {
  const m = await market(), { account: a } = await storePositions();
  const close = m.today && etToUtc(m.today.date, m.today.close);
  const afterClose = close && m.now >= close && +m.now - +close < 3 * 3600e3;
  const [any] = await db().select({ at: equitySnapshots.at }).from(equitySnapshots).limit(1);
  if (!m.clock.isOpen && !afterClose && any) return { skipped: "market closed" };
  const spy = await broker().quote("SPY").catch(() => null);
  const at = new Date(Math.floor(+m.now / 60e3) * 60e3); // per minute, so a double trigger writes one row
  await db().insert(equitySnapshots).values({ at, equity: a.equity, cash: a.cash, longMarketValue: a.longMarketValue, spyPrice: spy?.last ?? null, dayPl: a.equity - a.lastEquity, navPerUnit: a.equity / TOTAL_UNITS }).onConflictDoNothing();
  if (a.cash < 0) { await setKillSwitch(true, "Cash went negative"); await alert(`cash:${etDate(m.now)}`, "Cash is negative", "The broker reports negative cash. The kill switch is ON and no new positions will be opened."); }
  return { equity: a.equity, cash: a.cash };
}

export async function learn() {
  let learned = 0, judged = 0;
  for (const t of await unlearned()) if (await learnFrom(t)) learned++;
  const todo = await db().select({ t: trades, provider: signals.provider }).from(trades).innerJoin(signals, eq(signals.id, trades.signalId)).where(and(isNull(trades.judgeVerdict), inArray(trades.status, ["open", "closing", "closed"]))).limit(6);
  const judgeQueued: string[] = [];
  for (const { t, provider } of todo) {
    try {
      // The judge must come from a different model family than the agent, so there is deliberately no fallback.
      const r = await callLLM({ purpose: "judge", promptVersion: JUDGE_VERSION, system: JUDGE_SYSTEM, schema: JudgeSchema, responseSchema: JUDGE_RESPONSE, preferred: provider === "groq" ? "gemini" : "groq", fallback: false,
        input: `<trade>\nstock: ${t.symbol} (${neutralise(t.companyName ?? "")})\nevent_type: ${t.eventType}\nquote: ${neutralise(t.evidenceQuote)}\nreason: ${neutralise(String(t.rationaleJson.why_it_moves_price ?? ""))}\n</trade>` });
      const pass = r.data.specific_event && r.data.quote_supports_direction && r.data.reason_matches_event;
      await db().update(trades).set({ judgeVerdict: { ...r.data, pass, model: `${r.provider}/${r.model}`, judgedAt: new Date().toISOString() } }).where(eq(trades.id, t.id));
      judged++;
    } catch (x) { judgeQueued.push(`${t.symbol}: ${errMsg(x)}`); }
  }
  return { learned, judged, ...(judgeQueued.length ? { judgeQueued } : {}) };
}
