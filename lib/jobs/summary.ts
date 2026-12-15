import { and, asc, gte, inArray, lte, ne } from "drizzle-orm";
import { db, emailsIn, equitySnapshots, llmCalls, rulesVersions, sourceStatsHistory, trades } from "../db";
import { layout } from "../email";
import { appUrl } from "../env";
import { STARTING_CAPITAL } from "../seed-data";
import { etToUtc, fmtTime, istDate, istToUtc, type TradingDay } from "../time";
import { escapeHtml as h, pct, safeUrl, usd, words } from "../util";
import { closeOf, type Window } from "../window";

export type SummaryKind = "graded" | "run";
const DAY = 864e5, addDay = (d: string, n: number) => new Date(+new Date(`${d}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** The graded week is summed up the next morning at 10:00 India time, the whole run soon after its last close. A late run still sends for five days. */
export function dueSummaries(w: Window, cal: TradingDay[], now: Date): { kind: SummaryKind; key: string }[] {
  const all = [{ kind: "graded" as const, key: `summary:graded:${w.gradedEnd}`, at: istToUtc(addDay(w.gradedEnd, 1), "10:00") }, { kind: "run" as const, key: `summary:run:${w.runEnd}`, at: new Date(+closeOf(cal, w.runEnd) + 20 * 60e3) }];
  return all.filter((x) => now >= x.at && +now - +x.at < 5 * DAY && (x.kind === "graded" || w.runEnd > w.gradedEnd));
}
const r2 = (n: number) => Math.round(n * 100) / 100, short = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
export async function summaryFacts(kind: SummaryKind, w: Window, cal: TradingDay[], now: Date) {
  const last = kind === "graded" ? w.gradedEnd : w.runEnd, from = etToUtc(w.start, "00:00"), to = closeOf(cal, last), until = new Date(Math.min(+now, +to + 12 * 3600e3));
  const [ts, snaps, rules, mail, calls, trust] = await Promise.all([
    db().select().from(trades).where(and(gte(trades.createdAt, from), lte(trades.createdAt, to), inArray(trades.status, ["open", "closing", "closed"]))).orderBy(asc(trades.createdAt)),
    db().select().from(equitySnapshots).where(lte(equitySnapshots.at, new Date(+to + 3600e3))).orderBy(asc(equitySnapshots.at)),
    db().select().from(rulesVersions).where(and(gte(rulesVersions.createdAt, from), lte(rulesVersions.createdAt, until), ne(rulesVersions.createdBy, "seed"))).orderBy(asc(rulesVersions.id)),
    db().select().from(emailsIn).where(and(gte(emailsIn.receivedAt, from), lte(emailsIn.receivedAt, until))), db().select({ at: llmCalls.createdAt, c: llmCalls.costUsdNotional }).from(llmCalls).where(and(gte(llmCalls.createdAt, from), lte(llmCalls.createdAt, until))),
    db().select().from(sourceStatsHistory).where(lte(sourceStatsHistory.at, until)).orderBy(asc(sourceStatsHistory.id))]);
  const done = ts.filter((t) => t.status === "closed" && t.exitTime! <= new Date(+to + 3600e3)).sort((a, b) => b.pnlUsd! - a.pnlUsd!), wins = done.filter((t) => t.pnlUsd! > 0).length, equity = snaps.at(-1)?.equity ?? STARTING_CAPITAL;
  const spy = snaps.filter((s) => s.spyPrice), one = (t: (typeof done)[number] | undefined) => t && { symbol: t.symbol, company: t.companyName ?? t.symbol, why: words(t.eventType), pnl_usd: r2(t.pnlUsd!), pnl_pct: r2(t.pnlPct!), news_url: t.newsUrl };
  const obeyed = mail.filter((m) => m.isAuthorized && m.classification === "rule_change");
  return {
    kind, title: kind === "graded" ? `Anchorline Pilot | Graded window summary: ${short(w.start).replace(/ \w+$/, "")}–${short(last)}` : `Anchorline Pilot (extended run) | Final summary: ${short(w.start)} to ${short(last)}`, from: w.start, to: last, run_end: w.runEnd, as_of: fmtTime(now),
    completed: done.length, target: 20, bought: ts.length, still_open: ts.length - done.length, wins, win_rate_pct: done.length ? Math.round((wins / done.length) * 100) : null,
    equity: r2(equity), pl_usd: r2(equity - STARTING_CAPITAL), pl_pct: r2((equity / STARTING_CAPITAL - 1) * 100), spy_pct: spy.length > 1 ? r2((spy.at(-1)!.spyPrice! / spy[0].spyPrice! - 1) * 100) : null,
    best: one(done[0]), worst: one(done.length > 1 ? done.at(-1) : undefined), rule_requests: obeyed.length, rule_changes: rules.map((x) => ({ at: fmtTime(x.createdAt), by: x.createdBy.startsWith("email:") ? "Karthik, by email" : x.createdBy.startsWith("system:") ? "the system" : "the pilot team", what: x.diffSummary })),
    cost_per_day: [...Map.groupBy(calls, (c) => istDate(c.at)).entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, v]) => ({ day: short(d), usd: Math.round(v.reduce((s, x) => s + x.c, 0) * 1e4) / 1e4 })),
    trust: [...Map.groupBy(trust.filter((t) => t.key.startsWith("source:")), (t) => t.key)].map(([k, v]) => ({ source: k.slice(7), from: r2(v[0].weight), to: r2(v.at(-1)!.weight), trades: v.filter((x) => x.tradeId).length })).filter((x) => x.trades),
  };
}
export type SummaryFacts = Awaited<ReturnType<typeof summaryFacts>>;
const NAME: Record<string, string> = { alpaca_benzinga: "Benzinga", sec_8k: "SEC 8-K filings", globenewswire: "GlobeNewswire", prnewswire: "PR Newswire", businesswire: "Business Wire", fed: "Federal Reserve", finnhub: "Finnhub" };
/** Every figure comes from records. No model writes any of this. */
export function renderSummary(f: SummaryFacts) {
  const pick = (t: SummaryFacts["best"]) => t ? `${t.company} (${t.symbol}), ${t.why}: ${usd(t.pnl_usd)} (${pct(t.pnl_pct)})` : "none yet";
  const lines: [string, string[]][] = [
    ["Result", [`${f.completed} of ${f.target} target trades completed${f.kind === "run" ? " or more" : ""}. ${f.bought} bought${f.still_open ? `, ${f.still_open} still open` : ", nothing still open"}.`, f.win_rate_pct == null ? "No finished trades, so there is no win rate." : `Win rate ${f.win_rate_pct}%: ${f.wins} of ${f.completed} made money.`, `Account value ${usd(f.equity)}: ${usd(f.pl_usd)} (${pct(f.pl_pct)}) since the start${f.spy_pct == null ? "" : `, against ${pct(f.spy_pct)} for the S&P 500 fund SPY`}.`]],
    ["Best trade", [pick(f.best), ...(f.best ? [`News: ${f.best.news_url}`] : [])]], ["Worst trade", [f.worst || !f.best ? pick(f.worst) : "only one trade has finished", ...(f.worst ? [`News: ${f.worst.news_url}`] : [])]],
    ["Rule changes", [`${f.rule_requests} rule ${f.rule_requests === 1 ? "email" : "emails"} received from Karthik.`, ...(f.rule_changes.length ? f.rule_changes.map((r) => `${r.at}, ${r.by}: ${r.what}`) : ["No rule was changed."])]],
    ["Cost per day", f.cost_per_day.length ? f.cost_per_day.map((c) => `${c.day}: $${c.usd.toFixed(4)} notional, $0 billed`) : ["No model calls."]],
    ["Trust in sources", f.trust.length ? f.trust.map((t) => `${NAME[t.source] ?? words(t.source)}: ${t.from.toFixed(2)} to ${t.to.toFixed(2)} after ${t.trades} ${t.trades === 1 ? "trade" : "trades"}`) : ["No finished trade has changed it yet."]],
    ["What happens next", [f.kind === "graded" ? `The graded week is over. The pilot keeps running under the same rules until ${short(f.run_end)} so it can still be reviewed. Those later trades are reported separately.` : "The run has ended. Everything is sold and buying is paused. The dashboard and this mailbox keep working, so questions are still answered."]]];
  if (f.kind === "run") lines[0][1][0] = `${f.completed} trades completed over the whole run. ${f.still_open ? `${f.still_open} still open.` : "Nothing is still open."}`;
  const link = (s: string) => { const u = s.match(/^News: (.+)$/)?.[1], ok = u && safeUrl(u); return ok ? `<a href="${h(ok)}">Read the news</a>` : h(s); }, title = f.title.split(" | ").at(-1)!;
  return { html: layout(`<h2 style="font-size:19px;margin:0 0 4px">${h(title)}</h2><p style="color:#66707c;margin:0">As of ${h(f.as_of)}.</p>${lines.map(([t, l]) => `<h3 style="margin:22px 0 6px;font-size:16px">${h(t)}</h3>${l.map((x) => `<p style="margin:4px 0">${link(x)}</p>`).join("")}`).join("")}<p><a href="${h(`${appUrl()}/karthik`)}">Open the live dashboard</a></p>`),
    text: [`${title} (as of ${f.as_of})`, ...lines.map(([t, l]) => `${t.toUpperCase()}\n${l.join("\n")}`), `Dashboard: ${appUrl()}/karthik`, "Paper-trading pilot. Simulated money. Not investment advice."].join("\n\n") };
}
