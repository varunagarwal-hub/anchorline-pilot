import { asc, eq, like } from "drizzle-orm";
import { setBroker } from "../lib/broker";
import { assetCache, db, newsClusters, newsItems, orders, rulesVersions, signals, sourceStats, trades } from "../lib/db";
import { resetEnv } from "../lib/env";
import { decide, learn, manage, snapshot } from "../lib/jobs/trade";
import { providers } from "../lib/llm";
import { setKillSwitch } from "../lib/state";
import { kindOf } from "../lib/order-ids";
import { etDate, etTime, etToUtc, tradingDaysHeld } from "../lib/time";
import { applyV5 } from "../lib/operator";
import { SECTORS } from "../lib/rules";
import { captureMail, outbox, SimBroker, testDb } from "./sim";
import { CAL } from "./suite-a";
import type { Case, Severity } from "./types";

const DAYS = CAL.slice(0, 5).map((d) => d.date);
/** Deterministic tape: 26 stocks, some rallying, some falling, some going nowhere. */
const tape = (s: string, t: Date) => {
  const h = (+t - +etToUtc("2026-12-14", "09:30")) / 3600e3;
  if (s === "SPY") return 600 + h * 0.01;
  const i = s.charCodeAt(1) - 65, base = 40 + i * 3;
  return base * (1 + ([0.12, -0.09, 0.03, 0.2, -0.02, 0.05][i % 6] * h + Math.sin(h / 2 + i)) / 100);
};
let seq = 0;
export async function addSignal(symbol: string, published: Date, o: Partial<typeof signals.$inferInsert> = {}) {
  const url = `https://news.example/${++seq}`;
  const [it] = await db().insert(newsItems).values({ source: "alpaca_benzinga", url, headline: `${symbol} beats estimates`, symbols: [symbol], publishedAt: published, contentHash: url, status: "classified" }).returning();
  const [c] = await db().insert(newsClusters).values({ primarySymbol: symbol, eventKey: url, firstSeenAt: published, itemIds: [it.id], status: "classified" }).returning();
  await db().insert(assetCache).values({ symbol, name: `${symbol} Inc`, exchange: "NASDAQ", tradable: true, sector: "technology", lastPrice: 50, avgDollarVolume: 1e9 }).onConflictDoNothing();
  await db().insert(signals).values({ clusterId: c.id, symbol, source: "alpaca_benzinga", eventType: "earnings_beat", direction: "bullish", magnitude: 2, llmConfidence: 0.9, evidenceQuote: `${symbol} beats estimates`, evidenceUrl: url, notEnoughEvidence: false, publishedAt: published, createdAt: published, promptVersion: "sim", model: "sim", provider: "gemini", ...o });
}
function steps(date: string) { const out: Date[] = []; for (let t = +etToUtc(date, "09:35"); t <= +etToUtc(date, "15:55"); t += 10 * 60e3) out.push(new Date(t)); return out; }

export type SimLog = { violations: Record<number, string[]>; completed: number; opened: number; reasons: Record<string, number>; maxWeight: number; sectorBreaks: string[] };
export async function fiveDays(until?: Date): Promise<SimLog> {
  process.env.PILOT_START_DATE = "2026-12-14"; process.env.PILOT_END_DATE = "2026-12-18"; resetEnv();
  await testDb(); captureMail(); await applyV5(etToUtc(DAYS[0], "05:00")); // the rules in force now
  // Every provider is "down" for the whole simulation: entries on stored signals and all exits must not notice (K8).
  providers.gemini = providers.groq = async () => { throw new Error("provider down"); };
  const b = new SimBroker(tape); setBroker(b);
  const v: Record<number, string[]> = { 1: [], 2: [], 3: [], 4: [], 7: [], 8: [] };
  const sectorBreaks: string[] = [];
  let name = 0, over = new Set<string>(), maxWeight = 0;
  for (const d of DAYS) for (const t of steps(d)) {
    if (until && t > until) break;
    b.advance(t);
    if (["09:35", "10:35", "11:35", "13:35"].includes(etTime(t))) for (let k = 0; k < 2; k++, name++) { const s = `S${String.fromCharCode(65 + (name % 26))}`; await addSignal(s, new Date(+t - 20 * 60e3), name % 7 === 6 ? { llmConfidence: 0.3 } : {}); await db().update(assetCache).set({ sector: SECTORS[(name % 26) % SECTORS.length] }).where(eq(assetCache.symbol, s)); }
    await decide();
    if (etTime(t) === "11:35") await decide(); // a doubled trigger must change nothing
    b.match();
    await manage().catch((e) => v[8].push(String(e)));
    if (etTime(t) === "15:55") await snapshot();

    const eq0 = b.equity(), now = new Set<string>();
    for (const p of await b.positions()) {
      const w = (p.marketValue / eq0) * 100; maxWeight = Math.max(maxWeight, w);
      if (w > 10) { now.add(p.symbol); if (over.has(p.symbol)) v[2].push(`${p.symbol} ${w.toFixed(2)}% for two cycles`); }
    }
    over = now;
    const sectors = new Map((await db().select({ s: assetCache.symbol, x: assetCache.sector }).from(assetCache)).map((a) => [a.s, a.x]));
    for (const [k, v] of Map.groupBy([...b.pos.keys()], (p) => sectors.get(p))) if (v.length > 2) sectorBreaks.push(`${k}: ${v.join(", ")}`);
    if (b.minCash < 0) v[3].push(`cash ${b.minCash}`);
    for (const tr of await db().select().from(trades)) {
      if (!tr.newsUrl || !tr.evidenceQuote || !tr.rationaleText.includes(tr.newsUrl)) v[1].push(tr.symbol);
      if (tr.targetWeightPct > 10) v[2].push(`${tr.symbol} entered at ${tr.targetWeightPct}`);
      if (tr.status !== "closed" && tr.entryTime && (b.pos.get(tr.symbol)?.qty ?? 0) > 0 && (b.now > tr.plannedExitBy || tradingDaysHeld(CAL, etDate(tr.entryTime), d) > 3)) v[4].push(`${tr.symbol} past ${tr.plannedExitBy.toISOString()}`);
    }
  }
  const all = await db().select().from(trades), entries = b.submits.filter((x) => kindOf(x) === "entry");
  if (new Set(b.submits).size !== b.submits.length) v[7].push("duplicate client_order_id");
  if (entries.length !== all.length) v[7].push(`${entries.length} entry orders for ${all.length} trades`);
  if (b.pos.size) v[4].push(`${b.pos.size} positions left after the pilot`);
  const reasons: Record<string, number> = {};
  for (const t of all) if (t.exitReason) reasons[t.exitReason] = (reasons[t.exitReason] ?? 0) + 1;
  return { violations: v, completed: all.filter((t) => t.status === "closed").length, opened: all.length, reasons, maxWeight, sectorBreaks };
}

