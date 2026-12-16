/** Plain-word explanations for the evening report, written from records. No model writes these. */
import { clockIst } from "./format";
import { etToUtc } from "./time";
import { words } from "./util";
import { sourceName } from "./view";

type Version = { id: number; patch: object; diffSummary: string };
type Step = { key: string; weight: number; at: Date; tradeId: string | null };
const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);

export function explainVersions(vs: Version[]): { summary: string; text: string }[] {
  return vs.flatMap((v) => {
    const p = v.patch as Record<string, unknown>;
    if (p.stop_mode === "atr") return [{ summary: v.diffSummary, text: `Rules version ${v.id}, for new purchases only. First, at most ${p.max_positions_per_sector} stocks and ${p.max_sector_pct}% of the money may be in one sector, because 3 defence stocks were bought together on 15 December and all fell together. Second, each stop now fits the stock: one that normally moves a lot gets a wider stop and fewer shares, a calm one gets a tighter stop. The money at risk stays about the same on every trade, roughly 0.21% of the account. Stocks already held keep the stops and targets they were bought with.` }];
    if (typeof p.time_exit_et === "string") return [{ summary: v.diffSummary, text: `Rules version ${v.id}. On its last planned day a stock is now sold at ${p.time_exit_et} in the morning, New York time (${clockIst(etToUtc("2026-12-16", p.time_exit_et))} in India), not just before the close. The money is then free for new news in the same session. Stops, targets and the 3-day limit did not change.` }];
    return [];
  });
}

/** From the trust history: where each number stood before this period and where it is now. */
export function explainLearning(steps: Step[], since: Date): string | null {
  const recent = steps.filter((s) => s.at >= since && s.tradeId && /^(source|event):/.test(s.key));
  if (!recent.length) return null;
  const moves = [...new Set(recent.map((s) => s.key))]
    .map((key) => { const own = steps.filter((s) => s.key === key), before = own.findLast((s) => s.at < since || !s.tradeId)?.weight ?? 1; return { key, before, now: own.at(-1)!.weight }; })
    .filter((m) => Math.abs(m.now - m.before) >= 0.005).sort((a, b) => Number(b.key.startsWith("source:")) - Number(a.key.startsWith("source:"))).slice(0, 4);
  if (!moves.length) return null;
  const n = new Set(recent.map((s) => s.tradeId)).size, down = moves.every((m) => m.now < m.before), up = moves.every((m) => m.now > m.before);
  const name = (k: string) => (k.startsWith("source:") ? sourceName(k.slice(7)) : `the news type "${words(k.slice(6))}"`);
  return `What the system learned from ${n} finished ${n === 1 ? "trade" : "trades"}: ${list(moves.map((m) => `trust in ${name(m.key)} went from ${m.before.toFixed(2)} to ${m.now.toFixed(2)}`))}. Trust multiplies the score, so similar stories now need ${down ? "stronger evidence before anything is bought" : up ? "a little less to be bought" : "more evidence where trust fell and less where it rose"}.`;
}
