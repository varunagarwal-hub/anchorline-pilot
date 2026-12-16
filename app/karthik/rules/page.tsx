import { ArrowRight, Inbox, SlidersHorizontal } from "lucide-react";
import { desc } from "drizzle-orm";
import { Badge, Card, CopyButton, EmptyState, Timeline } from "@/components/ui";
import { db, emailsIn, emailsOut, rulesVersions } from "@/lib/db";
import { env } from "@/lib/env";
import { when, whenShort } from "@/lib/format";
import { label, show } from "@/lib/inbox-logic";
import { DEFAULT_RULES, diffRules, type Rules } from "@/lib/rules";
import { getRules } from "@/lib/ui-queries";
import { words } from "@/lib/util";
export const revalidate = 300;
export const metadata = { title: "Rules & emails" };
/** This page is public, so strangers' addresses are masked and their text is not shown. */
const mask = (a: string) => a.replace(/^(.).*@(.).*(\..+)$/, "$1***@$2***$3");
/** Only a currently authorised sender is named; test senders are not. */
const karthik = (e?: { isAuthorized: boolean; fromAddr: string }) => !!e?.isAuthorized && env().AUTHORIZED_SENDERS.includes(e.fromAddr);
const GROUPS: [string, (keyof Rules)[]][] = [
  ["Size", ["max_position_pct", "target_position_pct", "min_cash_pct", "max_open_positions", "max_new_trades_per_day", "max_positions_per_sector", "max_sector_pct"]],
  ["Selling", ["planned_hold_trading_days", "max_hold_trading_days", "stop_mode", "stop_loss_pct", "take_profit_pct", "time_exit_et", "sell_everything_at"]],
  ["Brakes", ["daily_loss_circuit_breaker_pct", "max_orders_per_hour", "trading_paused", "pause_until", "no_trading_days"]],
  ["What it may buy", ["min_score", "min_independent_sources", "min_price_usd", "max_price_usd", "min_avg_dollar_volume_usd", "blocked_symbols", "blocked_sectors", "allowed_sectors", "allowed_event_types", "blocked_event_types", "blocked_sources"]],
  ["Hours (New York time)", ["no_entry_first_minutes", "no_entry_after_et", "final_day_no_entry_after_et", "final_day_flatten_et"]],
  ["Daily report", ["report_time_ist", "report_extra_recipients"]],
];