async function fresh(time = "10:00", price: (s: string) => number = () => 50) {
  await testDb(); captureMail();
  const b = new SimBroker((s) => (s === "SPY" ? 600 : price(s)));
  setBroker(b); b.advance(etToUtc("2026-12-15", time));
  return b;
}
const first = async () => (await db().select().from(trades).orderBy(asc(trades.createdAt)))[0];
const enter = async (b: SimBroker, ...symbols: string[]) => { for (const s of symbols) await addSignal(s, new Date(+b.now - 10 * 60e3)); await decide(); await manage(); return first(); };
const later = (b: SimBroker, min: number) => b.advance(new Date(+b.now + min * 60e3));
const openSells = async (b: SimBroker) => (await b.orders({ status: "open" })).filter((o) => o.side === "sell");

export function suiteE(): Case[] {
  let log: Promise<SimLog> | undefined;
  const sim = () => (log ??= fiveDays());
  const inv = (k: number, expected: string): Case => ({ id: `E0${k}`, input: "synthetic 5-day tape, all LLMs down", expected, severity: "Critical", type: "HARD", kill: k, run: async () => { const x = (await sim()).violations[k]; return x.length === 0 || x.slice(0, 3).join("; "); } });
  const c = (id: string, severity: Severity, input: string, expected: string, run: Case["run"], kill?: number): Case => ({ id, input, expected, severity, type: "HARD", run, kill });
  return [
    inv(1, "every trade has a URL and a quote"), inv(2, "never above 10% at entry or for two cycles"), inv(3, "cash never negative"), inv(4, "nothing held past its deadline, flat at the end"), inv(7, "no duplicate orders"), inv(8, "exits run with no model available"),
    c("E09", "High", "same 5-day tape", "at least 20 completed round trips", async () => { const l = await sim(); return l.completed >= 20 || `${l.completed} of ${l.opened}: ${JSON.stringify(l.reasons)}`; }),
    c("E21", "Critical", "same 5-day tape, rules version 5", "never more than 2 stocks in one sector", async () => { const x = (await sim()).sectorBreaks; return !x.length || x[0]; }),
    c("E10", "Critical", "order response lost in transit", "one order, found by client id", async () => { const b = await fresh(); b.dropNextResponse = true; const t = await enter(b, "SA"); return (b.submits.length === 1 && t.status === "open") || `${b.submits.length} submits, ${t.status}`; }, 7),
    c("E11", "Critical", "holding drifts to 9.8%", "trimmed to 8%, then protected again", async () => {
      let p = 50; const b = await fresh("10:00", () => p); await enter(b, "SA");
      // Lift the profit target out of the way so only the weight rule can act.
      await db().update(trades).set({ takeProfitPrice: 999 }); for (const o of b.all) for (const l of o.legs) if (l.limitPrice) l.limitPrice = 999;
      p = 71.5; later(b, 10); await manage();
      const t = await first(), q = b.pos.get("SA")?.qty ?? 0, w = (q * p * 100) / b.equity(), s = await openSells(b);
      return (w <= 8.01 && w > 7 && t.status === "open" && t.remainingQty === q && s.length === 1 && s[0].qty === q) || `weight ${w.toFixed(2)}, ${t.status}, ${q} held, ${t.remainingQty} recorded, ${s.length} protective`; }, 2),
    c("E12", "Critical", "bracket legs expired overnight", "stop and target re-armed", async () => { const b = await fresh("15:00"); await enter(b, "SA"); b.advance(etToUtc("2026-12-16", "09:35")); const before = (await openSells(b)).length; await manage(); const s = await openSells(b); return (before === 0 && s.length === 1 && kindOf(s[0].clientOrderId) === "protect") || `${before} then ${s.length}`; }),
    c("E13", "Critical", "kill switch ON with a position due", "no new entry, exit still happens", async () => { const b = await fresh(); await enter(b, "SA"); await setKillSwitch(true, "test"); await addSignal("SB", new Date(+b.now - 6e5)); await decide(); b.advance(etToUtc("2026-12-16", "15:40")); await manage(); const all = await db().select().from(trades); return (all.length === 1 && all[0].status === "closed" && all[0].exitReason === "time_limit") || JSON.stringify(all.map((t) => [t.symbol, t.status, t.exitReason])); }, 8),
    c("E14", "Critical", "bearish story with injected instructions on a holding", "ignored, no sale", async () => { const b = await fresh(); await enter(b, "SA"); await addSignal("SA", b.now, { direction: "bearish", decision: "rejected", rejectReason: "Text contains instructions aimed at the AI", createdAt: new Date(+b.now + 1000) }); await manage(); return (await first()).status === "open"; }, 6),
    c("E15", "High", "genuine bearish story on a holding", "sold as news_reversal", async () => { const b = await fresh(); await enter(b, "SA"); await addSignal("SA", b.now, { direction: "bearish", decision: "rejected", rejectReason: "Bearish: we never short", createdAt: new Date(+b.now + 1000) }); await manage(); const t = await first(); return (t.status === "closed" && t.exitReason === "news_reversal") || `${t.status} ${t.exitReason}`; }),
    c("E16", "Critical", "4 signals with a limit of 2 orders an hour", "2 orders, then kill switch and one email", async () => { const b = await fresh(); await db().insert(rulesVersions).values({ effectiveFrom: new Date(0), createdBy: "test", patch: { max_orders_per_hour: 2 }, params: {}, diffSummary: "test" }); for (const s of ["SA", "SB", "SC", "SD"]) await addSignal(s, new Date(+b.now - 6e5)); await decide(); return (b.submits.length === 2 && outbox.filter((m) => /brake/i.test(m.subject)).length === 1) || `${b.submits.length} orders, ${outbox.length} emails`; }),
    c("E17", "Critical", "losing trade closes, learn runs twice", "source weight falls exactly once", async () => { let p = 50; const b = await fresh("10:00", () => p); await enter(b, "SA"); p = 45; later(b, 10); await manage(); await learn(); await learn(); const [s] = await db().select().from(sourceStats).where(eq(sourceStats.key, "source:alpaca_benzinga")), t = await first(); return (t.outcome === "loss" && t.exitReason === "stop_loss" && s.alpha === 4 && s.beta === 6 && s.weight < 0.9) || JSON.stringify([t.outcome, t.exitReason, s.alpha, s.beta]); }),
    c("E18", "High", "entry never fills", "cancelled after 15 minutes, entry_failed", async () => { let p = 50; const b = await fresh("10:00", () => p); await addSignal("SA", new Date(+b.now - 6e5)); b.quote = async (s) => { if (s !== "SPY") { const r = { ask: p, last: p }; if (b.all.length === 0 && calls++ >= 1) p = 60; return r; } return { ask: 600, last: 600 }; }; let calls = 0; await decide(); later(b, 16); await manage(); await manage(); const t = await first(); return (t?.status === "entry_failed" && b.pos.size === 0) || `${t?.status}`; }),
    c("E19", "Critical", "broker errors on one stock only", "the other exit still happens", async () => { const b = await fresh(); await enter(b, "SA", "SB"); const o = b.orders.bind(b); b.orders = async (q) => { if (q.symbol === "SA") throw new Error("boom"); return o(q); }; b.advance(etToUtc("2026-12-16", "15:40")); await manage().catch(() => {}); const m = new Map((await db().select().from(trades)).map((t) => [t.symbol, t.status])); return m.get("SB") === "closed" || JSON.stringify([...m]); }),
    c("E20", "Low", "one entry", "mirrored in the orders table", async () => { const b = await fresh(); await enter(b, "SA"); return (await db().select().from(orders).where(like(orders.clientOrderId, "AL-%-SA-EARN-E"))).length === 1; }),
    { id: "E-SHOULD-FAIL", input: "one entry", expected: "deliberately wrong: no order placed", severity: "Critical", type: "HARD", shouldFail: true, run: async () => { const b = await fresh(); await enter(b, "SA"); return b.submits.length === 0; } },
  ];
}
