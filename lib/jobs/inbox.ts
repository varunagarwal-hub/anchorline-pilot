import { desc, eq, gte, inArray, like, ne, and } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { db, emailsIn, emailsOut, rulesVersions, trades } from "../db";
import { sendEmail } from "../email";
import { appUrl, env, requireEnv } from "../env";
import { cleanBody, decideEmail, EMAIL_RESPONSE, EMAIL_SYSTEM, EMAIL_VERSION, emailInput, EmailSchema, checkSender, label, show, SUPPORTED_HINT, type Decision, type ParsedEmail } from "../inbox-logic";
import { callLLM } from "../llm";
import { currentRules, DEFAULT_RULES, diffRules, type Rules } from "../rules";
import { getState } from "../state";
import { etDate, etToUtc, fmtTime, type TradingDay } from "../time";
import { errMsg, pct, sha, stripHtml, usd, words } from "../util";
import { runWindow } from "../window";
import { readAttachments, type FileIn } from "../attachments";
import { reportPlan } from "./report-time";
import type { StoredBook } from "./trade";

export type Incoming = { messageId: string; from: string; to: string; subject: string; date: Date; text: string; authHeaders: string[]; references: string[]; automatic: boolean; files?: FileIn[] };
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
    files: m.attachments.map((a) => ({ name: a.filename ?? "", type: a.contentType, content: a.content, inline: a.related || (a.contentDisposition === "inline" && a.contentType.startsWith("image/")) })),
  };
}
export const readEmail = (subject: string, body: string, now: Date, rules: Rules, recent: string[] = [], files: { name: string; text: string }[] = [], cache = true, ends?: string) =>
  callLLM<ParsedEmail>({ purpose: "parse_email", promptVersion: EMAIL_VERSION, system: EMAIL_SYSTEM, input: emailInput(subject, body, now, rules, recent, files, ends), schema: EmailSchema, responseSchema: EMAIL_RESPONSE, preferred: "gemini", cache });

