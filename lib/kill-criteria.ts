import { ne } from "drizzle-orm";
import { db, equitySnapshots, rulesVersions, trades } from "./db";
import { book } from "./view";
export type Live = { id: string; text: string; ok: boolean | null; detail: string };
/** Checked against what really happened in the account, not against test data. */
export async function liveKillCriteria(): Promise<Live[]> {
  const [ts, snaps, b, rv] = await Promise.all([db().select().from(trades).where(ne(trades.status, "entry_failed")), db().select().from(equitySnapshots), book(), db().select().from(rulesVersions)]);
  const cap = (id: number) => Number(rv.find((r) => r.id === id)?.params.max_position_pct ?? 10);
  const none = ts.length ? "" : "no trades yet", now = new Date();
  const bare = ts.filter((t) => !t.newsUrl || !t.evidenceQuote), heavy = ts.filter((t) => t.targetWeightPct > cap(t.rulesVersionId)), late = ts.filter((t) => t.entryTime && (t.exitTime ?? now) > t.plannedExitBy), minCash = Math.min(b.cash, ...snaps.map((s) => s.cash)), top = Math.max(0, ...b.positions.map((p) => p.weight));
  return [{ id: "K1", text: "Every trade has a news link and a quote", ok: ts.length ? !bare.length : null, detail: none || `${ts.length - bare.length} of ${ts.length}` }, { id: "K2", text: "No position above the one-stock limit at entry (10% unless Karthik changed it)", ok: ts.length ? !heavy.length : null, detail: none || `largest at entry ${Math.max(...ts.map((t) => t.targetWeightPct)).toFixed(1)}%, largest now ${top.toFixed(1)}%` }, { id: "K3", text: "Cash never negative", ok: b.live ? minCash >= 0 : null, detail: b.live ? `lowest seen $${minCash.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : "broker not read yet" }, { id: "K4", text: "Nothing held past its deadline", ok: ts.length ? !late.length : null, detail: none || `${late.length} late` }];
}
