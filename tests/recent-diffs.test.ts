import { expect, it, vi } from "vitest";
import { DEFAULT_RULES } from "../lib/rules";
const rows = [{ p: { ...DEFAULT_RULES, max_position_pct: 10 } }, { p: { ...DEFAULT_RULES, max_position_pct: 8 } }, { p: DEFAULT_RULES }];
vi.mock("../lib/db", async (o) => ({ ...(await o<object>()), db: () => ({ select: () => ({ from: () => ({ orderBy: () => ({ limit: async () => rows }) }) }) }) }));
it("describes only what was asked for, newest first", async () => {
  const { recentDiffs } = await import("../lib/jobs/inbox");
  expect(await recentDiffs()).toEqual(["max_position_pct: 8 → 10", "max_position_pct: 10 → 8"]);
});
