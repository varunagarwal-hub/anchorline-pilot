import { Power, Server } from "lucide-react";
import { desc, sql } from "drizzle-orm";
import { KillForm } from "@/components/forms";
import { Ago, Badge, Card, DataTable, EmptyState, type Tone } from "@/components/ui";
import { keyOk } from "@/lib/auth";
import { db, jobRuns } from "@/lib/db";
import { when } from "@/lib/format";
import { getHealth } from "@/lib/ui-queries";
export const dynamic = "force-dynamic";
export const metadata = { title: "System", referrer: "no-referrer" as const };
const WHAT: Record<string, string> = { ingest: "collects news", classify: "AI reads the news", decide: "scores and buys", manage: "sells and protects", inbox: "reads rule emails", report: "sends the daily report", snapshot: "records the account", learn: "updates source trust" };
const C = { ok: "var(--good)", error: "var(--bad)", running: "var(--info)", skipped: "var(--mute)" };
const took = (r: { startedAt: Date; finishedAt: Date | null }) => r.finishedAt ? `${((+r.finishedAt - +r.startedAt) / 1e3).toFixed(1)}s` : "";

export default async function P({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  const rank = sql<number>`row_number() over (partition by ${jobRuns.job} order by ${jobRuns.startedAt} desc)`.as("rn"), ranked = db().select({ id: jobRuns.id, job: jobRuns.job, startedAt: jobRuns.startedAt, finishedAt: jobRuns.finishedAt, status: jobRuns.status, rank }).from(jobRuns).as("r");
  const { key } = await searchParams, [h, runs, beats] = await Promise.all([getHealth(), db().select().from(jobRuns).orderBy(desc(jobRuns.startedAt)).limit(40), db().select().from(ranked).where(sql`rn <= 20`).orderBy(ranked.startedAt)]);
  const preview = process.env.VERCEL_ENV === "preview";
  return <><h1 className="mb-4 text-2xl font-semibold tracking-tight">System</h1>
    <Card glow={h.killSwitch.on ? "var(--bad)" : "var(--good)"}><div className="flex items-start gap-4"><span aria-hidden className="grid size-11 flex-none place-items-center rounded-full bg-raised" style={{ color: h.killSwitch.on ? "var(--bad-ink)" : "var(--good)" }}><Power className="size-5" /></span><div><h2 className="text-lg font-semibold">Kill switch is {h.killSwitch.on ? "ON" : "OFF"}</h2><p className="mt-0.5 text-sm text-soft">{h.killSwitch.on ? `${h.killSwitch.reason}. No new buying; selling continues.` : "The system may open new positions."}</p>{key && keyOk(key) ? <KillForm on={h.killSwitch.on} k={key} /> : <p className="mt-1 text-[13px] text-mute">Read only. The operator can change it with the private link.</p>}</div></div></Card>
    {h.missingConfiguration.length > 0 && <Card className="mt-4" title={preview ? "This is a preview copy" : "Not configured yet"}><p className="text-sm text-soft">{preview ? "It reads the live database but has no keys on purpose, so it cannot trade, send email or run jobs." : h.missingConfiguration.join(", ")}</p></Card>}
    <h2 className="mb-3 mt-8 text-lg font-semibold">Jobs</h2>
    <ul className="stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{h.jobs.map((j) => { const own = beats.filter((b) => b.job === j.job), last = own.at(-1), tone: Tone = j.status === "ok" ? "good" : j.status === "stale" ? "bad" : "mute"; return <li key={j.job} className="card p-5"><div className="flex items-center justify-between gap-2"><div><h3 className="font-semibold first-letter:uppercase">{j.job}</h3><p className="text-[13px] text-mute">{WHAT[j.job]}</p></div><Badge tone={tone}>{j.status === "ok" ? "✓ healthy" : j.status === "stale" ? "✕ late" : "not run yet"}</Badge></div>
      <div className="mt-4 flex h-3 items-center gap-1" role="img" aria-label={`Last ${own.length} runs: ${own.filter((b) => b.status === "error").length} failed`}>{Array.from({ length: 20 - own.length }, (_, i) => <span key={`e${i}`} className="size-1.5 rounded-full bg-hover" />)}{own.map((b) => <span key={b.id} title={`${when(b.startedAt)}: ${b.status}`} className={b.status === "error" ? "h-3 w-1.5 rounded-full" : "size-1.5 rounded-full"} style={{ background: C[b.status] }} />)}</div>
      <p className="mt-3 text-[13px] text-mute">{j.lastGoodRun ? <>Last good run <Ago at={+j.lastGoodRun} /></> : "Waiting for its first run"}{last && took(last) && <>, took <span className="num">{took(last)}</span></>}</p></li>; })}</ul>
    <p className="mt-3 text-[13px] text-mute">Each dot is one run, newest on the right. A tall red mark is a failed run. Between sessions, trading jobs run less often.</p>
    <Card className="mt-4" title="Recent runs">{runs.length ? <DataTable caption="Recent runs" cols={[{ key: "t", label: "Started" }, { key: "j", label: "Job" }, { key: "r", label: "Result" }, { key: "d", label: "Took", right: true }, { key: "s", label: "Details" }]} rows={runs.map((r) => ({ id: r.id, cells: { t: <span className="text-[13px] text-soft md:whitespace-nowrap">{when(r.startedAt)}</span>, j: r.job, r: <Badge tone={r.status === "error" ? "bad" : r.status === "ok" ? "good" : r.status === "running" ? "info" : "mute"}>{r.status}</Badge>, d: <span className="num">{took(r)}</span>, s: <span className="num block max-w-xl text-xs text-mute [overflow-wrap:anywhere]">{r.status === "error" ? "Failed. See the server log." : JSON.stringify(r.stats ?? {}).slice(0, 300)}</span> } }))} /> : <EmptyState icon={<Server />} title="No runs yet" />}</Card></>;
}
