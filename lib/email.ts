import nodemailer from "nodemailer";
import { and, eq, gte, like, ne } from "drizzle-orm";
import { db, emailsOut } from "./db";
import { alertTo, env, requireEnv } from "./env";
import { errMsg, escapeHtml } from "./util";

export type Mail = { dedupeKey: string; type: "daily_report" | "rule_ack" | "reply" | "alert"; to?: string; subject: string; text: string; html?: string; inReplyTo?: string; references?: string[]; facts?: unknown };
export type Transport = (m: { from: string; replyTo: string; to: string; subject: string; text: string; html: string; inReplyTo?: string; references?: string[]; headers?: Record<string, string> }) => Promise<string>;
const gmail: Transport = async (m) => {
  requireEnv("gmail");
  const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: env().GMAIL_USER, pass: env().GMAIL_APP_PASSWORD }, connectionTimeout: 10_000, socketTimeout: 15_000 });
  return (await t.sendMail(m)).messageId;
};
let transport = gmail;
export const setTransport = (t: Transport) => { transport = t; };
export const layout = (inner: string) => `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1c2430;max-width:680px">${inner}<p style="color:#66707c;font-size:12px;margin-top:24px">Paper-trading pilot. Simulated money. Not investment advice.</p></div>`;
export const textToHtml = (t: string) => layout(t.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>").replace(/(https?:\/\/[^\s<&]+)/g, '<a href="$1">$1</a>')}</p>`).join(""));

/** One dedupe key = at most one email, however often a job is triggered. A failed or crashed send can be retried. */
export async function sendEmail(m: Mail): Promise<{ id: number; status: "sent" | "duplicate" | "failed"; error?: string }> {
  const row = { dedupeKey: m.dedupeKey, type: m.type, toAddr: m.to ?? env().REPORT_TO, subject: m.subject, bodyText: m.text, bodyHtml: m.html ?? textToHtml(m.text), status: "sending" as const, factsJson: m.facts ?? null, createdAt: new Date() };
  let [r] = await db().insert(emailsOut).values(row).onConflictDoNothing().returning({ id: emailsOut.id });
  if (!r) {
    const [old] = await db().select().from(emailsOut).where(eq(emailsOut.dedupeKey, m.dedupeKey));
    if (old.status === "sent" || (old.status === "sending" && Date.now() - +old.createdAt < 5 * 60e3)) return { id: old.id, status: "duplicate" };
    [r] = await db().update(emailsOut).set(row).where(and(eq(emailsOut.id, old.id), ne(emailsOut.status, "sent"))).returning({ id: emailsOut.id });
    if (!r) return { id: old.id, status: "duplicate" };
  }
  try {
    const messageId = await transport({ from: `Anchorline Pilot <${env().PILOT_EMAIL}>`, replyTo: env().PILOT_EMAIL!, to: row.toAddr, subject: m.subject, text: m.text, html: row.bodyHtml, inReplyTo: m.inReplyTo, references: m.references, headers: { "Auto-Submitted": "auto-generated" } });
    await db().update(emailsOut).set({ status: "sent", sentAt: new Date(), messageId, error: null }).where(eq(emailsOut.id, r.id));
    return { id: r.id, status: "sent" };
  } catch (e) { const error = errMsg(e); await db().update(emailsOut).set({ status: "failed", error }).where(eq(emailsOut.id, r.id)); return { id: r.id, status: "failed", error }; }
}
/** Alerts go to the pilot's operator, at most once an hour for each type (the part of the key before the colon), and never throw: a mail outage must not stop an exit. */
export async function alert(key: string, subject: string, text: string) {
  try {
    const type = `alert:${key.split(":")[0]}`, [recent] = await db().select({ id: emailsOut.id }).from(emailsOut).where(and(like(emailsOut.dedupeKey, `${type}:%`), eq(emailsOut.status, "sent"), gte(emailsOut.createdAt, new Date(Date.now() - 3600e3)))).limit(1);
    if (recent) return { id: recent.id, status: "duplicate" as const };
    return await sendEmail({ dedupeKey: `alert:${key}`, type: "alert", subject: `Anchorline alert | ${subject}`, to: alertTo(), text });
  } catch (e) { console.error("[alert]", subject, e); }
}
