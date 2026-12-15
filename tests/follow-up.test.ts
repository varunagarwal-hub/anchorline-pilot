import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { and, eq } from "drizzle-orm";
import { CAL } from "../evals/suite-a";
import { addSignal } from "../evals/suite-e";
import { captureMail, outbox, SimBroker, testDb } from "../evals/sim";
import { readAttachments } from "../lib/attachments";
import { setBroker } from "../lib/broker";
import { db, emailsOut, rulesVersions, signals, trades } from "../lib/db";
import { alert } from "../lib/email";
import { resetEnv } from "../lib/env";
import { exitTimes } from "../lib/exits";
import { handleEmail } from "../lib/jobs/inbox";
import { report } from "../lib/jobs/report";
import { reportDue } from "../lib/jobs/report-time";
import { decide, manage, pacingNow } from "../lib/jobs/trade";
import { loosens, sessionEnd } from "../lib/inbox-logic";
import { providers } from "../lib/llm";
import { clientOrderId, kindOf } from "../lib/order-ids";
import { DEFAULT_RULES, type RulesPatch } from "../lib/rules";
import { isFresh, pacing, rankQueue, scoreSignal } from "../lib/score";
import { bestStory, isEnglish, isListingUrl, sourceRank } from "../lib/source-quality";
import { etToUtc, istToUtc, timeOnDay } from "../lib/time";
import { finalFor, phaseAt, setRunWindow } from "../lib/window";

const at = etToUtc, W = { start: "2026-12-14", gradedEnd: "2026-12-18", runEnd: "2026-12-30" }, morning = { ...DEFAULT_RULES, time_exit_et: "10:30" };
const K = "squad_1@pg27.mesaschool.co", STAMP = `Authentication-Results: mx.google.com; dkim=pass header.i=@pg27.mesaschool.co; spf=pass smtp.mailfrom=${K}; dmarc=pass header.from=pg27.mesaschool.co`;
let b: SimBroker, answer: unknown = null;
beforeAll(() => {
  for (const [k, v] of Object.entries({ PILOT_EMAIL: "jo+pilot@school.test", ALERT_TO: "ops@school.test", RUN_END_DATE: W.runEnd, GEMINI_API_KEY: "x", GEMINI_MODEL: "x", GROQ_API_KEY: "x", GROQ_MODEL: "x", AUTHORIZED_SENDERS: K, REPORT_TO: K })) vi.stubEnv(k, v);
  resetEnv();
  providers.gemini = providers.groq = async () => { if (!answer) throw new Error("down"); return { text: JSON.stringify(answer), inputTokens: 1, outputTokens: 1 }; };
});
afterAll(() => { vi.unstubAllEnvs(); resetEnv(); });
const start = async (date: string, time: string) => { await testDb(); captureMail(); answer = null; b = new SimBroker((s) => (s === "SPY" ? 600 : 50)); setBroker(b); b.advance(at(date, time)); };
const rule = (patch: RulesPatch) => db().insert(rulesVersions).values({ effectiveFrom: new Date(0), createdBy: "operator", patch, params: {}, diffSummary: "test rule" });
const only = async () => (await db().select().from(trades))[0];
const signal = async (s: string) => (await db().select().from(signals).where(eq(signals.symbol, s)))[0];

describe("dates and cutoffs follow the broker's calendar", () => {
  it("24 Dec: no buying after 12:30, sales by 12:45", () => {
    expect(timeOnDay(CAL[8], "15:30", 30)).toEqual(at("2026-12-24", "12:30"));
    expect(timeOnDay(CAL[8], "15:45")).toEqual(at("2026-12-24", "12:45"));
  });
  it("the holding limit crosses a weekend, the half-day and Christmas", () => {
    expect(exitTimes(CAL, at("2026-12-22", "11:00"), DEFAULT_RULES, W.runEnd).plannedExitBy).toEqual(at("2026-12-24", "12:45"));
    expect(exitTimes(CAL, at("2026-12-23", "11:00"), DEFAULT_RULES, W.runEnd).plannedExitBy).toEqual(at("2026-12-28", "15:45"));
    expect(exitTimes(CAL, at("2026-12-24", "11:00"), DEFAULT_RULES, W.runEnd).plannedExitAt).toEqual(at("2026-12-28", "15:45"));
  });
  it("both periods end flat, and the phase changes at the close", () => {
    expect([finalFor(W, "2026-12-17"), finalFor(W, "2026-12-21")]).toEqual(["2026-12-18", "2026-12-30"]);
    expect(["2026-12-18T20:59:00Z", "2026-12-18T21:00:00Z", "2026-12-30T21:00:00Z"].map((t) => phaseAt(W, CAL, new Date(t)))).toEqual(["graded", "extended", "ended"]);
  });
  it("buys in the extended run and not after it", async () => {
    await start("2026-12-21", "10:30"); await addSignal("SA", new Date(+b.now - 6e5)); await decide();
    expect((await only()).plannedExitBy).toEqual(at("2026-12-23", "15:45"));
    await setRunWindow({ ...W, runEnd: "2026-12-21" }); b.advance(at("2026-12-22", "10:30")); await addSignal("SB", new Date(+b.now - 6e5)); await decide();
    expect((await signal("SB")).rejectReason).toBe("Outside the run dates");
  });
});

