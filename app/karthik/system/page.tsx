import { desc } from "drizzle-orm";
import { KillForm } from "@/components/forms";
import { Card, Empty, Mark, Scroll } from "@/components/ui";
import { keyOk } from "@/lib/auth";
import { db, jobRuns } from "@/lib/db";
import { healthReport } from "@/lib/health";
import { fmtTime } from "@/lib/time";
export const dynamic = "force-dynamic";
export const metadata = { title: "System", referrer: "no-referrer" as const };
export default async function P({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  const { key } = await searchParams, [h, runs] = await Promise.all([healthReport(), db().select().from(jobRuns).orderBy(desc(jobRuns.startedAt)).limit(40)]);
  return <><Card title="Kill switch"><p><Mark ok={!h.killSwitch.on}>{h.killSwitch.on ? `ON. ${h.killSwitch.reason}. No new buying; selling continues.` : "Off. The system may open new positions."}</Mark></p>{key && keyOk(key) ? <KillForm on={h.killSwitch.on} k={key} /> : <p className="mt-2 text-sm text-mute">Read only. The operator can change it with the private link.</p>}</Card>
    {h.missingConfiguration.length > 0 && <Card title="Not configured yet"><p>{h.missingConfiguration.join(", ")}</p></Card>}
    <Card title="Jobs"><Scroll><table><thead><tr><th>Job</th><th>State</th><th>Last good run</th></tr></thead><tbody>{h.jobs.map((j) => <tr key={j.job}><td>{j.job}</td><td><Mark ok={j.status === "ok" ? true : j.status === "stale" ? false : null}>{j.status}</Mark></td><td>{j.lastGoodRun ? `${fmtTime(j.lastGoodRun)}, ${j.minutesAgo} min ago` : ""}</td></tr>)}</tbody></table></Scroll></Card>
    <Card title="Recent runs">{runs.length ? <Scroll><table><thead><tr><th>Started</th><th>Job</th><th>Result</th><th>Details</th></tr></thead><tbody>{runs.map((r) => <tr key={r.id}><td className="whitespace-nowrap">{fmtTime(r.startedAt)}</td><td>{r.job}</td><td><Mark ok={r.status === "error" ? false : r.status === "running" ? null : true}>{r.status}</Mark></td><td className="max-w-xl font-mono text-xs [overflow-wrap:anywhere]">{r.status === "error" ? "Failed. See the server log." : JSON.stringify(r.stats ?? {}).slice(0, 300)}</td></tr>)}</tbody></table></Scroll> : <Empty>No runs yet.</Empty>}</Card></>;
}