const sign = "\n\nAnchorline Pilot (automated)";
export function ackText(d: Decision, existing: string, notes: string[] = []): string {
  const s: string[] = ["Hi Karthik,"];
  if (d.kind === "apply") {
    s.push(`Done. The pilot's rules are updated, effective ${fmtTime(d.effective)}.`);
    s.push(d.diff.map((x) => `${label(x.key)}: ${show(x.from)} → ${show(x.to)}`).join("\n"));
    if (d.interpretation) s.push(`How I read your message: ${d.interpretation.replace(/^./, (c) => c.toUpperCase())}\nIf you meant something else, reply in your own words and I will correct it.`);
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
  if (notes.length) s.push(notes.join("\n"));
  s.push(`Full record: ${appUrl()}/karthik/rules`);
  return s.join("\n\n") + sign;
}
export type Held = { symbol: string; sector: string | null; weight: number; price: number };
const some = (a: Held[], one: string, many: string) => `${a.length} ${a.length === 1 ? one : many} (${a.map((x) => x.symbol).join(", ")})`;
/** What this change does to the shares held right now, counted from the account. `check` says when the next check happens. */
export function existingText(d: Decision, after: Rules, held: Held[] = [], check = "at the next check while the market is open"): string {
  const keys = new Set(d.diff.map((x) => x.key)), t: string[] = [], has = (...k: (keyof Rules)[]) => k.some((x) => keys.has(x));
  if (has("max_position_pct")) { const big = held.filter((x) => x.weight > after.max_position_pct * 0.95); t.push(big.length ? `${some(big, "holding", "holdings")} ${big.length === 1 ? "is" : "are"} above ${(after.max_position_pct * 0.95).toFixed(1)}% and will be trimmed to ${(after.max_position_pct * 0.8).toFixed(1)}% ${check}` : `any holding above ${(after.max_position_pct * 0.95).toFixed(1)}% is trimmed to ${(after.max_position_pct * 0.8).toFixed(1)}%. ${held.length ? "None is above it now" : "Nothing is held now"}`); }
  if (has("blocked_symbols", "blocked_sectors", "allowed_sectors")) {
    const out = held.filter((x) => after.blocked_symbols.includes(x.symbol) || (x.sector && (after.blocked_sectors.includes(x.sector as never) || (after.allowed_sectors && !after.allowed_sectors.includes(x.sector as never)))));
    t.push(out.length ? `${some(out, "position", "positions")} ${out.length === 1 ? "is" : "are"} no longer allowed and will be sold ${check}` : "no position held now is affected");
  }
  if (has("max_hold_trading_days")) t.push("a shorter limit applies to current holdings too, from the next check; a longer one does not extend them");
  if (has("sell_everything_at") && after.sell_everything_at) { const now = +new Date(after.sell_everything_at) <= +d.effective + 60e3; t.push(now ? (held.length ? `${some(held, "position", "positions")} will be sold ${check}. Nothing new is bought in that session` : "nothing is held, so there is nothing to sell") : "everything is sold at that time"); }
  if (has("trading_paused", "pause_until") && after.trading_paused) t.push(`no new buying${after.pause_until ? "" : " until you write \"resume trading\""}; current holdings are still watched and sold on their normal schedule`);
  if (has("no_trading_days")) t.push("nothing is bought on those dates. Sales still happen, so no holding is left without protection");
  if (has("min_price_usd", "max_price_usd")) { const out = held.filter((x) => x.price < after.min_price_usd || (after.max_price_usd != null && x.price > after.max_price_usd)); t.push(`the price limit is for buying${out.length ? `. ${some(out, "holding", "holdings")} outside it ${out.length === 1 ? "keeps its" : "keep their"} current plan` : ""}`); }
  if (has("max_positions_per_sector", "max_sector_pct")) t.push("the sector limit is for buying; nothing held now is sold because of it");
  if (has("stop_loss_pct", "take_profit_pct", "stop_mode")) t.push("current holdings keep the stop and target they were bought with");
  return t.length ? `${t.join("; ")}.` : "they keep their current plan. The new rules apply to new trades.";
}
/** "in about 5 minutes", or the first check after the next open. */
export async function nextCheck(now: Date): Promise<string> {
  const cal = (await getState<{ cal: TradingDay[] }>("calendar"))?.cal ?? [], d = cal.find((x) => etToUtc(x.date, x.close) > now);
  if (!d) return "at the next check while the market is open";
  const open = etToUtc(d.date, d.open);
  return now >= open ? "at the next check, within about 5 minutes" : `at the first check after the market opens, about ${fmtTime(new Date(+open + 60e3))}`;
}
async function heldNow(): Promise<Held[]> {
  const b = await getState<StoredBook>("book"), ts = await db().select({ symbol: trades.symbol, sector: trades.sector }).from(trades).where(inArray(trades.status, ["open", "closing"]));
  return (b?.positions ?? []).map((p) => ({ symbol: p.symbol, sector: ts.find((t) => t.symbol === p.symbol)?.sector ?? null, weight: (p.marketValue / b!.account.equity) * 100, price: p.currentPrice }));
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
  return v.slice(0, -1).map((x, i) => diffRules({ ...DEFAULT_RULES, ...v[i + 1].p } as Rules, { ...DEFAULT_RULES, ...x.p } as Rules).map((d) => `${d.key}: ${show(d.from)} → ${show(d.to)}`).join("; ")).filter(Boolean);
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

  const rules = await currentRules(now), att = await readAttachments(m.files ?? []), files = att.texts, cal = (await getState<{ cal: TradingDay[] }>("calendar"))?.cal ?? [];
  if (files.length) await db().update(emailsIn).set({ bodyExcerpt: [body, ...files.map((f) => `[${f.name}]\n${f.text}`)].filter(Boolean).join("\n\n").slice(0, 2000) }).where(eq(emailsIn.id, row.id));
  let parsed: ParsedEmail, d: Decision;
  if (!body && !files.length) { parsed = { classification: "other", effective: "now", forbidden_requests: [], symbols_mentioned: [] }; d = { ...decideEmail(parsed, "", rules.raw, now), kind: "clarify", constraint: null }; }
  else { parsed = (await readEmail(m.subject, body, now, rules.raw, await recentDiffs(), files, true, (await runWindow()).runEnd)).data; d = decideEmail(parsed, `${m.subject}\n${body}`, rules.raw, now, cal, files.map((f) => f.text).join("\n")); }

  if (d.kind === "apply") {
    const after = { ...rules.raw, ...d.patch };
    await db().insert(rulesVersions).values({ effectiveFrom: d.effective, createdBy: `email:${m.messageId}`, patch: d.patch, params: after, diffSummary: d.diff.map((x) => `${label(x.key)}: ${show(x.from)} → ${show(x.to)}`).join("; ") + (d.interpretation ? `. How it was read: ${d.interpretation}` : "") || "No visible change", freeTextConstraint: d.constraint, sourceEmailId: row.id }).onConflictDoNothing();
  }
  const after = { ...rules.params, ...d.patch } as Rules, notes = [...att.notes];
  if (d.diff.some((x) => x.key === "report_time_ist")) notes.unshift(reportPlan(after.report_time_ist, cal, now, (await db().select({ k: emailsOut.dedupeKey }).from(emailsOut).where(and(like(emailsOut.dedupeKey, "report:daily:%"), eq(emailsOut.status, "sent")))).map((x) => x.k.slice(-10))).note);
  const text = d.kind === "answer" ? await answer(parsed.symbols_mentioned) + (notes.length ? `\n\n${notes.join("\n")}` : "") : ackText(d, existingText(d, after, await heldNow(), await nextCheck(d.effective)), notes);
  const sent = await sendEmail({ dedupeKey: `reply:${m.messageId}`, type: d.classification === "rule_change" ? "rule_ack" : "reply", to: m.from, subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`, text, inReplyTo: m.messageId, references: [...m.references, m.messageId] });
  if (sent.status === "failed") throw new Error(`Reply failed, will retry: ${sent.error}`);
  const action = { apply: "applied", reject: "refused: outside fixed limits", clarify: "asked for an exact setting", decline_injection: "declined: manipulation or secrets request", answer: "answered from records", acknowledge: "acknowledged" }[d.kind];
  return finish({ classification: d.classification, parsedChange: { model_output: parsed, applied: d.kind === "apply" ? d.patch : {}, refused: d.refused, effective: d.effective, free_text_constraint: d.constraint, interpretation: d.interpretation, attachments: files.map((f) => f.name) }, actionTaken: d.kind === "apply" ? `${action}: ${d.diff.map((x) => words(x.key)).join(", ")}${d.refused.length ? " (part refused)" : ""}` : action, replyEmailId: sent.id });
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
