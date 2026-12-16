import { describe, expect, it } from "vitest";
import { outlook } from "../lib/outlook";
import { etToUtc } from "../lib/time";
const cal = ["14", "15", "16", "17", "18", "21"].map((d) => ({ date: `2026-12-${d}`, open: "09:30", close: "16:00" })), w = { start: "2026-12-14", gradedEnd: "2026-12-18", runEnd: "2027-01-08" }, r = { max_open_positions: 14, max_new_trades_per_day: 14, planned_hold_trading_days: 2 };
const t = (n: number, status: string, made: string, sale: string) => Array.from({ length: n }, () => ({ status, createdAt: etToUtc(`2026-12-${made}`, "10:00"), plannedExitAt: etToUtc(`2026-12-${sale}`, "10:30") }));
const at = (d: string, h: string) => etToUtc(`2026-12-${d}`, h);
describe("expected date of reaching 20", () => {
  it("matches the real position before the open on 16 Dec", () => {
    const o = outlook([...t(5, "closed", "15", "16"), ...t(5, "open", "15", "16"), ...t(3, "entry_failed", "15", "16")], cal, w, r, at("16", "08:20"));
    expect(o).toMatchObject({ completed: 5, perSession: 5, date: "2026-12-18" });
    expect(o.text).toBe("5 of 20 completed so far. Expected to reach 20 on Fri 18 Dec, at 5 new trades a session so far.");
  });
  it("trades already started today are not counted twice", () => {
    const base = [...t(10, "closed", "15", "16")], before = outlook(base, cal, w, r, at("16", "09:00")), during = outlook([...base, ...t(5, "open", "16", "17")], cal, w, r, at("16", "12:00"));
    expect(before.date).toBe("2026-12-18"); expect(during.date).toBe("2026-12-18");
  });
  it("says so when the pace is too slow, and never invents a date", () => {
    expect(outlook(t(2, "closed", "15", "16"), cal, w, r, at("16", "08:00"))).toMatchObject({ date: null, reached: false });
    expect(outlook([], cal, w, r, at("14", "08:00")).text).toContain("after the first session");
    expect(outlook(t(4, "closed", "15", "16"), cal, w, r, at("21", "08:00")).text).toBe("4 of 20 completed so far. The graded window has ended.");
  });
  it("goal reached, and trades outside the window do not count", () => {
    expect(outlook(t(20, "closed", "15", "16"), cal, w, r, at("16", "08:00")).reached).toBe(true);
    expect(outlook(t(20, "closed", "21", "21"), cal, w, r, at("21", "17:00")).completed).toBe(0);
  });
  it("held trades finish on the last day at the latest", () => expect(outlook([...t(17, "closed", "15", "16"), ...t(3, "open", "17", "21")], cal, w, r, at("18", "08:00")).date).toBe("2026-12-18"));
});
