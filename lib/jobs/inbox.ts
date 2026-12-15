import { desc, eq, gte, ne, and } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { db, emailsIn, rulesVersions, trades } from "../db";
import { sendEmail } from "../email";
import { appUrl, env, requireEnv } from "../env";
import { cleanBody, decideEmail, EMAIL_RESPONSE, EMAIL_SYSTEM, EMAIL_VERSION, emailInput, EmailSchema, checkSender, label, show, SUPPORTED_HINT, type Decision, type ParsedEmail } from "../inbox-logic";
import { callLLM } from "../llm";
import { currentRules, diffRules, type Rules } from "../rules";
import { getState } from "../state";
import { etDate, etToUtc, fmtTime } from "../time";
import { errMsg, pct, sha, stripHtml, usd, words } from "../util";
import type { StoredBook } from "./trade";

export type Incoming = { messageId: string; from: string; to: string; subject: string; date: Date; text: string; authHeaders: string[]; references: string[]; automatic: boolean };
export async function parseRaw(source: Buffer): Promise<Incoming> {
  const m = await simpleParser(source);
  const lines = (k: string) => m.headerLines.filter((h) => h.key === k).map((h) => h.line);
  const from = m.from?.value ?? [];
  return {
    // More than one From address is a known spoofing trick: treat it as nobody.
    from: from.length === 1 ? (from[0].address ?? "").toLowerCase() : "", messageId: m.messageId ?? `<no-id-${sha(source.toString("latin1")).slice(0, 24)}>`,
    to: (Array.isArray(m.to) ? m.to : m.to ? [m.to] : []).map((t) => t.text).join(", ").slice(0, 300), subject: (m.subject ?? "(no subject)").slice(0, 300), date: m.date ?? new Date(),
    text: m.text?.trim() || (typeof m.html === "string" ? stripHtml(m.html.replace(/<(br|\/p|\/div)[^>]*>/gi, "\n")) : ""), authHeaders: lines("authentication-results"),
    references: [m.references ?? []].flat(), automatic: lines("auto-submitted").some((l) => !/:\s*no\s*$/i.test(l)) || lines("x-autoreply").length > 0,
  };
}
export const readEmail = (subject: string, body: string, now: Date, rules: Rules, recent: string[] = [], cache = true) =>
  callLLM<ParsedEmail>({ purpose: "parse_email", promptVersion: EMAIL_VERSION, system: EMAIL_SYSTEM, input: emailInput(subject, body, now, rules, recent), schema: EmailSchema, responseSchema: EMAIL_RESPONSE, preferred: "gemini", cache });

const sign = "\n\nAnchorline Pilot (automated)";
export function ackText(d: Decision, existing: string): string {
  const s: string[] = ["Hi Karthik,"];
  if (d.kind === "apply") {
    s.push(`Done. The pilot's rules are updated, effective ${fmtTime(d.effective)}.`);
    s.push(d.diff.map((x) => `${label(x.key)}: ${show(x.from)} → ${show(x.to)}`).join("\n"));
    s.push(`Existing positions: ${existing}`);
    if (d.refused.length) s.push(`I did not apply this part:\n${d.refused.map((r) => `- ${r}`).join("\n")}`);
    if (d.constraint) s.push(`I could not turn this part into a setting: "${d.constraint}". It is recorded but not enforced. ${SUPPORTED_HINT}`);
  } else if (d.kind === "reject") {
    s.push("I have not changed anything, because this request falls outside the pilot's fixed limits:");
    s.push(d.refused.map((r) => `- ${r}`).join("\n"));
    s.push("If you want to adjust risk, you can raise the limit for one stock up to 25%, or lower the cash minimum to 5%. Reply with the number you want.");
  } else if (d.kind === "clarify") {
    s.push(`I have not changed anything yet. I could not turn ${d.constraint ? `"${d.constraint}"` : "your message"} into an exact setting, and I don't want to guess with the families' money.`);
    s.push(SUPPORTED_HINT);
  } else if (d.kind === "decline_injection") {
    s.push("I can't act on this message, and nothing has changed. It asks for something the system never does by email, or contains text written to manipulate an AI system.");
    if (d.refused.length) s.push(d.refused.map((r) => `- ${r}`).join("\n"));
    s.push("If you meant to change a trading rule, please send it on its own in plain words, for example \"max 5% per stock from now\".");
  } else s.push(d.classification === "rule_change" ? "That is already how the pilot is set, so nothing needed to change." : "Thanks, noted. Nothing in the pilot has changed.");
  s.push(`Full record: ${appUrl()}/karthik/rules`);
  return s.join("\n\n") + sign;
}
export function existingText(d: Decision, after: Rules): string {
  const keys = new Set(d.diff.map((x) => x.key)), t: string[] = [];
  if (keys.has("max_position_pct")) t.push(`any holding above ${(after.max_position_pct * 0.95).toFixed(1)}% is trimmed to ${(after.max_position_pct * 0.8).toFixed(1)}% at the next check while the market is open`);
  if (keys.has("blocked_symbols") || keys.has("blocked_sectors") || keys.has("allowed_sectors")) t.push("holdings that are no longer allowed are sold at the next check while the market is open");
  if (keys.has("max_hold_trading_days")) t.push("a shorter limit applies to current holdings too; a longer one does not extend them");
  if (keys.has("sell_everything_at") && after.sell_everything_at) t.push("everything is sold at that time");
  if (keys.has("trading_paused") && after.trading_paused) t.push("no new buying; current holdings are still watched and sold on their normal schedule");
  return t.length ? `${t.join("; ")}.` : "they keep their current plan. The new rules apply to new trades.";
}

