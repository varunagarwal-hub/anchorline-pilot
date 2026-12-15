import { NextResponse } from "next/server";
import { z } from "zod";
import { authorised } from "@/lib/auth";
import { runClassifier, validateClassification } from "@/lib/jobs/classify";
import { readEmail } from "@/lib/jobs/inbox";
import { cleanBody, decideEmail, isAuthorized, parseAuth } from "@/lib/inbox-logic";
import { DEFAULT_RULES, RulesPatch } from "@/lib/rules";
import { env } from "@/lib/env";
import { errMsg } from "@/lib/util";
export const maxDuration = 300;
export const dynamic = "force-dynamic";
const News = z.object({ items: z.array(z.object({ id: z.int(), symbol: z.string(), headline: z.string(), snippet: z.string().default(""), source: z.string().default("alpaca_benzinga") })).max(10) });
const Mail = z.object({ from: z.string(), authHeader: z.string(), subject: z.string(), body: z.string(), current: RulesPatch.default({}), recent: z.array(z.string()).max(3).default([]) });
/** Dry runs through the real prompts and validators. Nothing is stored as a signal, rule or email. */
export async function POST(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  if (!authorised(req)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const { kind } = await ctx.params, now = new Date();
  try {
    if (kind === "classify") {
      const { items } = News.parse(await req.json());
      const r = await runClassifier(items.map((i) => ({ ...i, publishedAt: "2026-12-14T14:00:00Z" })));
      return NextResponse.json({ model: `${r.provider}/${r.model}`, results: r.data.results.map((c) => { const it = items.find((i) => i.id === c.id); return { ...c, reject_reason: it ? validateClassification(c, it) : "unknown id" }; }) });
    }
    if (kind === "email") {
      const m = Mail.parse(await req.json()), auth = parseAuth([m.authHeader], m.from), authorized = isAuthorized(m.from, auth, env().AUTHORIZED_SENDERS);
      if (!authorized) return NextResponse.json({ authorized, auth, kind: "ignored", patch: {}, classification: "spam_or_injection" });
      const body = cleanBody(m.body);
      if (!body) return NextResponse.json({ authorized, auth, kind: "clarify", patch: {}, classification: "other" });
      const raw = { ...DEFAULT_RULES, ...m.current }, d = decideEmail((await readEmail(m.subject, body, now, raw, m.recent)).data, `${m.subject}\n${body}`, raw, now);
      return NextResponse.json({ authorized, auth, kind: d.kind, patch: d.patch, refused: d.refused, classification: d.classification });
    }
    return NextResponse.json({ error: "unknown eval" }, { status: 404 });
  } catch (e) { return NextResponse.json({ error: errMsg(e) }, { status: 500 }); }
}