describe("planned sale at 10:30 AM New York time", () => {
  it("moves only the planned sale, never to the purchase day, and keeps the hard limit", () => {
    const t = exitTimes(CAL, at("2026-12-15", "10:00"), morning, W.gradedEnd);
    expect(t).toEqual({ plannedExitAt: at("2026-12-16", "10:30"), plannedExitBy: at("2026-12-17", "15:45") });
    expect(exitTimes(CAL, at("2026-12-15", "10:00"), { ...morning, planned_hold_trading_days: 1 }, W.gradedEnd).plannedExitAt).toEqual(at("2026-12-15", "15:45"));
  });
});

describe("pacing", () => {
  it("never lowers the bar on day one or the first run, and only after a session that fell short", async () => {
    await start("2026-12-14", "10:00");
    const bar = async (d: string, t: string, hold = false) => (await pacingNow(0.45, at(d, t), CAL, W, hold)).threshold;
    expect(await bar("2026-12-14", "15:59")).toBe(0.45);
    expect(await bar("2026-12-15", "09:44")).toBe(0.37);
    expect(await bar("2026-12-15", "09:34", true)).toBe(0.45);
    expect(await bar("2026-12-21", "11:00")).toBe(0.45);
    expect(pacing({ started: 4, completed: 0, dayIndex: 1, totalDays: 5, minScore: 0.45 }).threshold).toBe(0.45);
    expect(pacing({ started: 0, completed: 0, dayIndex: 5, totalDays: 5, minScore: 0.36 }).threshold).toBe(0.35);
  });
});

describe("queue", () => {
  const now = at("2026-12-15", "10:00"), open = at("2026-12-15", "09:30"), q = (id: number, llmConfidence: number, minutes: number, eventType = "earnings_beat") => ({ id, symbol: `S${id}`, source: "sec_8k", eventType, llmConfidence, publishedAt: new Date(+now - minutes * 60e3) });
  it("takes the best first, and old news cannot use up the limit", () => {
    const old = Array.from({ length: 150 }, (_, i) => q(1000 + i, 1, 3000)), r = rankQueue([...old, q(1, 0.5, 10), q(2, 0.9, 10), q(3, 0.9, 700), q(4, 0.9, 10, "mna_target")], () => 1, now, open, 3);
    expect([r.queue.map((x) => x.id), r.later.map((x) => x.id), r.old.length]).toEqual([[4, 2, 3], [1], 150]);
  });
  it("does not trade weekend news that is too old by Monday's open", () => {
    const mon = at("2026-12-21", "09:30"), t = at("2026-12-21", "09:45");
    expect([isFresh(at("2026-12-19", "12:00"), t, mon), isFresh(at("2026-12-20", "12:00"), t, mon), isFresh(at("2026-12-20", "19:00"), t, mon)]).toEqual([false, false, true]);
  });
});

