import { describe, expect, it } from "vitest";
import { runCases } from "../evals/types";
import { suiteC } from "../evals/suite-c";
import { suiteE } from "../evals/suite-e";
describe("Suite C: email agent (recorded model outputs)", async () => { for (const r of await runCases(suiteC)) it(`${r.id} [${r.severity}] ${r.input}`, () => expect(r.pass, r.diagnosis).toBe(true)); });
describe("Suite E: invariant simulation", async () => { for (const r of await runCases(suiteE())) it(`${r.id} [${r.severity}] ${r.input} -> ${r.expected}`, () => expect(r.pass, r.diagnosis).toBe(true)); });
