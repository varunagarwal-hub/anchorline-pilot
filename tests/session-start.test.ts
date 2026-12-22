import { expect, it } from "vitest";
import { sessionStartOf } from "../lib/health";
const open = Date.parse("2026-12-22T14:30:00Z"), next = "2026-12-23T14:30:00Z";
it("at the opening bell a job that last ran yesterday is given time to run", () => {
  expect(sessionStartOf({ isOpen: true, nextOpen: next }, open + 16e3)).toBe(open);
  expect(open + 16e3 - sessionStartOf({ isOpen: true, nextOpen: next }, open + 16e3)).toBeLessThan(30 * 60e3);
});
it("a job that is still silent later in the session is reported", () => expect(open + 40 * 60e3 - sessionStartOf({ isOpen: true, nextOpen: next }, open + 40 * 60e3)).toBeGreaterThan(30 * 60e3));
it("before the stored clock is refreshed, the published opening time counts", () => expect(sessionStartOf({ isOpen: false, nextOpen: "2026-12-22T14:30:00Z" }, open)).toBe(open));
