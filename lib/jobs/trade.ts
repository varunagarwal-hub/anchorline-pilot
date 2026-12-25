import { and, eq, gte, inArray, isNull, lte, ne, sql, type SQL } from "drizzle-orm";
import { broker, type Account, type Position } from "../broker";
import { assetCache, db, equitySnapshots, newsClusters, newsItems, signals, sourceStats, trades, type JudgeVerdict } from "../db";
import { alert } from "../email";
import { todaysAtr, sectorOf } from "../stock-facts";
import { guardEvent } from "../sizing";
import { bearishAfter, enterTrade, learnFrom, liveTrades, ordersLastHour, protect, reconcile, sell, statWeight, unlearned, type Review, type Trade } from "../engine";
import { decideExit } from "../exits";
import { callLLM } from "../llm";
import { market } from "../market";
import { JUDGE_CHARS, JUDGE_RESPONSE, JUDGE_SYSTEM, JUDGE_VERSION, JudgeSchema, neutralise, REVIEW_RESPONSE, REVIEW_SYSTEM, REVIEW_VERSION, reviewInput, ReviewSchema, sourceText } from "../prompts";
import { dailyLossBreached, riskGate, type SectorHolding } from "../risk";
import { currentRules, type EventType } from "../rules";
import { pacing, rankQueue, scoreSignal } from "../score";
import { TOTAL_UNITS } from "../seed-data";
import { getState, killSwitch, setKillSwitch, setState } from "../state";
import { isEnglish } from "../source-quality";
import { etDate, etToUtc, pilotDays, type TradingDay } from "../time";
import { errMsg, sleep } from "../util";
import { closeOf, finalFor, type Window } from "../window";
import { movePct } from "./classify";

/** Only the graded window has a trade target. `hold` is set for the first run of a session: the bar starts every day at its normal height. */
export async function pacingNow(minScore: number, now: Date, cal: TradingDay[], win: Window, hold = false) {
  const days = pilotDays(cal, win.start, win.gradedEnd), from = etToUtc(win.start, "00:00"), to = closeOf(cal, win.gradedEnd);
  const [r] = await db().select({ started: sql<number>`count(*) filter (where status in ('open','closing','closed','pending_entry'))::int`, completed: sql<number>`count(*) filter (where status='closed')::int` }).from(trades).where(and(gte(trades.createdAt, from), lte(trades.createdAt, to)));
  return pacing({ started: r.started, completed: r.completed, dayIndex: days.filter((d) => etToUtc(d.date, d.close) <= now).length, totalDays: days.length, minScore, hold: hold || now >= to });
}

/** At most this many second opinions, and this long, per run. The rest wait for the next one: exits share this lock and must not be held up. */
const MAX_REVIEWS = 8, REVIEW_MS = 60e3;
export const REVIEW_BELOW = 0.5;
/** A different model family from the one that read the news, with no fallback: a model never checks its own work. */
export async function preTradeReview(t: Parameters<typeof reviewInput>[0] & { provider: string }): Promise<Review> {
  const r = await callLLM({ purpose: "judge", promptVersion: REVIEW_VERSION, system: REVIEW_SYSTEM, schema: ReviewSchema, responseSchema: REVIEW_RESPONSE, preferred: t.provider === "groq" ? "gemini" : "groq", fallback: false, input: reviewInput(t) });
  return { ...r.data, pass: r.data.event_type_correct && r.data.evidence_supports_rise && r.data.firm_and_new, model: `${r.provider}/${r.model}`, at: new Date().toISOString() };
}
export const reviewReason = (v: Review) => `Failed pre-trade review: ${[!v.event_type_correct && "wrong event type", !v.evidence_supports_rise && "the evidence does not support a rise", !v.firm_and_new && "not a firm, new event"].filter(Boolean).join(", ")}. ${v.reasoning}`.slice(0, 500);

