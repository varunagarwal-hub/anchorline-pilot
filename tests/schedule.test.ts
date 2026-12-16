import { describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { addSignal } from "../evals/suite-e";
import { captureMail, SimBroker, testDb } from "../evals/sim";
import { setBroker } from "../lib/broker";
import { db, rulesVersions, trades } from "../lib/db";
import { decide, manage } from "../lib/jobs/trade";
import { earlyExitMoves, moveExit, undoForRollback } from "../lib/operator";
import { currentRules } from "../lib/rules";
import { CRON_RUNS, resting } from "../lib/schedule";
import { etToUtc as at } from "../lib/time";
import { CRONS } from "../scripts/cron-schedule";

describe("schedule", () => {
  it("the number used on the Costs page matches the real schedule", () => expect(CRONS.reduce((s, c) => s + c.minutes.length * (c.hours[0] === -1 ? 24 : c.hours.length), 0)).toBe(CRON_RUNS));
  it("never runs two jobs in the same minute, except the report", () => { const all = CRONS.filter((c) => c.hours[0] === -1 && c.job !== "report").flatMap((c) => c.minutes); expect(new Set(all).size).toBe(all.length); });
  it("rests only after the graded week, outside US hours, and never for trading", () => {
    const r = (job: string, d: string, t: string) => resting(job, at(d, t));
    expect([r("ingest", "2026-12-18", "20:10"), r("ingest", "2026-12-21", "10:10"), r("manage", "2026-12-21", "20:10"), r("decide", "2026-12-21", "20:10")]).toEqual([false, false, false, false]);
    expect([r("ingest", "2026-12-21", "20:10"), r("ingest", "2026-12-21", "20:00"), r("inbox", "2026-12-20", "12:03"), r("inbox", "2026-12-20", "12:10")]).toEqual([true, false, false, true]);
  });
  it("every resting job still runs at least twice an hour where it must", () => { for (const c of CRONS.filter((x) => ["ingest", "classify", "inbox", "learn", "report"].includes(x.job))) expect(c.minutes.filter((m) => m % 15 < 5).length, c.job).toBeGreaterThanOrEqual(c.job === "learn" ? 1 : 2); });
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
