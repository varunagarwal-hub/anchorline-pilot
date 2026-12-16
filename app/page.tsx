import { Bot, Crown, Gauge, GraduationCap, LogOut, Newspaper, Send, ShieldCheck, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { FamilyPickerCard } from "@/components/family/switcher";
import { LandingFx, RoleCard } from "@/components/landing/fx";
import { Glyph, Wordmark } from "@/components/shell/logo";
import { MarketPill, PhasePill } from "@/components/shell/shell";
import { Delta, NumberTicker, StatusPill } from "@/components/ui";
import { clockIst, signedPct, when } from "@/lib/format";
import { getBook, getFamilies, getHealth, getSession, getView, GOAL, score } from "@/lib/ui-queries";
export const revalidate = 300;
const STEPS: [React.ReactNode, string, string][] = [[<Newspaper key="i" />, "News", "Company filings, press releases and Benzinga, every few minutes."], [<Bot key="i" />, "AI reads", "It names the event and must quote the story word for word."], [<Gauge key="i" />, "Score", "Code multiplies confidence, event type, source trust and freshness."], [<ShieldCheck key="i" />, "Risk gate", "Every limit is checked. One failure and there is no trade."], [<Send key="i" />, "Order", "A paper order goes out with a stop and a target attached."], [<LogOut key="i" />, "Exit", "Target, stop, bad news or the third day, whichever is first."], [<GraduationCap key="i" />, "Learn", "The result raises or lowers trust in that source."]];
const K = ({ label, value, sub }: { label: string; value: React.ReactNode; sub: React.ReactNode }) => <div className="min-w-0 border-l border-line-strong pl-5"><dt className="text-sm text-mute">{label}</dt><dd className="hero-num mt-2 text-[34px] sm:text-[40px]">{value}</dd><dd className="mt-2 text-[13px] text-mute">{sub}</dd></div>;

export default async function Home() {
  const [h, v, b, s, fams] = await Promise.all([getHealth(), getView("graded"), getBook(), getSession(), getFamilies()]), { done, wins } = score(v.ts), t = { done: done.length, wins };
  const until = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${s.win.runEnd}T12:00:00Z`));
  return <><LandingFx />
    <div data-hero className="relative overflow-hidden">
      <div data-mesh aria-hidden className="pointer-events-none absolute -inset-x-20 -top-40 h-[720px]"><div className="mesh absolute inset-0" style={{ background: "radial-gradient(38% 46% at 22% 34%, rgba(198,244,50,.13), transparent 70%), radial-gradient(42% 50% at 78% 22%, rgba(76,141,255,.16), transparent 70%)" }} /><div className="absolute inset-0" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px)", backgroundSize: "56px 56px", maskImage: "radial-gradient(70% 70% at 50% 30%, #000, transparent)" }} /></div>
      <div className="relative mx-auto max-w-6xl px-5 sm:px-8">
        <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 py-3"><span className="flex items-center gap-2.5"><Glyph /><Wordmark /></span><div className="flex flex-wrap gap-2"><MarketPill /><PhasePill />{h.killSwitch.on && <StatusPill tone="bad">Kill switch ON</StatusPill>}<span className="hidden sm:block"><StatusPill tone="info">PAPER</StatusPill></span></div></header>
        <main id="main" className="pb-16 pt-14 sm:pt-20">
          <h1 className="max-w-4xl text-[40px] font-semibold leading-[1.05] tracking-[-.035em] sm:text-[64px]">Anchorline Capital: <span className="whitespace-nowrap">News-Driven</span> Pilot</h1>
          <p className="mt-5 max-w-2xl text-lg text-soft">It buys US shares on specific news, sells within three trading days, and writes down the reason for every trade.</p>
          <p className="mt-3 text-sm text-mute">Graded pilot window: 14–18 December 2026 · {s.phase === "ended" ? `the review run ended on ${until}` : `still running for review until ${until}`}</p>
          <dl className="mt-11 grid gap-8 sm:grid-cols-3"><K label="Account value" value={<NumberTicker value={b.equity} format="usd0" />} sub={b.at ? `as of ${when(b.at)}` : "starting value"} /><K label="Return" value={<Delta pct={b.ret} />} sub={b.spyRet == null ? "S&P 500: starts with the first session" : `S&P 500 ${signedPct(b.spyRet)} over the same time`} /><K label="Trades completed in the graded window" value={<><NumberTicker value={t.done} format="int" /><span className="text-mute">/{GOAL}</span></>} sub={t.done ? `${t.wins} made money` : s.open ? "waiting for the first one to finish" : s.nextOpen ? `the market opens at ${clockIst(s.nextOpen)} IST` : "market closed"} /></dl>
          <div className="stagger mt-14 grid gap-4 md:grid-cols-3"><RoleCard href="/karthik" who="Karthik, investment head" what="Every trade, its reason, the news behind it, and what the system costs to run."><SlidersHorizontal /></RoleCard><FamilyPickerCard families={fams} first={fams.find((f) => f.slug === "iyer") ?? fams[0]} /><RoleCard href="/owner" who="Mr Anand, owner" what="How the pilot is doing overall, on one page."><Crown /></RoleCard></div>
        </main>
      </div>
    </div>
    <section className="border-y border-line bg-surface"><div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24"><h2 className="text-3xl font-semibold tracking-tight">How a trade happens</h2><p className="mt-2 max-w-xl text-mute">The AI reads. Code makes every decision.</p>
      <div data-pipe className="relative mt-12"><div aria-hidden className="absolute bottom-6 left-[21px] top-6 w-px bg-line-strong lg:inset-x-0 lg:bottom-auto lg:left-0 lg:top-[21px] lg:h-px lg:w-full"><div data-pipe-line className="h-full w-full origin-top bg-accent lg:origin-left" /></div>
        <ol className="relative grid gap-8 lg:grid-cols-7 lg:gap-5">{STEPS.map(([icon, n, d]) => <li key={n} data-step className="flex gap-5 lg:block"><span aria-hidden className="grid size-11 flex-none place-items-center rounded-full border border-line-strong bg-raised text-accent [&_svg]:size-5">{icon}</span><div className="lg:mt-4"><h3 className="font-semibold">{n}</h3><p className="mt-1 text-sm text-mute">{d}</p></div></li>)}</ol></div></div></section>
    <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-9 text-sm text-mute sm:px-8"><p>Paper trading with simulated money. Not investment advice.</p><nav aria-label="Project links" className="flex gap-6"><a className="link" href="https://github.com/varunagarwal-hub/anchorline-pilot" target="_blank" rel="noopener noreferrer">GitHub</a><a className="link" href="/components-map.png" target="_blank">Components map</a><Link className="link" href="/api/health" prefetch={false}>System health</Link></nav></footer></>;
}
