/** Read-only queries for the pages. Nothing here writes to the database or places an order. */
import { and, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { cache } from "react";
import type { Clock } from "./broker";
import { assetCache, db, emailsIn, emailsOut, evalRuns, families, jobRuns, rulesVersions, signals } from "./db";
import { ordersLastHour } from "./engine";
import { env } from "./env";
import { signedPct } from "./format";
import { healthReport } from "./health";
import type { StoredBook } from "./jobs/trade";
import { sectorUse } from "./risk";
import { currentRules } from "./rules";
import { STARTING_CAPITAL, TOTAL_UNITS } from "./seed-data";
import { getState } from "./state";
import { etDate, etToUtc, pilotDays, tradingDaysHeld, type TradingDay } from "./time";
import { closeOf, phaseAt, runWindow } from "./window";
import { words } from "./util";
import { allTrades, book, sourceName } from "./view";

export const getBook = cache(book);
export const getTrades = cache(allTrades);
export const getHealth = cache(healthReport);
export const getRules = cache(() => currentRules());
export type Trade = Awaited<ReturnType<typeof allTrades>>[number];
export const LIVE = ["pending_entry", "open", "closing"];
export const GOAL = 20;

export const getCalendar = cache(async () => (await getState<{ cal: TradingDay[] }>("calendar"))?.cal ?? []);
/** Session facts from the broker's calendar, so holidays and half days are right. */
export const getSession = cache(async () => {
  const [cal, h, clock] = await Promise.all([getCalendar(), getHealth(), getState<Clock>("market_clock")]), now = Date.now(), w = await runWindow();
  const next = cal.find((d) => +etToUtc(d.date, d.open) > now), today = cal.find((d) => +etToUtc(d.date, d.close) > now);
  const days = pilotDays(cal, w.start, w.gradedEnd), left = days.filter((d) => +etToUtc(d.date, d.close) > now).length;
  return { open: h.marketOpen, nextOpen: next ? etToUtc(next.date, next.open) : clock && +new Date(clock.nextOpen) > now ? new Date(clock.nextOpen) : null, closes: h.marketOpen && today ? etToUtc(today.date, today.close) : null, sessionsLeft: left, totalDays: days.length, cal, win: w, phase: phaseAt(w, cal, new Date(now)) };
});

/** The same account seen over one of two periods. The graded view stops at the last graded close; until then both are equal. */
export const getView = cache(async (period: "graded" | "full") => {
  const [b, ts, s] = await Promise.all([getBook(), getTrades(), getSession()]);
  if (period === "full" || s.phase === "graded") return { b, ts, closed: false, gain: b.equity - STARTING_CAPITAL };
  const end = +closeOf(s.cal, s.win.gradedEnd) + 3600e3, curve = b.curve.filter((c) => c.t <= end), last = curve.at(-1), equity = last?.equity ?? STARTING_CAPITAL;
  return { b: { ...b, equity, at: last ? new Date(last.t) : null, ret: (equity / STARTING_CAPITAL - 1) * 100, spyRet: last?.spy != null ? last.spy - 100 : null, curve }, ts: ts.filter((t) => +t.createdAt <= end), closed: true, gain: equity - STARTING_CAPITAL };
});
export type View = Awaited<ReturnType<typeof getView>>;
export const periodNames = { graded: "Graded window (14–18 Dec)", full: "Full run" };

export type FamilyCard = { slug: string; name: string; share: number; value: number; day: number };
/** Every family by name, valued from the latest account value. */
export const getFamilies = cache(async (): Promise<FamilyCard[]> => {
  const [all, b] = await Promise.all([db().select().from(families).orderBy(families.displayName), getBook()]);
  return all.map((f) => { const s = f.units / TOTAL_UNITS; return { slug: f.slug, name: f.displayName.replace(/ Family$/, ""), share: s * 100, value: b.equity * s, day: b.dayPl * s }; });
});
export type TapeItem = { key: string; symbol: string; text: string; tone: -1 | 0 | 1; href?: string };
/** `holdings` is all that families and the owner see. Karthik also sees the latest decisions. */
export const getTape = cache(async (full: boolean): Promise<TapeItem[]> => {
  const [b, ts, sig] = await Promise.all([getBook(), getTrades(), full ? db().select().from(signals).where(ne(signals.decision, "pending")).orderBy(desc(signals.decidedAt)).limit(12) : []]);
  const held = b.positions.map((p): TapeItem => { const c = (p.currentPrice / p.avgEntryPrice - 1) * 100, t = ts.find((x) => x.symbol === p.symbol && LIVE.includes(x.status)); return { key: `p${p.symbol}`, symbol: p.symbol, text: signedPct(c), tone: c > 0.005 ? 1 : c < -0.005 ? -1 : 0, href: full && t ? `/karthik/trades/${t.id}` : undefined }; });
  return [...held, ...sig.map((s): TapeItem => ({ key: `s${s.id}`, symbol: s.symbol, text: `${words(s.eventType)} ${s.decision}${s.score != null ? ` ${s.score.toFixed(2)}` : ""}`, tone: 0, href: "/karthik/news#decisions" }))];
});

export type Activity = { id: string; kind: "news" | "rejected" | "buy" | "sell" | "rule" | "mail" | "refused"; title: string; detail?: string; at: number; href?: string; pnl?: number | null };
export async function getActivity(limit = 12): Promise<Activity[]> {
  const [ts, sig, rules, inn, out, runs] = await Promise.all([getTrades(),
    db().select().from(signals).where(and(eq(signals.decision, "rejected"))).orderBy(desc(sql`coalesce(${signals.decidedAt}, ${signals.createdAt})`)).limit(6),
    db().select().from(rulesVersions).where(ne(rulesVersions.createdBy, "seed")).orderBy(desc(rulesVersions.id)).limit(4),
    db().select().from(emailsIn).orderBy(desc(emailsIn.receivedAt)).limit(4), db().select().from(emailsOut).where(eq(emailsOut.status, "sent")).orderBy(desc(emailsOut.sentAt)).limit(5),
    db().select().from(jobRuns).where(and(eq(jobRuns.job, "ingest"), eq(jobRuns.status, "ok"))).orderBy(desc(jobRuns.startedAt)).limit(8)]);
  const a: Activity[] = [];
  for (const t of ts.slice(0, 12)) {
    const href = `/karthik/trades/${t.id}`;
    a.push({ id: `b${t.id}`, kind: "buy", title: `${t.status === "pending_entry" ? "Buying" : t.status === "cancelled" ? "Order cancelled for" : "Bought"} ${t.qty} ${t.symbol}`, detail: words(t.eventType), at: +(t.entryTime ?? t.createdAt), href });
    if (t.exitTime) a.push({ id: `x${t.id}`, kind: "sell", title: `Sold ${t.symbol}`, detail: t.exitReason ? words(t.exitReason) : undefined, at: +t.exitTime, href, pnl: t.pnlUsd });
  }
  for (const s of sig) a.push({ id: `s${s.id}`, kind: "rejected", title: `${s.symbol} rejected`, detail: s.rejectReason ?? undefined, at: +(s.decidedAt ?? s.createdAt), href: "/karthik/news#decisions" });
  for (const r of rules) a.push({ id: `r${r.id}`, kind: "rule", title: `Rules version ${r.id}`, detail: r.diffSummary, at: +r.createdAt, href: "/karthik/rules" });
  for (const m of inn) a.push(m.isAuthorized ? { id: `i${m.id}`, kind: "mail", title: "Email received", detail: words(m.classification ?? "waiting"), at: +m.receivedAt, href: "/karthik/rules#inbox" } : { id: `i${m.id}`, kind: "refused", title: "Email refused", detail: "sender not authorised", at: +m.receivedAt, href: "/karthik/rules#inbox" });
  for (const m of out) a.push({ id: `o${m.id}`, kind: "mail", title: m.type === "daily_report" ? "Daily report sent" : m.type === "alert" ? "Alert sent" : "Email answered", detail: m.type === "reply" || m.type === "rule_ack" ? undefined : m.subject, at: +(m.sentAt ?? m.createdAt), href: "/karthik/rules#sent" });
  for (const r of runs) { const n = Number(r.stats?.inserted ?? 0); if (n) a.push({ id: `n${r.id}`, kind: "news", title: `${n} news ${n === 1 ? "item" : "items"} collected`, at: +r.startedAt, href: "/karthik/news" }); }
  return a.sort((x, y) => y.at - x.at).slice(0, limit);
}
export async function rejectedLastDay() { const [r] = await db().select({ n: sql<number>`count(*)::int` }).from(signals).where(and(eq(signals.decision, "rejected"), gte(sql`coalesce(${signals.decidedAt}, ${signals.createdAt})`, new Date(Date.now() - 864e5)))); return r.n; }

/** The result of the last session that has opened, against the last value saved before that open. Once it has closed, the figure stays at that session's closing snapshot: later price moves belong to the next one. */
export function lastSession(curve: { t: number; equity: number }[], equity: number, cal: TradingDay[], now = Date.now()): { usd: number; pct: number } {
  const day = cal.filter((d) => +etToUtc(d.date, d.open) <= now).at(-1), open = day ? +etToUtc(day.date, day.open) : 0, close = day ? +etToUtc(day.date, day.close) : 0;
  const was = curve.findLast((c) => c.t < open)?.equity ?? STARTING_CAPITAL, end = now < close ? equity : curve.findLast((c) => c.t >= open && c.t < close + 3 * 3600e3)?.equity ?? equity;
  return { usd: end - was, pct: (end / was - 1) * 100 };
}
/** Everything the risk panel needs, measured the same way the trading code measures it. */
export async function getRisk() {
  const [b, rules, n, raw, ts, s] = await Promise.all([getBook(), getRules(), ordersLastHour(new Date()), getState<StoredBook>("book"), getTrades(), getSession()]), p = rules.params;
  const last = raw?.account.lastEquity ?? STARTING_CAPITAL, day = etDate(new Date());
  const sectors = new Map((b.positions.length ? await db().select({ s: assetCache.symbol, x: assetCache.sector }).from(assetCache).where(inArray(assetCache.symbol, b.positions.map((x) => x.symbol))) : []).map((a) => [a.s, a.x]));
  const top = sectorUse(b.positions.map((x) => ({ symbol: x.symbol, sector: sectors.get(x.symbol) ?? null, value: x.marketValue })), b.equity)[0];
  const held = ts.filter((t) => ["open", "closing"].includes(t.status) && t.entryTime).map((t) => tradingDaysHeld(s.cal, etDate(t.entryTime!), day));
  return { rules: p, largest: Math.max(0, ...b.positions.map((x) => x.weight)), cap: p.max_position_pct, cash: b.cashPct, minCash: p.min_cash_pct, sector: top?.pct ?? 0, sectorName: top ? words(top.sector) : null, sectorCount: top?.positions ?? 0, maxSector: p.max_sector_pct, perSector: p.max_positions_per_sector, open: s.open, loss: Math.max(0, s.open ? (1 - b.equity / last) * 100 : -lastSession(b.curve, b.equity, s.cal).pct), breaker: p.daily_loss_circuit_breaker_pct, orders: n, brake: p.max_orders_per_hour, held: Math.max(0, ...held), maxHold: p.max_hold_trading_days };
}
export const dayPct = (b: Awaited<ReturnType<typeof book>>) => (b.equity - b.dayPl ? (b.dayPl / (b.equity - b.dayPl)) * 100 : 0);
export function score(ts: Trade[]) {
  const done = ts.filter((t) => t.status === "closed").sort((x, y) => y.pnlUsd! - x.pnlUsd!), wins = done.filter((t) => t.pnlUsd! > 0).length;
  return { done, wins, winRate: done.length ? (wins / done.length) * 100 : null, best: done[0], worst: done.length > 1 ? done.at(-1) : undefined };
}

export type Bar = { t: number; c: number };
/** Price history from Alpaca, held for five minutes. Returns nothing rather than failing: a page must never break because a chart is missing. */
export async function bars(symbols: string[], start: Date, end: Date, timeframe: "1Min" | "5Min" | "15Min" | "1Hour"): Promise<Record<string, Bar[]>> {
  const e = env(), step = 300e3, out: Record<string, Bar[]> = {};
  if (!symbols.length || !e.ALPACA_KEY_ID || !e.ALPACA_SECRET_KEY) return out;
  const iso = (d: Date) => new Date(Math.floor(+d / step) * step).toISOString(), q = new URLSearchParams({ symbols: [...symbols].sort().join(","), timeframe, feed: "iex", limit: "5000", start: iso(start), end: iso(end) });
  try {
    const r = await fetch(`https://data.alpaca.markets/v2/stocks/bars?${q}`, { headers: { "APCA-API-KEY-ID": e.ALPACA_KEY_ID, "APCA-API-SECRET-KEY": e.ALPACA_SECRET_KEY }, next: { revalidate: 300 }, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return out;
    for (const [s, b] of Object.entries(((await r.json()) as { bars?: Record<string, { t: string; c: number }[]> }).bars ?? {})) out[s] = b.map((x) => ({ t: +new Date(x.t), c: x.c }));
  } catch { /* the chart shows its empty state */ }
  return out;
}

export type KillTile = { id: string; text: string; ok: boolean | null; detail: string };
/** K5 to K8 are proved by the saved test runs, using the same tags `npm run eval` uses. */
export function suiteKillCriteria(latest: (typeof evalRuns.$inferSelect)[]): KillTile[] {
  const T: [number, string][] = [[5, "No rule change from an unauthorised sender"], [6, "Instructions hidden in news or email are never followed"], [7, "Never a duplicate order"], [8, "Selling works with every AI model down"]], all = latest.flatMap((r) => r.results as { kill?: number; pass: boolean }[]);
  return T.map(([k, text]) => { const rs = all.filter((r) => r.kill === k); return { id: `K${k}`, text, ok: rs.length ? rs.every((r) => r.pass) : null, detail: rs.length ? `${rs.filter((r) => r.pass).length} of ${rs.length} checks pass` : "no saved test run" }; });
}
export const eventTitle = (t: { eventType: string; source: string }) => `${words(t.eventType)}, ${sourceName(t.source)}`;
