import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { testDb } from "../evals/sim";
import { resetEnv } from "../lib/env";
import { callLLM, providers, type Purpose } from "../lib/llm";

const real = { ...providers }, sent: string[] = [];
let geminiDown = false;
beforeEach(async () => {
  await testDb(); sent.length = 0; geminiDown = false;
  providers.gemini = async (_s, _i, _r, model) => { sent.push(model); if (geminiDown) throw new Error("down"); return { text: '{"ok":true}', inputTokens: 1, outputTokens: 1 }; };
  providers.groq = async (_s, _i, _r, model) => { sent.push(model); return { text: '{"ok":true}', inputTokens: 1, outputTokens: 1 }; };
});
afterAll(() => { Object.assign(providers, real); vi.unstubAllEnvs(); resetEnv(); });
const set = (email: string) => { for (const [k, v] of Object.entries({ GEMINI_API_KEY: "x", GEMINI_MODEL: "small", GEMINI_EMAIL_MODEL: email, GROQ_API_KEY: "x", GROQ_MODEL: "backup" })) vi.stubEnv(k, v); resetEnv(); };
const ask = (purpose: Purpose) => callLLM({ purpose, promptVersion: "t", system: "s", input: "i", schema: z.object({ ok: z.boolean() }), responseSchema: {}, preferred: "gemini", cache: false });

it("emails use the stronger model, everything else the usual one", async () => {
  set("strong"); await ask("parse_email"); await ask("classify_news"); await ask("write_report");
  expect(sent).toEqual(["strong", "small", "small"]);
});
it("emails fall back to Groq, never to the small model", async () => { set("strong"); geminiDown = true; expect((await ask("parse_email")).model).toBe("backup"); expect(sent).toEqual(["strong", "backup"]); });
it("without the setting, emails use the usual model", async () => { set(""); await ask("parse_email"); expect(sent).toEqual(["small"]); });
