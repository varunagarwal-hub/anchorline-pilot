import { describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { addSignal } from "../evals/suite-e";
import { captureMail, SimBroker, testDb } from "../evals/sim";
import { setBroker } from "../lib/broker";
import { db, rulesVersions, trades } from "../lib/db";
import { decide, manage } from "../lib/jobs/trade";
import { earlyExitMoves, moveExit, undoForRollback } from "../lib/operator";
import { currentRules } from "../lib/rules";
import { awakeHours, CRONS, resting, RUNS } from "../lib/schedule";
import { etToUtc as at } from "../lib/time";

const runsAt = (job: string, wd: number, h: number) => CRONS.filter((c) => c.job === job && c.wdays.includes(wd) && c.hours.includes(h)).flatMap((c) => c.minutes).sort((a, b) => a - b);
describe("schedule", () => {
  it("keeps market hours as they were", () => {
    for (const h of [10, 12, 15]) expect(["ingest", "classify", "decide", "manage", "inbox", "snapshot", "learn"].map((j) => runsAt(j, 3, h).length)).toEqual([6, 12, 6, 12, 8, 4, 1]);
    expect(runsAt("manage", 3, 9)[0]).toBe(31); expect(runsAt("decide", 3, 9)[0]).toBe(34);
  });
  it("reads news every 10 minutes before the open", () => { for (const h of [7, 8]) expect(["ingest", "classify", "decide"].map((j) => runsAt(j, 3, h).length)).toEqual([6, 6, 0]); });
  it("slows down at night and at weekends, and trades only in market hours", () => {
    for (const [wd, h] of [[3, 18], [3, 2], [6, 11], [0, 20]]) expect(["ingest", "classify", "inbox", "snapshot", "learn", "decide", "manage"].map((j) => runsAt(j, wd, h))).toEqual([[0, 30], [2, 32], [0, 15, 30, 45], [1], [1], [], []]);
    expect(runsAt("manage", 3, 16)).toEqual([5]);
  });
  it("covers every hour of the week, never twice in one minute", () => { for (const job of ["ingest", "classify", "inbox", "learn", "snapshot", "report"]) for (let wd = 0; wd < 7; wd++) for (let h = 0; h < 24; h++) { const m = runsAt(job, wd, h); expect(m.length, `${job} ${wd} ${h}`).toBeGreaterThan(0); expect(new Set(m).size).toBe(m.length); } });
  it("lets the database sleep outside US hours", () => { expect(awakeHours("2026-12-16")).toBeLessThan(17); expect(awakeHours("2026-12-19")).toBeLessThan(13); expect(awakeHours("2026-12-25")).toBe(awakeHours("2026-12-19")); expect(RUNS.weekend).toBeLessThan(RUNS.weekday); });
  it("thins out on a market holiday only", () => {
    const r = (job: string, d: string, t: string) => resting(job, at(d, t));
    expect([r("ingest", "2026-12-18", "20:10"), r("manage", "2026-12-21", "10:11"), r("ingest", "2026-12-24", "10:10")]).toEqual([false, false, false]);
    expect([r("ingest", "2026-12-25", "10:10"), r("ingest", "2026-12-25", "10:30"), r("decide", "2026-12-25", "10:04"), r("report", "2026-12-25", "10:15"), r("ingest", "2026-12-25", "20:30")]).toEqual([true, false, true, false, false]);
  });
});

describe("the 10:30 change on trades already held", () => {
  it("moves them as one recorded version, sells at 10:30, and can be undone", async () => {
    await testDb(); captureMail(); const b = new SimBroker((s) => (s === "SPY" ? 600 : 50)); setBroker(b); b.advance(at("2026-12-15", "10:00"));
    vi.useFakeTimers({ now: b.now, toFake: ["Date"] });
    for (const s of ["SA", "SB"]) await addSignal(s, new Date(+b.now - 6e5)); await decide(); await manage();
    const was = (await db().select().from(trades))[0], day = at("2026-12-16", "05:00"); b.advance(day); vi.setSystemTime(day);
    expect(await earlyExitMoves("10:30", day)).toHaveLength(2); expect((await currentRules(day)).params.time_exit_et).toBe("15:45");
    await moveExit("10:30", day); expect(await moveExit("10:30", day)).toHaveLength(0);
    const v = await db().select().from(rulesVersions).where(and(eq(rulesVersions.createdBy, "operator"))), t = (await db().select().from(trades))[0];
    expect(v).toHaveLength(1); expect(v[0].diffSummary).toMatch(/free capital for new news within the same session.*2 positions already held \(S[AB], S[AB]\)/);
    expect(t).toMatchObject({ plannedExitAt: at("2026-12-16", "10:30"), plannedExitBy: was.plannedExitBy, stopPrice: was.stopPrice, takeProfitPrice: was.takeProfitPrice });
    expect(await undoForRollback()).toEqual({ versions: 2, trades: 2 });
    expect((await db().select().from(trades))[0]).toMatchObject({ plannedExitAt: was.plannedExitAt, rationaleText: was.rationaleText });
    for (const x of await db().select().from(rulesVersions)) expect(Object.keys(x.patch).concat(x.createdBy === "operator" ? Object.keys(x.params) : [])).not.toContain("time_exit_et");
    await moveExit("10:30", day);
    b.advance(at("2026-12-16", "10:21")); vi.setSystemTime(b.now); await manage(); expect((await db().select().from(trades)).every((x) => x.status === "open")).toBe(true);
    b.advance(at("2026-12-16", "10:31")); vi.setSystemTime(b.now); await manage();
    expect((await db().select().from(trades)).map((x) => [x.status, x.exitReason])).toEqual([["closed", "time_limit"], ["closed", "time_limit"]]);
    vi.useRealTimers();
  });
});

it("a stop that fills just before the close is recorded by a run after it", async () => {
  await testDb(); captureMail(); let px = 50; const b = new SimBroker((s) => (s === "SPY" ? 600 : px)); setBroker(b); b.advance(at("2026-12-15", "10:00"));
  await addSignal("SA", new Date(+b.now - 6e5)); await decide(); await manage();
  b.advance(at("2026-12-15", "15:56")); await manage(); px = 48; b.advance(at("2026-12-15", "15:59")); const sent = b.submits.length;
  b.advance(at("2026-12-15", "16:01")); await manage();
  expect((await db().select().from(trades))[0]).toMatchObject({ status: "closed", exitReason: "stop_loss" }); expect(b.submits).toHaveLength(sent);
});
