import { desc } from "drizzle-orm";
import { Card, Empty, Mark, Scroll } from "@/components/ui";
import { db, emailsIn, emailsOut, rulesVersions } from "@/lib/db";
import { env } from "@/lib/env";
import { label, show } from "@/lib/inbox-logic";
import { currentRules, type Rules } from "@/lib/rules";
import { fmtTime } from "@/lib/time";
import { words } from "@/lib/util";
export const revalidate = 60;
export const metadata = { title: "Rules & emails" };
/** This page is public, so strangers' addresses are masked and their text is not shown. */
const mask = (a: string) => a.replace(/^(.).*@(.).*(\..+)$/, "$1***@$2***$3");
/** Only a currently authorised sender is named; test senders are not. */
const karthik = (e?: { isAuthorized: boolean; fromAddr: string }) => !!e?.isAuthorized && env().AUTHORIZED_SENDERS.includes(e.fromAddr);
export default async function P() {
  const [cur, hist, inn, out] = await Promise.all([currentRules(), db().select().from(rulesVersions).orderBy(desc(rulesVersions.id)).limit(50), db().select().from(emailsIn).orderBy(desc(emailsIn.receivedAt)).limit(50), db().select().from(emailsOut).orderBy(desc(emailsOut.createdAt)).limit(50)]);
  return <><Card title={`Rules in force (version ${cur.id})`}><dl className="grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(cur.params).map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-line pb-1"><dt className="text-mute">{label(k as keyof Rules)}</dt><dd className="text-right tabular-nums">{show(v)}</dd></div>)}</dl><p className="mt-4 text-sm text-mute">Fixed for everyone, and not changeable by email: paper account only, no borrowing, no shorting, no options or crypto, every trade cites its news, one stock never above 25%, cash never below 5%.</p></Card>
    <Card title="Rule history"><ol className="space-y-3">{hist.map((r) => <li key={r.id}><span className="font-semibold">Version {r.id}</span> <span className="text-mute">from {fmtTime(r.effectiveFrom)}, by {r.createdBy.startsWith("email:") ? (karthik(inn.find((e) => e.id === r.sourceEmailId)) ? "email from Karthik" : "test email (sender since removed)") : r.createdBy}</span><div>{r.diffSummary}</div>{r.freeTextConstraint && <div className="text-mute">Recorded but not enforced: “{r.freeTextConstraint}”</div>}</li>)}</ol></Card>
    <Card title="Emails received">{env().PILOT_EMAIL && <p className="mb-3 text-mute">Pilot address: {env().PILOT_EMAIL}. Only mail sent to this address is read.</p>}{inn.length ? <Scroll><table><thead><tr><th>Received</th><th>From</th><th>Authentication</th><th>Read as</th><th>Action taken</th></tr></thead><tbody>{inn.map((e) => <tr key={e.id}><td className="whitespace-nowrap">{fmtTime(e.receivedAt)}</td><td>{karthik(e) ? <>Karthik<div className="text-mute">{e.subject}</div></> : mask(e.fromAddr)}</td><td><Mark ok={e.isAuthorized}>{e.isAuthorized ? "verified" : "not verified"}</Mark>{e.authResults.reason && <div>{e.authResults.reason}</div>}<div className="text-mute">dkim {e.authResults.dkim}, spf {e.authResults.spf}, dmarc {e.authResults.dmarc}</div></td><td>{words(e.classification ?? "waiting")}</td><td>{e.actionTaken ?? "waiting"}</td></tr>)}</tbody></table></Scroll> : <Empty>No emails received yet.</Empty>}</Card>
    <Card title="Emails sent">{out.length ? <ul className="space-y-3">{out.map((e) => <li key={e.id}><details><summary className="cursor-pointer"><span className="text-link">{e.subject}</span> <span className="text-mute">{words(e.type)}, {e.sentAt ? fmtTime(e.sentAt) : e.status}</span></summary><pre className="mt-2 rounded-md border border-line p-3">{e.bodyText}</pre></details></li>)}</ul> : <Empty>No emails sent yet.</Empty>}</Card></>;
}
