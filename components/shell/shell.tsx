import Link from "next/link";
import { Ago, AutoRefresh, Clock } from "@/components/ui/live";
import { StatusPill } from "@/components/ui/data";
import { clockIst } from "@/lib/format";
import { getHealth, getSession, getTape } from "@/lib/ui-queries";
import { Glyph } from "./logo";
import { Nav, RoleSwitch, type Role } from "./nav";

export async function MarketPill() { const s = await getSession(); return <StatusPill tone={s.open ? "good" : "mute"} live={s.open}>Market {s.open ? "OPEN" : "CLOSED"}</StatusPill>; }
const PHASE = { graded: ["GRADED WINDOW", "good"], extended: ["EXTENDED RUN", "info"], ended: ["ENDED", "mute"] } as const;
export async function PhasePill() { const [t, tone] = PHASE[(await getSession()).phase]; return <StatusPill tone={tone}>{t}</StatusPill>; }
async function Tape({ full }: { full: boolean }) {
  const [items, s] = await Promise.all([getTape(full), getSession()]);
  if (!items.length) return <div role="region" aria-label="Holdings" className="flex h-9 items-center border-b border-line px-4 text-[13px] text-mute sm:px-6">{s.open ? "No holdings yet." : s.nextOpen ? `No holdings yet. The market opens at ${clockIst(s.nextOpen)} IST.` : "No holdings yet."}</div>;
  const one = (copy: boolean) => items.map((i) => { const c = <><span className="num font-medium text-ink">{i.symbol}</span><span className={`num ${i.tone > 0 ? "text-good" : i.tone < 0 ? "text-bad" : "text-mute"}`}>{i.tone > 0 ? "▲ " : i.tone < 0 ? "▼ " : ""}{i.text}</span></>, k = "flex items-center gap-2 whitespace-nowrap text-[13px]"; return i.href ? <Link key={i.key} href={i.href} tabIndex={copy ? -1 : undefined} className={`${k} hover:underline`}>{c}</Link> : <span key={i.key} className={k}>{c}</span>; });
  // Enough copies to fill a wide screen; the loop moves by exactly half the strip.
  const reps = Math.max(1, Math.ceil(14 / items.length)), half = (copy: boolean) => Array.from({ length: reps }, (_, n) => <div key={n} aria-hidden={copy || n > 0} className={`flex gap-8 pr-8 ${copy || n > 0 ? "tape-copy" : ""}`}>{one(copy || n > 0)}</div>);
  return <div role="region" tabIndex={0} aria-label="Holdings and latest decisions" className="tape-wrap scroll-slim flex h-9 items-center overflow-hidden border-b border-line"><div className="tape flex w-max pl-4">{half(false)}{half(true)}</div></div>;
}
export async function Shell({ role, children }: { role: Role; children: React.ReactNode }) {
  const h = await getHealth(), last = Math.max(0, ...h.jobs.map((j) => +(j.lastGoodRun ?? 0)));
  return <><Nav role={role} /><AutoRefresh /><div className="shell-main">
    <header className="sticky top-0 z-30 border-b border-line bg-page/80 backdrop-blur-lg"><div className="flex min-h-[var(--bar-h)] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
      <Link href="/" aria-label="Anchorline, start page" className="md:hidden"><Glyph className="size-7" /></Link>
      <div role="region" aria-label="Status" tabIndex={0} className="scroll-slim order-3 flex w-full gap-2 overflow-x-auto md:order-none md:w-auto">
        <MarketPill /><PhasePill /><StatusPill tone="info">PAPER</StatusPill>
        {role === "karthik" && <StatusPill tone={h.killSwitch.on ? "bad" : "good"}>Kill switch {h.killSwitch.on ? "ON" : "OFF"}</StatusPill>}
        {last > 0 && <StatusPill tone={h.jobs.some((j) => j.status === "stale") ? "warn" : "mute"}>Last sync&nbsp;<Ago at={last} /></StatusPill>}
      </div>
      <div className="flex items-center gap-4"><span className="hidden xl:block"><Clock /></span><RoleSwitch role={role} /></div>
    </div></header>
    <Tape full={role === "karthik"} />
    <main id="main" className="mx-auto max-w-[1600px] px-4 pb-12 pt-5 sm:px-6">{children}</main>
  </div></>;
}