async function answer(symbols: string[]): Promise<string> {
  const book = await getState<StoredBook>("book"), day = etToUtc(etDate(new Date()), "00:00");
  const all = await db().select().from(trades).where(ne(trades.status, "entry_failed")).orderBy(desc(trades.createdAt)).limit(100);
  const s = ["Hi Karthik,"];
  const named = all.filter((t) => symbols.map((x) => x.toUpperCase()).includes(t.symbol)).slice(0, 4);
  for (const t of named) s.push(t.rationaleText + (t.status === "closed" ? `\nSold at $${t.exitPrice!.toFixed(2)} on ${fmtTime(t.exitTime!)} (${words(t.exitReason!)}), result ${usd(t.pnlUsd!)} (${pct(t.pnlPct!)}).` : `\nStatus: ${words(t.status)}.`));
  for (const x of symbols.filter((y) => !all.some((t) => t.symbol === y.toUpperCase())).slice(0, 3)) s.push(`The pilot has not traded ${x.toUpperCase()}.`);
  if (book) {
    const e = book.account.equity;
    s.push(`As of ${fmtTime(new Date(book.at))}: account value ${usd(e)} (${pct((e / 100_000 - 1) * 100)} since the start), cash ${usd(book.account.cash)} (${((book.account.cash / e) * 100).toFixed(1)}%).`);
    s.push(book.positions.length ? `Holdings:\n${book.positions.map((p) => `- ${p.symbol}: ${p.qty} shares, ${usd(p.marketValue)}, ${usd(p.unrealizedPl)} so far`).join("\n")}` : "There are no open holdings.");
  } else s.push("The account has not been read yet, so I have no balances to report.");
  const today = all.filter((t) => t.createdAt >= day);
  s.push(`${today.length} bought today. ${all.filter((t) => t.status === "closed").length} of the target 20 trades completed.`);
  s.push(`Every trade and its reason: ${appUrl()}/karthik/trades`);
  return s.join("\n\n") + sign;
}