export default async function P() {
  const [cur, hist, inn, out] = await Promise.all([getRules(), db().select().from(rulesVersions).orderBy(desc(rulesVersions.id)).limit(50), db().select().from(emailsIn).orderBy(desc(emailsIn.receivedAt)).limit(50), db().select().from(emailsOut).orderBy(desc(emailsOut.createdAt)).limit(50)]);
  const p = cur.params, listed = new Set(GROUPS.flatMap(([, k]) => k)), rest = (Object.keys(p) as (keyof Rules)[]).filter((k) => !listed.has(k)), groups = rest.length ? [...GROUPS, ["Other", rest] as (typeof GROUPS)[number]] : GROUPS;
  const by = (r: (typeof hist)[number]) => r.createdBy.startsWith("email:") ? (karthik(inn.find((e) => e.id === r.sourceEmailId)) ? "email from Karthik" : "test email (sender since removed)") : r.createdBy === "seed" ? "agreed at the start" : r.createdBy === "operator" ? "the pilot team" : r.createdBy.startsWith("system:") ? "the system" : r.createdBy;
  return <><h1 className="mb-4 text-2xl font-semibold tracking-tight">Rules &amp; Emails</h1>
    <div className="stagger grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <Card title={<>Rules in force <Badge tone="accent" className="ml-1">version {cur.id}</Badge></>}><div className="gap-x-10 md:columns-2">{groups.map(([g, keys]) => <section key={g} className="mb-7 break-inside-avoid"><h3 className="mb-1 text-[13px] font-medium text-mute">{g}</h3><dl>{keys.map((k) => <div key={k} className="flex items-baseline justify-between gap-5 border-b border-line py-2 text-sm last:border-0"><dt className="text-soft">{label(k)}</dt><dd className="num text-right font-medium">{show(p[k])}{p.stop_mode === "atr" && (k === "stop_loss_pct" || k === "take_profit_pct") && <span className="block font-sans text-xs font-normal text-mute">only when the daily movement is unknown</span>}</dd></div>)}</dl></section>)}</div><p className="rounded-xl bg-raised p-4 text-[13px] text-mute">Fixed for everyone, and not changeable by email: paper account only, no borrowing, no shorting, no options or crypto, every trade cites its news, one stock never above 25%, cash never below 5%.</p></Card>
      <Card title="Version history" note="Every change, and who asked for it."><Timeline steps={hist.map((r, i) => {
        const prev = hist[i + 1], d = prev ? diffRules({ ...DEFAULT_RULES, ...prev.params } as Rules, { ...DEFAULT_RULES, ...r.params } as Rules) : [];
        return { id: r.id, title: `Version ${r.id}`, at: `${whenShort(r.effectiveFrom)} IST`, icon: <SlidersHorizontal />, tone: i === 0 ? "accent" : "mute", body: <><p className="text-[13px] text-mute">{by(r)}</p>{d.length ? <ul className="mt-2 space-y-1.5">{d.map((x) => <li key={x.key} className="rounded-lg bg-raised px-3 py-2"><span className="block text-[13px]">{label(x.key)}</span><span className="num mt-0.5 flex flex-wrap items-center gap-2"><del className="text-mute">{show(x.from)}</del><ArrowRight aria-label="to" className="size-3.5 text-mute" /><ins className="rounded bg-accent-dim px-1.5 font-medium text-accent no-underline">{show(x.to)}</ins></span></li>)}</ul> : <p className="mt-1">{r.diffSummary}</p>}{(r.createdBy === "operator" || r.createdBy.startsWith("system:") || /How it was read:/.test(r.diffSummary)) && d.length > 0 && <p className="mt-2 text-[13px] text-soft">{r.diffSummary.replace(/^.*?(?=How it was read:)/s, "")}</p>}{r.freeTextConstraint && <p className="mt-2 text-[13px] text-mute">Recorded but not enforced: “{r.freeTextConstraint}”</p>}</> };
      })} /></Card>
      <Card id="inbox" className="scroll-mt-24" title="Emails received" note="Only mail sent to the pilot's own address is read." action={env().PILOT_EMAIL && <span className="flex max-w-full items-center gap-1 rounded-lg bg-raised pl-3 text-[13px]"><span className="num min-w-0 truncate">{env().PILOT_EMAIL}</span><CopyButton text={env().PILOT_EMAIL!} label="Copy pilot address" /></span>}>{inn.length ? <ul>{inn.map((e) => { const k = karthik(e); return <li key={e.id} className="flex gap-4 border-b border-line py-4 first:pt-0 last:border-0 last:pb-0"><span aria-hidden className="grid size-10 flex-none place-items-center rounded-full bg-raised font-medium text-soft">{k ? "K" : "?"}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-baseline justify-between gap-x-4"><span className="font-medium">{k ? "Karthik" : mask(e.fromAddr)}</span><span className="text-[13px] text-mute">{when(e.receivedAt)}</span></div>{k && <p className="text-sm text-soft">{e.subject}</p>}<div className="mt-2 flex flex-wrap gap-2"><Badge tone={e.isAuthorized ? "good" : "bad"}>{e.isAuthorized ? "✓ verified" : "✕ refused"}</Badge><Badge>{words(e.classification ?? "waiting")}</Badge></div><p className="mt-2 text-sm text-soft [overflow-wrap:anywhere]">{e.actionTaken ?? "Waiting to be handled"}</p><p className="mt-1 text-xs text-mute">{e.authResults.reason && `${e.authResults.reason}. `}dkim {e.authResults.dkim}, spf {e.authResults.spf}, dmarc {e.authResults.dmarc}</p></div></li>; })}</ul> : <EmptyState icon={<Inbox />} title="No emails received yet" />}</Card>
      <Card id="sent" className="scroll-mt-24" title="Emails sent">{out.length ? <ul>{out.map((e) => <li key={e.id} className="border-b border-line py-3 first:pt-0 last:border-0 last:pb-0"><details><summary className="cursor-pointer list-none rounded-lg"><span className="block font-medium [overflow-wrap:anywhere]">{e.subject}</span><span className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-mute"><Badge tone={e.status === "sent" ? "info" : e.status === "failed" ? "bad" : "warn"}>{words(e.type)}</Badge>{e.sentAt ? when(e.sentAt) : e.status}<span className="link">Read</span></span></summary><pre className="scroll-slim mt-3 max-h-96 overflow-auto rounded-xl bg-raised p-4 text-sm text-soft">{e.bodyText}</pre></details></li>)}</ul> : <EmptyState icon={<Inbox />} title="No emails sent yet">The first report goes out at {p.report_time_ist} IST on trading days.</EmptyState>}</Card>
    </div></>;
}
