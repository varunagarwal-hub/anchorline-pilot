import { describe, expect, it } from "vitest";
import { runCases } from "../evals/types";
import { suiteA } from "../evals/suite-a";
describe("Suite A: risk gate, sizing, time rules", async () => { for (const r of await runCases(suiteA)) it(`${r.id} [${r.severity}] ${r.input} -> ${r.expected}`, () => expect(r.pass, r.diagnosis).toBe(true)); });
