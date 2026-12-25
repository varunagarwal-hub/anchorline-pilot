import { eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { db, llmCache, llmCalls } from "./db";
import { env, missingEnv } from "./env";
import { costUsd } from "./pricing";
import { getState, setState } from "./state";
import { istMidnight } from "./time";
import { langfuse } from "./trace";
import { errMsg, sha, sleep } from "./util";

export type Provider = "gemini" | "groq";
export type Purpose = "classify_news" | "parse_email" | "write_report" | "judge" | "reply";
export type CallArgs<T> = { purpose: Purpose; promptVersion: string; system: string; input: string; schema: z.ZodType<T>; responseSchema: object; preferred: Provider; fallback?: boolean; cache?: boolean; traceName?: string };
export type LLMResult<T> = { data: T; provider: Provider; model: string; traceId: string | null; cached: boolean };
type Raw = { text: string; inputTokens: number; outputTokens: number };
export class BudgetError extends Error {}
class ProviderError extends Error { constructor(m: string, public retryable: boolean, public rateLimited: boolean) { super(m); } }

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  let res: Response;
  try { res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) }); }
  catch (e) { throw new ProviderError(errMsg(e), true, false); }
  if (!res.ok) throw new ProviderError(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status === 429 || res.status >= 500, res.status === 429);
  return res.json();
}
export const providers: Record<Provider, (system: string, input: string, responseSchema: object, model: string) => Promise<Raw>> = {
  async gemini(system, input, responseSchema, model) {
    const r = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { "x-goog-api-key": env().GEMINI_API_KEY! },
      { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: input }] }], generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema } });
    const text = (r.candidates?.[0]?.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? "").join("");
    if (!text) throw new ProviderError(`Empty response (${r.candidates?.[0]?.finishReason ?? "blocked"})`, true, false);
    return { text, inputTokens: r.usageMetadata?.promptTokenCount ?? 0, outputTokens: (r.usageMetadata?.candidatesTokenCount ?? 0) + (r.usageMetadata?.thoughtsTokenCount ?? 0) };
  },
  async groq(system, input, responseSchema, model) {
    const r = await post("https://api.groq.com/openai/v1/chat/completions", { authorization: `Bearer ${env().GROQ_API_KEY}` },
      { model, temperature: 0, response_format: { type: "json_object" }, messages: [{ role: "system", content: `${system}\n\nReturn one JSON object matching this schema exactly:\n${JSON.stringify(responseSchema)}` }, { role: "user", content: input }] });
    return { text: r.choices?.[0]?.message?.content ?? "", inputTokens: r.usage?.prompt_tokens ?? 0, outputTokens: r.usage?.completion_tokens ?? 0 };
  },
};

export async function spendToday(now = new Date()) {
  const [r] = await db().select({ s: sql<number>`coalesce(sum(${llmCalls.costUsdNotional}),0)::float8` }).from(llmCalls).where(gte(llmCalls.createdAt, istMidnight(now)));
  return Number(r.s);
}
export async function budgetExceeded() {
  const spent = await spendToday(), over = spent >= env().DAILY_LLM_BUDGET_USD;
  const was = await getState<{ paused: boolean }>("budget_paused");
  if (over !== !!was?.paused) await setState("budget_paused", { paused: over, spent, at: new Date().toISOString() });
  return over;
}
function parse<T>(text: string, schema: z.ZodType<T>): { ok: true; data: T } | { ok: false; error: string } {
  try { const r = schema.safeParse(JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, ""))); return r.success ? { ok: true, data: r.data } : { ok: false, error: z.prettifyError(r.error).slice(0, 800) }; }
  catch (e) { return { ok: false, error: errMsg(e) }; }
}

/** The only door to any model: cache, budget, retries 1/2/4s + jitter (4 tries), fallback family, zod + one self-repair, cost log, trace. */
export async function callLLM<T>(a: CallArgs<T>): Promise<LLMResult<T>> {
  const key = sha(`${a.purpose}|${a.promptVersion}|${a.preferred}|${a.system}|${a.input}`);
  const log = (v: Partial<typeof llmCalls.$inferInsert> & { provider: string; model: string; status: string }) => db().insert(llmCalls).values({ purpose: a.purpose, promptVersion: a.promptVersion, ...v });
  if (a.cache !== false) {
    const [hit] = await db().select().from(llmCache).where(eq(llmCache.key, key));
    const ok = hit && a.schema.safeParse(hit.output);
    if (ok?.success) { await log({ provider: hit.provider, model: hit.model, status: "ok", cacheHit: true }); return { data: ok.data, provider: hit.provider as Provider, model: hit.model, traceId: null, cached: true }; }
  }
  if (await budgetExceeded()) throw new BudgetError("Daily LLM budget reached: new model work is paused until midnight IST");

  const order: Provider[] = a.fallback === false ? [a.preferred] : a.preferred === "gemini" ? ["gemini", "groq"] : ["groq", "gemini"];
  const trace = langfuse()?.trace({ name: a.traceName ?? a.purpose, metadata: { promptVersion: a.promptVersion } });
  const problems: string[] = [];
  for (const p of order) {
    if (missingEnv(p).length) { problems.push(`${p}: not configured`); continue; }
    const model = (p === "groq" ? env().GROQ_MODEL : (a.purpose === "parse_email" && env().GEMINI_EMAIL_MODEL) || env().GEMINI_MODEL)!;
    let input = a.input, repaired = false, rateLimited = 0, inTok = 0, outTok = 0;
    const t0 = Date.now();
    let last = "";
    let n = 1;
    for (; n <= 4; n++) {
      const gen = trace?.generation({ name: `${p} attempt ${n}`, model, input: { system: a.system, input }, metadata: { promptVersion: a.promptVersion } });
      try {
        const raw = await providers[p](a.system, input, a.responseSchema, model);
        inTok += raw.inputTokens; outTok += raw.outputTokens;
        const r = parse(raw.text, a.schema);
        gen?.end({ output: raw.text, usage: { input: raw.inputTokens, output: raw.outputTokens }, level: r.ok ? "DEFAULT" : "WARNING" });
        if (r.ok) {
          await log({ provider: p, model, status: "ok", inputTokens: inTok, outputTokens: outTok, latencyMs: Date.now() - t0, costUsdNotional: costUsd(p, inTok, outTok), attempts: n, rateLimited, traceId: trace?.id ?? null });
          if (a.cache !== false) await db().insert(llmCache).values({ key, output: r.data as object, provider: p, model }).onConflictDoNothing();
          return { data: r.data, provider: p, model, traceId: trace?.id ?? null, cached: false };
        }
        last = `invalid JSON: ${r.error}`;
        if (repaired) break;
        repaired = true;
        input = `${a.input}\n\nYour previous answer failed validation:\n${r.error}\nReturn corrected JSON only.`;
      } catch (e) {
        last = errMsg(e);
        gen?.end({ level: "ERROR", statusMessage: last });
        if (e instanceof ProviderError && e.rateLimited) rateLimited++;
        if (!(e instanceof ProviderError && e.retryable) || n === 4) break;
        await sleep(1000 * 2 ** (n - 1) + Math.random() * 400);
      }
    }
    await log({ provider: p, model, status: "error", error: last, inputTokens: inTok, outputTokens: outTok, latencyMs: Date.now() - t0, costUsdNotional: costUsd(p, inTok, outTok), attempts: Math.min(n, 4), rateLimited, traceId: trace?.id ?? null });
    problems.push(`${p}: ${last}`);
  }
  throw new Error(`All model providers failed. ${problems.join(" | ")}`);
}
