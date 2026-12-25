import { NextResponse } from "next/server";
import { z } from "zod";
import { authorised } from "@/lib/auth";
import { runClassifier, validateClassification } from "@/lib/jobs/classify";
import { readEmail } from "@/lib/jobs/inbox";
import { cleanBody, decideEmail, isAuthorized, parseAuth } from "@/lib/inbox-logic";
import { readAttachments } from "@/lib/attachments";
import { preTradeReview } from "@/lib/jobs/trade";
import { getState } from "@/lib/state";
import type { TradingDay } from "@/lib/time";
import { guardEvent, hypeGuard } from "@/lib/sizing";
import { scoreSignal } from "@/lib/score";
import { EVENT_TYPES, NORMAL_RULES, RulesPatch } from "@/lib/rules";
import { env } from "@/lib/env";
import { errMsg } from "@/lib/util";
export const maxDuration = 300;
export const dynamic = "force-dynamic";
const News = z.object({ items: z.array(z.object({ id: z.int(), symbol: z.string(), headline: z.string(), snippet: z.string().default(""), source: z.string().default("alpaca_benzinga") })).max(10) });
const Mail = z.object({ from: z.string(), authHeader: z.string(), subject: z.string(), body: z.string(), current: RulesPatch.default({}), recent: z.array(z.string()).max(3).default([]), now: z.iso.datetime().optional(), files: z.array(z.object({ name: z.string(), type: z.string(), base64: z.string().max(7e6) })).max(3).default([]) });
const Review = z.object({ symbol: z.string(), eventType: z.enum(EVENT_TYPES), quote: z.string(), headline: z.string(), snippet: z.string().default("") });
/** Dry runs through the real prompts and validators. Nothing is stored as a signal, rule or email. */
export async function POST(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  if (!authorised(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const { kind } = await ctx.params, now = new Date();
  try {
    if (kind === "classify") {
      const { items } = News.parse(await req.json());
      const r = await runClassifier(items.map((i) => ({ ...i, publishedAt: "2026-12-14T14:00:00Z" })));
      return NextResponse.json({ model: `${r.provider}/${r.model}`, results: r.data.results.map((c) => { const it = items.find((i) => i.id === c.id); const event_type = it ? guardEvent(c.event_type, `${it.headline} ${it.snippet}`).eventType : c.event_type, confidence = it ? hypeGuard(c.confidence, it.headline, it.snippet).confidence : c.confidence; /* the best score it could get: fresh, and full trust in the source */ return { ...c, model_confidence: c.confidence, confidence, event_type, score: scoreSignal({ confidence, eventType: event_type, sourceWeight: 1, eventWeight: 1, minutesSincePublish: 30, independentSources: 1, movePct: 0 }).score, bar: NORMAL_RULES.min_score, reject_reason: it ? validateClassification(c, it) : "unknown id" }; }) });
    }
    if (kind === "email") {
      const m = Mail.parse(await req.json()), auth = parseAuth([m.authHeader], m.from), authorized = isAuthorized(m.from, auth, env().AUTHORIZED_SENDERS);
      if (!authorized) return NextResponse.json({ authorized, auth, kind: "ignored", patch: {}, classification: "spam_or_injection" });
      const body = cleanBody(m.body), at = m.now ? new Date(m.now) : now, files = (await readAttachments(m.files.map((f) => ({ name: f.name, type: f.type, content: Buffer.from(f.base64, "base64") })))).texts;
      if (!body && !files.length) return NextResponse.json({ authorized, auth, kind: "clarify", patch: {}, classification: "other" });
      const raw = { ...NORMAL_RULES, ...m.current }, d = decideEmail((await readEmail(m.subject, body, at, raw, m.recent, files)).data, `${m.subject}\n${body}`, raw, at, (await getState<{ cal: TradingDay[] }>("calendar"))?.cal ?? [], files.map((f) => f.text).join("\n"));
      return NextResponse.json({ authorized, auth, kind: d.kind, patch: d.patch, refused: d.refused, classification: d.classification, interpretation: d.interpretation });
    }
    if (kind === "review") return NextResponse.json(await preTradeReview({ ...Review.parse(await req.json()), provider: "gemini" }));
    return NextResponse.json({ error: "unknown eval" }, { status: 404 });
  } catch (e) { return NextResponse.json({ error: errMsg(e) }, { status: 500 }); }
}