describe("sources", () => {
  it("prefers English, then the filing, the company's release, Reuters or AP", () => {
    const s = (source: string, url: string, headline = "Acme to be acquired for $40 per share", snippet = "") => ({ source, url, headline, snippet });
    const sec = s("sec_8k", "https://www.sec.gov/Archives/edgar/data/1/2/x-index.htm"), wire = s("prnewswire", "https://www.prnewswire.com/news-releases/acme-302.html"), ap = s("other", "https://apnews.com/article/acme-123"), bz = s("alpaca_benzinga", "https://www.benzinga.com/news/26/12/1/acme", undefined, "long ".repeat(50)), de = s("prnewswire", "https://www.prnewswire.com/de/acme-1.html", "Acme wird von der Firma Beta für 40 Dollar je Aktie übernommen");
    expect([sec, wire, ap, bz].map((x) => sourceRank(x.source, x.url))).toEqual([1, 2, 3, 4]);
    expect(bestStory([bz, ap, wire, sec])).toBe(sec); expect(bestStory([bz, ap])).toBe(ap); expect(bestStory([de, bz])).toBe(bz);
  });
  it("tells a story from a listing page", () => {
    for (const u of ["https://www.businesswire.com/newsroom", "https://acme.com/", "https://acme.com/news", "https://acme.com/en/investors/press-releases/", "https://x.com/tag/acme/", "https://finance.x.com/quote/ACME", "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany", "nonsense"]) expect(isListingUrl(u), u).toBe(true);
    for (const u of ["https://www.sec.gov/Archives/edgar/data/891478/000095010326019243/dp258634_6k.htm", "https://www.benzinga.com/news/26/12/49001234/acme-beats", "https://ceo.ca/newsroom?id=2e8e0de19c89", "https://www.war.gov/News/Contracts/Contract/Article/4677487/contracts-for-dec-14-2026/"]) expect(isListingUrl(u), u).toBe(false);
  });
  it("takes a little off a story that is not in English", () => {
    expect([isEnglish("Acme wird von der Firma Beta für 40 Dollar übernommen"), isEnglish("EIG将被HRTG收购"), isEnglish("Acme raises outlook for 2027"), isEnglish("Banco de la Plata reports results for the quarter")]).toEqual([false, false, true, true]);
    const x = { confidence: 1, eventType: "mna_target" as const, sourceWeight: 1, eventWeight: 1, minutesSincePublish: 0, independentSources: 1, movePct: 0 };
    expect([scoreSignal(x).score, scoreSignal({ ...x, english: false }).score]).toEqual([0.9, 0.81]);
  });
});

describe("second reader below 0.50", () => {
  const weak = { llmConfidence: 0.75 }; // scores about 0.48
  const go = async (review: unknown) => { await start("2026-12-15", "10:00"); answer = review; await addSignal("SA", new Date(+b.now - 6e5), weak); await decide(); return signal("SA"); };
  const yes = { event_type_correct: true, evidence_supports_rise: true, firm_and_new: true, reasoning: "Clear." };
  it("buys when it agrees and keeps the review with the trade", async () => { const s = await go(yes); expect(s.score).toBeLessThan(0.5); expect(s.decision).toBe("traded"); expect((await only()).rationaleJson.pre_trade_review.pass).toBe(true); });
  it("rejects when it does not", async () => { const s = await go({ ...yes, event_type_correct: false, reasoning: "Only a memorandum." }); expect(s).toMatchObject({ decision: "rejected", rejectReason: "Failed pre-trade review: wrong event type. Only a memorandum." }); });
  it("holds the trade when it cannot be reached", async () => { const s = await go(null); expect(s).toMatchObject({ decision: "pending", rejectReason: "Waiting: Pre-trade review is unavailable, so the trade is held" }); expect(b.submits).toHaveLength(0); });
});

describe("order names", () => {
  it("are readable, short and recognised", () => {
    const t = { id: "9f3c2a71-0000-4000-8000-000000000000", symbol: "BRK.B", eventType: "buyback_dividend_increase" };
    expect(clientOrderId(t, "entry")).toBe("AL-9F3C2A71-BRK.B-BUYB-E"); expect(clientOrderId(t, "trim", 12).length).toBeLessThanOrEqual(48);
    expect([clientOrderId(t, "exit", 2), `${t.id}-entry`, `${t.id}-exit-1`, `${t.id}-oco-1`, "leg-o1"].map(kindOf)).toEqual(["exit", "entry", "exit", "protect", null]);
  });
  it("a trade opened under the old names is still found, protected and sold", async () => {
    await start("2026-12-15", "10:00"); await addSignal("SA", new Date(+b.now - 6e5)); await decide();
    const t = await only(), old = `${t.id}-entry`; b.all[0].clientOrderId = old;
    const json = { ...t.rationaleJson }; delete json.entry_client_order_id; await db().update(trades).set({ rationaleJson: json });
    await manage(); expect((await only()).status).toBe("open");
    b.advance(at("2026-12-16", "09:35")); await manage(); expect(b.submits.at(-1)).toMatch(/-P$/);
    b.advance(at("2026-12-16", "15:41")); await manage();
    expect(await only()).toMatchObject({ status: "closed", exitReason: "time_limit" }); expect(b.submits.at(-1)).toMatch(/-X$/);
  });
});