export async function decide() {
  const m = await market(), w = m.win;
  if (!m.clock.isOpen || !m.today) return { skipped: "market closed" };
  const [rules, kill, acct, positions, live] = await Promise.all([currentRules(m.now), killSwitch(), broker().account(), broker().positions(), liveTrades()]);
  const p = rules.params, open = etToUtc(m.today.date, m.today.open), day = m.today.date;

  let breaker = (await getState<{ day: string }>("circuit_breaker"))?.day === day;
  if (!breaker && dailyLossBreached(acct.equity, acct.lastEquity, p.daily_loss_circuit_breaker_pct)) {
    breaker = true;
    await setState("circuit_breaker", { day, equity: acct.equity, priorClose: acct.lastEquity });
    await alert(`breaker:${day}`, "Daily loss limit reached", `The account is down ${((1 - acct.equity / acct.lastEquity) * 100).toFixed(2)}% against yesterday's close. No new positions will be opened today. Existing positions are still managed and sold on schedule.`);
  }
  const firstRun = (await getState<{ day?: string }>("pacing"))?.day !== day;
  const pace = await pacingNow(p.min_score, m.now, m.cal, w, firstRun);
  await setState("pacing", { ...pace, day });

  const reject = async (id: number, reason: string) => { rejected++; await db().update(signals).set({ decision: "rejected", rejectReason: reason, decidedAt: new Date() }).where(eq(signals.id, id)); };
  let rejected = 0, waiting = 0, entered = 0;
  const scored: { s: typeof signals.$inferSelect; sources: string[]; story: typeof newsItems.$inferSelect | undefined }[] = [];
  const all = await db().select().from(signals).where(eq(signals.decision, "pending")), weights = new Map((await db().select({ k: sourceStats.key, w: sourceStats.weight }).from(sourceStats)).map((x) => [x.k, x.w]));
  const { old, queue: pending, later } = rankQueue(all, (k) => weights.get(k) ?? 1, m.now, open);
  // A signal that was waiting for something keeps that in its final reason.
  const why = Map.groupBy(old, (s) => s.rejectReason?.startsWith("Waiting: ") ? `News is too old to act on. It had been waiting: ${s.rejectReason.slice(9)}` : "News is too old to act on");
  for (const [reason, list] of why) { rejected += list.length; await db().update(signals).set({ decision: "rejected", rejectReason: reason, decidedAt: new Date() }).where(inArray(signals.id, list.map((s) => s.id))); }
  for (const row of pending) {
    let s = row;
    const [c] = await db().select().from(newsClusters).where(eq(newsClusters.id, s.clusterId));
    const stories = await db().select().from(newsItems).where(inArray(newsItems.id, c.itemIds)), sources = [...new Set(stories.map((x) => x.source))], story = stories.find((x) => x.url === s.evidenceUrl);
    const fix = guardEvent(s.eventType, `${story?.headline ?? ""} ${story?.snippet ?? ""} ${s.evidenceQuote}`, s.evidenceUrl), note = fix.note ?? s.scoreBreakdown?.event_type_note;
    if (fix.note) { s = { ...s, eventType: fix.eventType }; await db().update(signals).set({ eventType: s.eventType }).where(eq(signals.id, s.id)); }
    const move = await movePct(s.symbol, s.publishedAt).catch(() => null);
    if (move == null) { waiting++; continue; } // without a price the "already priced in" check cannot run
    const r = scoreSignal({ confidence: s.llmConfidence, eventType: s.eventType as EventType, sourceWeight: await statWeight(`source:${s.source}`), eventWeight: await statWeight(`event:${s.eventType}`), minutesSincePublish: (+m.now - +s.publishedAt) / 60e3, independentSources: sources.length, movePct: move, english: isEnglish(`${story?.headline ?? s.evidenceQuote} ${story?.snippet ?? ""}`) });
    const scoreBreakdown = { ...r.breakdown, threshold: pace.threshold, ...(note ? { event_type_note: note } : {}), ...(s.scoreBreakdown?.confidence_note ? { confidence_note: s.scoreBreakdown.confidence_note } : {}) };
    await db().update(signals).set({ score: r.score, scoreBreakdown, pricedInMovePct: move }).where(eq(signals.id, s.id));
    if (r.pricedIn) { await reject(s.id, `Priced in: already up ${move.toFixed(1)}% since the news`); continue; }
    if (r.score < pace.threshold) { await reject(s.id, `Score ${r.score.toFixed(2)} is below the ${pace.threshold.toFixed(2)} bar${note ? ` (${note})` : ""}`); continue; }
    scored.push({ s: { ...s, score: r.score, scoreBreakdown }, sources, story });
  }
  scored.sort((a, b) => b.s.score! - a.s.score!);

  // Committed cash is tracked here too, so a burst of orders can't spend the same dollar twice.
  const openBuyOrders = (await broker().orders({ status: "open" })).filter((o) => o.side === "buy");
  let openBuys = openBuyOrders.reduce((n, o) => n + (o.qty - o.filledQty) * (o.limitPrice ?? 0), 0);
  const held = new Set([...positions.map((x) => x.symbol), ...live.map((t) => t.symbol), ...openBuyOrders.map((o) => o.symbol)]);
  // Pending buys count towards their sector too.
  const sectorHeld: SectorHolding[] = !scored.length ? [] : await Promise.all([...held].map(async (symbol) => { const pos = positions.find((x) => x.symbol === symbol), t = live.find((x) => x.symbol === symbol), o = openBuyOrders.find((x) => x.symbol === symbol); return { symbol, sector: (await sectorOf(symbol)) ?? t?.sector ?? null, value: pos?.marketValue || (o ? o.qty * (o.limitPrice ?? 0) : t?.notional ?? 0) }; }));
  const clusterIds = (await db().select({ c: trades.clusterId }).from(trades)).map((x) => x.c);
  let [{ today }] = await db().select({ today: sql<number>`count(*)::int` }).from(trades).where(and(gte(trades.createdAt, etToUtc(day, "00:00")), ne(trades.status, "entry_failed")));
  let placedHour = await ordersLastHour(m.now), killed = kill.on;
  const blocks: Record<string, number> = {}, t0 = Date.now();
  let reviewed = 0;
  for (const { s, sources, story } of scored) {
    const [quote, [asset]] = await Promise.all([broker().quote(s.symbol), db().select().from(assetCache).where(eq(assetCache.symbol, s.symbol))]);
    const [sector, atrPct] = await Promise.all([sectorOf(s.symbol), p.stop_mode === "atr" ? todaysAtr(s.symbol, day) : null]);
    const g = riskGate({
      now: m.now, rules: p, killSwitch: killed, circuitBreaker: breaker, marketOpen: true, today: m.today, pilotStart: w.start, pilotEnd: finalFor(w, day),
      symbol: s.symbol, sector, atrPct, sectorHeld, eventType: s.eventType as EventType, sources, avgDollarVolume: asset?.avgDollarVolume ?? null, newsUrl: s.evidenceUrl, evidenceQuote: s.evidenceQuote,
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
    let review: Review | undefined;
    if (s.score! < REVIEW_BELOW) {
      const hold = async (why: string) => { waiting++; blocks[why] = (blocks[why] ?? 0) + 1; await db().update(signals).set({ rejectReason: `Waiting: ${why}` }).where(eq(signals.id, s.id)); };
      if (reviewed >= MAX_REVIEWS || Date.now() - t0 > REVIEW_MS) { await hold("Pre-trade review is queued for the next run"); continue; }
      reviewed++;
      try { review = await preTradeReview({ symbol: s.symbol, company: asset?.name, eventType: s.eventType, quote: s.evidenceQuote, headline: story?.headline ?? "", snippet: story?.snippet ?? "", provider: s.provider }); }
      catch { await hold("Pre-trade review is unavailable, so the trade is held"); continue; }
      await db().update(signals).set({ scoreBreakdown: { ...s.scoreBreakdown, pre_trade_review: review } }).where(eq(signals.id, s.id));
      if (!review.pass) { await reject(s.id, reviewReason(review)); continue; }
    }
    const r = await enterTrade({ signal: s, gate: g, rules, review, cal: m.cal, pilotEnd: finalFor(w, day), now: m.now, ask: quote!.ask, equity: acct.equity, independentSources: sources });
    if (!r.tradeId) { await reject(s.id, r.reason!); continue; }
    if (r.ok) entered++;
    today++; placedHour++; openBuys += g.notional; held.add(s.symbol); sectorHeld.push({ symbol: s.symbol, sector, value: g.notional }); clusterIds.push(s.clusterId);
  }
  return { considered: all.length, scored: pending.length, left_for_next_run: later.length, reviewed, entered, rejected, waiting, threshold: pace.threshold, blocks };
}

export const NEXT_CHECK_MS = 6 * 60e3;
export async function manage() {
  const m = await market(), errors: Record<string, string> = {}, actions: string[] = [];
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
          now: m.now, nextCheckMs: NEXT_CHECK_MS, rules: rules.params, cal: m.cal, pilotEnd: finalFor(m.win, etDate(t.entryTime!)), equity: acct.equity, symbol: t.symbol, sector: t.sector,
          entryTime: t.entryTime!, orderedAt: t.createdAt, plannedExitAt: t.plannedExitAt, plannedExitBy: t.plannedExitBy, qty: pos.qty, price: pos.currentPrice, stopPrice: t.stopPrice, takeProfitPrice: t.takeProfitPrice,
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
  const todo = await toJudge(isNull(trades.judgeVerdict), 6), judgeQueued: string[] = [];
  for (const x of todo) { try { await judgeTrade(x); judged++; } catch (e) { judgeQueued.push(`${x.t.symbol}: ${errMsg(e)}`); } }
  return { learned, judged, ...(judgeQueued.length ? { judgeQueued } : {}) };
}
export const toJudge = (which: SQL, limit: number) => db().select({ t: trades, provider: signals.provider, headline: newsItems.headline, snippet: newsItems.snippet }).from(trades).innerJoin(signals, eq(signals.id, trades.signalId)).leftJoin(newsItems, eq(newsItems.url, signals.evidenceUrl)).where(and(which, inArray(trades.status, ["open", "closing", "closed"]))).orderBy(trades.createdAt).limit(limit);
/** Writes an opinion next to the trade. It never changes a position. */
export async function judgeTrade({ t, provider, headline, snippet }: Awaited<ReturnType<typeof toJudge>>[number]): Promise<JudgeVerdict> {
  // The judge must come from a different model family than the agent, so there is deliberately no fallback.
  const r = await callLLM({ purpose: "judge", promptVersion: JUDGE_VERSION, system: JUDGE_SYSTEM, schema: JudgeSchema, responseSchema: JUDGE_RESPONSE, preferred: provider === "groq" ? "gemini" : "groq", fallback: false,
    input: `<trade>\nstock: ${t.symbol} (${neutralise(t.companyName ?? "")})\nevent_type: ${t.eventType}\nquote: ${neutralise(t.evidenceQuote)}\nreason: ${neutralise(String(t.rationaleJson.why_it_moves_price ?? ""))}\n</trade>\n${sourceText({ headline: headline ?? "", snippet: snippet ?? "" }, JUDGE_CHARS)}` });
  const was = t.judgeVerdict, verdict: JudgeVerdict = { ...r.data, pass: r.data.specific_event && r.data.quote_supports_direction && r.data.reason_matches_event && r.data.event_type_correct, model: `${r.provider}/${r.model}`, judgedAt: new Date().toISOString(), ...(was ? { earlier: { pass: was.pass, judgedAt: was.judgedAt } } : {}) };
  await db().update(trades).set({ judgeVerdict: verdict }).where(eq(trades.id, t.id));
  return verdict;
}