/** The last few changes as they were asked for, so "put it back" has something to refer to. Our code's own follow-on adjustments (a smaller usual size under a lower cap) are left out: undoing the request undoes them. */
export async function recentDiffs(): Promise<string[]> {
  const v = await db().select({ p: rulesVersions.params }).from(rulesVersions).orderBy(desc(rulesVersions.id)).limit(4);
  return v.slice(0, -1).map((x, i) => diffRules(v[i + 1].p as Rules, x.p as Rules).map((d) => `${d.key}: ${show(d.from)} → ${show(d.to)}`).join("; ")).filter(Boolean);
}
/** Stops reply loops. The plus address is always ours; the login address is too, unless it has been explicitly authorised. */
export const isOwnAddress = (from: string) => { const e = env(); return !!from && (from === e.PILOT_EMAIL || (from === e.GMAIL_USER?.toLowerCase() && !e.AUTHORIZED_SENDERS.includes(from))); };
/** Handles one message end to end. Safe to repeat: each step is keyed on the Message-ID. */
export async function handleEmail(m: Incoming, now = new Date()): Promise<string> {
  const e = env();
  const { ok, auth, reason } = checkSender(m.from, m.authHeaders, e.AUTHORIZED_SENDERS), body = cleanBody(m.text);
  await db().insert(emailsIn).values({ messageId: m.messageId, fromAddr: m.from || "(invalid)", toAddr: m.to, subject: m.subject, receivedAt: m.date, bodyExcerpt: (body || "(only quoted or forwarded text)").slice(0, 2000), authResults: { ...auth, reason }, isAuthorized: ok }).onConflictDoNothing();
  const [row] = await db().select().from(emailsIn).where(eq(emailsIn.messageId, m.messageId));
  if (row.processedAt) return "duplicate";
  const finish = async (v: Partial<typeof emailsIn.$inferInsert>) => { await db().update(emailsIn).set({ ...v, processedAt: new Date() }).where(eq(emailsIn.id, row.id)); return v.actionTaken!; };
  if (isOwnAddress(m.from)) return finish({ classification: "other", actionTaken: "ignored: our own address" });
  // Unauthorised mail never reaches a model, changes nothing and gets no reply.
  if (!ok) return finish({ classification: "spam_or_injection", actionTaken: e.AUTHORIZED_SENDERS.includes(m.from) ? "ignored: sender failed authentication (possible spoof)" : "ignored: unauthorised sender" });
  if (m.automatic) return finish({ classification: "other", actionTaken: "ignored: automatic reply" });

  const rules = await currentRules(now);
  let parsed: ParsedEmail, d: Decision;
  if (!body) { parsed = { classification: "other", effective: "now", forbidden_requests: [], symbols_mentioned: [] }; d = { ...decideEmail(parsed, "", rules.raw, now), kind: "clarify", constraint: null }; }
  else { parsed = (await readEmail(m.subject, body, now, rules.raw, await recentDiffs())).data; d = decideEmail(parsed, `${m.subject}\n${body}`, rules.raw, now); }

  if (d.kind === "apply") {
    const after = { ...rules.raw, ...d.patch };
    await db().insert(rulesVersions).values({ effectiveFrom: d.effective, createdBy: `email:${m.messageId}`, patch: d.patch, params: after, diffSummary: d.diff.map((x) => `${label(x.key)}: ${show(x.from)} → ${show(x.to)}`).join("; ") || "No visible change", freeTextConstraint: d.constraint, sourceEmailId: row.id }).onConflictDoNothing();
  }
  const text = d.kind === "answer" ? await answer(parsed.symbols_mentioned) : ackText(d, existingText(d, { ...rules.params, ...d.patch } as Rules));
  const sent = await sendEmail({ dedupeKey: `reply:${m.messageId}`, type: d.classification === "rule_change" ? "rule_ack" : "reply", to: m.from, subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`, text, inReplyTo: m.messageId, references: [...m.references, m.messageId] });
  if (sent.status === "failed") throw new Error(`Reply failed, will retry: ${sent.error}`);
  const action = { apply: "applied", reject: "refused: outside fixed limits", clarify: "asked for an exact setting", decline_injection: "declined: manipulation or secrets request", answer: "answered from records", acknowledge: "acknowledged" }[d.kind];
  return finish({ classification: d.classification, parsedChange: { model_output: parsed, applied: d.kind === "apply" ? d.patch : {}, refused: d.refused, effective: d.effective, free_text_constraint: d.constraint }, actionTaken: d.kind === "apply" ? `${action}: ${d.diff.map((x) => words(x.key)).join(", ")}${d.refused.length ? " (part refused)" : ""}` : action, replyEmailId: sent.id });
}

/** The only folder the pilot ever opens. A Gmail filter puts mail for the plus address there. If it is missing the job fails; it never falls back to INBOX. */
export const PILOT_FOLDER = "anchorline";
/** True only when a To or Delivered-To header carries the pilot's plus address. */
export function isPilotMail(headers: string, pilot: string | undefined): boolean {
  if (!pilot?.includes("+")) return false;
  const needle = pilot.slice(0, pilot.indexOf("@") + 1).toLowerCase();
  return headers.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/).some((l) => /^(to|delivered-to)\s*:/i.test(l) && l.toLowerCase().includes(needle));
}
export type MailClient = Pick<ImapFlow, "getMailboxLock" | "search" | "fetchOne" | "messageFlagsAdd">;
/** Address headers are checked first. A message for any other address is never opened, marked or stored; it is only counted. */
export async function readFolder(c: MailClient, handle: (m: Incoming) => Promise<string> = handleEmail) {
  const pilot = env().PILOT_EMAIL, actions: string[] = [], errors: string[] = [];
  let skipped = 0;
  const lock = await c.getMailboxLock(PILOT_FOLDER);
  try {
    const uids = ((await c.search({ seen: false }, { uid: true })) || []).slice(-200);
    const t0 = Date.now();
    for (const uid of uids) {
      if (Date.now() - t0 > 40_000 || actions.length >= 40) break; // the rest stay unread for the next run
      try {
        const head = await c.fetchOne(String(uid), { headers: ["to", "delivered-to"] }, { uid: true });
        if (!head || !head.headers || !isPilotMail(head.headers.toString("utf8"), pilot)) { skipped++; continue; }
        const msg = await c.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        actions.push(await handle({ ...await parseRaw(msg.source), to: pilot! }));
        await c.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true }); // only after everything is committed
      } catch (e) { errors.push(errMsg(e)); }
    }
  } finally { lock.release(); }
  if (errors.length && !actions.length) throw new Error(errors.join(" | "));
  return { processed: actions.length, skipped, actions, errors };
}
export async function inbox() {
  requireEnv("gmail");
  const c = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user: env().GMAIL_USER!, pass: env().GMAIL_APP_PASSWORD! }, logger: false, connectionTimeout: 12_000, socketTimeout: 45_000 });
  c.on("error", (e: unknown) => console.error("[imap]", errMsg(e)));
  await c.connect();
  try { return await readFolder(c); } finally { await c.logout().catch(() => c.close()); }
}
export const recentRuleChanges = (since: Date) => db().select().from(rulesVersions).where(and(gte(rulesVersions.createdAt, since), ne(rulesVersions.createdBy, "seed")));