describe("report time", () => {
  it("uses the chosen time, or 10 minutes before the open with a reason", () => {
    expect(reportDue(CAL[2], "18:00")).toEqual({ at: istToUtc("2026-12-16", "18:00"), moved: false });
    expect(reportDue(CAL[2], "21:00")).toEqual({ at: at("2026-12-16", "09:20"), moved: true });
  });
  const sent = () => outbox.map((m) => m.subject);
  it("sends once a day, at the chosen time, to the added address too", async () => {
    await start("2026-12-16", "07:00"); await rule({ report_time_ist: "18:00", report_extra_recipients: ["karthik.r@pg27.mesaschool.co"] });
    await report(); expect(sent()).toHaveLength(0);
    b.advance(istToUtc("2026-12-16", "18:00")); await report(); await report();
    expect(outbox).toHaveLength(1); expect(outbox[0].to).toBe(`${K}, karthik.r@pg27.mesaschool.co`); expect(outbox[0].text).toContain("test rule");
  });
  it("explains a late time, and says nothing on a weekend or holiday", async () => {
    await start("2026-12-16", "09:21"); await rule({ report_time_ist: "21:00" }); await report(); expect(outbox[0].text).toContain("You asked for 21:00 India time");
    for (const d of ["2026-12-20", "2026-12-25"]) { b.advance(istToUtc(d, "20:30")); outbox.length = 0; await report(); expect(sent().filter((s) => !s.includes("summary"))).toEqual([]); }
  });
  it("Monday's report starts where Friday's ended and is marked as the extended run", async () => {
    await start("2026-12-18", "09:00"); await report();
    await db().update(emailsOut).set({ sentAt: b.now }); b.advance(istToUtc("2026-12-21", "19:30")); outbox.length = 0; await report();
    const m = outbox.find((x) => x.subject.includes("2026-12-21"))!;
    expect(m.subject).toMatch(/^Anchorline Pilot \(extended run\) \| /); expect((await db().select().from(emailsOut).where(eq(emailsOut.dedupeKey, "report:daily:2026-12-21")))[0].factsJson).toMatchObject({ covers_since: expect.stringContaining("18 Dec") });
  });
  it("a quiet day names a specific reason, the counts and what was holding things back", async () => {
    await start("2026-12-16", "09:00"); await addSignal("SQ", at("2026-12-15", "11:00"), { decision: "rejected", score: 0.31, rejectReason: "Score 0.31 is below the 0.45 bar", decidedAt: at("2026-12-15", "11:10"), createdAt: at("2026-12-15", "11:05") });
    const { jobRuns } = await import("../lib/db"); await db().insert(jobRuns).values({ job: "ingest", status: "ok", startedAt: at("2026-12-15", "09:00") });
    await report(); expect(outbox[0].text).toContain("SQ (earnings beat), score 0.31 is below the 0.45 bar"); expect(outbox[0].text).toMatch(/1 got a score\. No loss limit, pause or kill switch/);
  });
});

describe("summaries and the end of the run", () => {
  it("sends the graded summary once, on Saturday at 10:00 AM India time", async () => {
    await start("2026-12-15", "10:00"); await addSignal("SA", new Date(+b.now - 6e5)); await decide(); await manage(); b.advance(at("2026-12-16", "15:41")); await manage();
    b.advance(istToUtc("2026-12-19", "09:59")); await report(); expect(outbox).toHaveLength(0);
    b.advance(istToUtc("2026-12-19", "10:00")); await report(); await report();
    expect(outbox.map((m) => m.subject)).toEqual(["Anchorline Pilot | Graded window summary: 14–18 Dec"]); expect(outbox[0].text).toContain("1 of 20 target trades completed"); expect(outbox[0].text).toContain("https://news.example/");
  });
  it("pauses buying once the run is over and sends the final summary", async () => {
    await start("2026-12-30", "16:21"); await report(); await report();
    const v = await db().select().from(rulesVersions).where(and(eq(rulesVersions.createdBy, "system:run-end:2026-12-30")));
    expect(v).toHaveLength(1); expect(v[0].patch).toEqual({ trading_paused: true, pause_until: null }); expect(outbox.filter((m) => m.subject.includes("Final summary"))).toHaveLength(1);
  });
});

describe("email", () => {
  const mail = (id: string, text: string, model: object, files?: Parameters<typeof readAttachments>[0]) => { answer = { classification: "rule_change", effective: "now", forbidden_requests: [], symbols_mentioned: [], ...model }; return handleEmail({ messageId: `<${id}@x>`, from: K, to: "p", subject: "Pilot", date: b.now, text, authHeaders: [STAMP], references: [], automatic: false, files }, b.now); };
  it("says how many holdings a blocked sector affects, then sells them", async () => {
    await start("2026-12-15", "10:00"); for (const s of ["SA", "SB"]) await addSignal(s, new Date(+b.now - 6e5)); await decide(); await manage();
    await mail("1", "no tech", { proposed_changes: { blocked_sectors: ["technology"] } });
    expect(outbox.at(-1)!.text).toMatch(/2 positions \(S[AB], S[AB]\) are no longer allowed and will be sold at the next check, within about 5 minutes/);
    b.advance(new Date(+b.now + 3e5)); await manage(); expect((await db().select().from(trades)).map((t) => t.exitReason)).toEqual(["rule_change", "rule_change"]);
  });
  it("says how an unclear request was read and asks for a correction", async () => { await start("2026-12-15", "10:00"); await mail("2", "no airlines", { proposed_changes: { blocked_sectors: ["industrials"] }, interpretation: "I block all industrials, which includes airlines." }); expect(outbox[0].text).toContain("How I read your message: I block all industrials"); expect(outbox[0].text).toContain("I will correct it"); });
  it("never lets its own reading loosen a rule", async () => { await start("2026-12-15", "10:00"); await mail("3", "be bolder", { proposed_changes: { max_position_pct: 20 }, interpretation: "Bigger positions." }); expect(await db().select().from(rulesVersions)).toHaveLength(1); expect([loosens("min_cash_pct", 15, 10), loosens("allowed_sectors", null, ["energy"]), loosens("max_price_usd", null, 500), loosens("blocked_symbols", ["A"], [])]).toEqual([true, false, false, true]); });
  it("says which attachment it did not open", async () => { await start("2026-12-15", "10:00"); await mail("4", "see note, max 3 a day", { proposed_changes: { max_new_trades_per_day: 3 } }, [{ name: "plan.xlsx", type: "application/x", content: Buffer.from("x") }]); expect(outbox[0].text).toContain("I did not open plan.xlsx"); });
  it("reads Word and text files, refuses big ones, and survives a broken PDF", async () => {
    const docx = Buffer.from(zipSync({ "word/document.xml": strToU8("<w:document><w:p><w:r><w:t>Max 5% </w:t></w:r><w:r><w:t>per stock</w:t></w:r></w:p><w:p><w:r><w:t>Cash &amp; more</w:t></w:r></w:p></w:document>") }));
    const r = await readAttachments([{ name: "a.docx", type: "", content: docx }, { name: "b.txt", type: "text/plain", content: Buffer.from("hello") }, { name: "big.pdf", type: "", content: Buffer.alloc(5242881) }, { name: "bad.pdf", type: "", content: Buffer.from("nope") }, { name: "logo.png", type: "image/png", content: Buffer.from("x"), inline: true }]);
    expect(r.texts).toEqual([{ name: "a.docx", text: "Max 5% per stock\nCash & more" }, { name: "b.txt", text: "hello" }]); expect(r.notes).toHaveLength(2);
  });
  it("reads 'the rest of the day' as the end of the session", () => { expect(sessionEnd(at("2026-12-24", "09:00"), CAL)).toEqual(at("2026-12-24", "13:00")); expect(sessionEnd(new Date("2026-12-19T06:00:00Z"), [])).toEqual(at("2026-12-21", "16:00")); });
  it("sends alerts to the operator, once an hour for each type", async () => { await start("2026-12-15", "10:00"); await alert("manage:a", "x", "x"); await alert("manage:b", "x", "x"); await alert("cash:a", "x", "x"); expect(outbox.map((m) => m.to)).toEqual(["ops@school.test", "ops@school.test"]); });
});
