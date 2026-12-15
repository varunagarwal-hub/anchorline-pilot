import Link from "next/link";
import { Chip } from "@/components/ui";
import { healthReport } from "@/lib/health";
import { tally } from "@/lib/view";
import { fmtTime } from "@/lib/time";
export const revalidate = 60;
const Big = ({ href, who, what }: { href: string; who: string; what: string }) => <Link href={href} className="block rounded-lg border border-line bg-card p-6 hover:border-[var(--s1)] hover:!no-underline"><span className="text-lg font-semibold">{who}</span><span className="mt-1 block text-ink">{what}</span></Link>;
export default async function Home() {
  const [h, t] = await Promise.all([healthReport(), tally()]), last = h.jobs.map((j) => j.lastGoodRun).filter(Boolean).sort((a, b) => +b! - +a!)[0];
  return <><h1 className="mt-6 text-3xl font-semibold tracking-tight">Anchorline Pilot</h1><p className="mt-2 max-w-2xl text-mute">An automated system that buys US shares on specific news, sells within three trading days, and writes down the reason for every trade. 14 to 18 December 2026.</p>
    <div className="mt-5 flex flex-wrap gap-2"><Chip ok={h.marketOpen ? true : null}>US market {h.marketOpen ? "open" : "closed"}</Chip><Chip ok={!h.killSwitch.on}>Kill switch {h.killSwitch.on ? "ON, no new buying" : "off"}</Chip><Chip ok={last ? !h.jobs.some((j) => j.status === "stale") : null}>{last ? `Last run ${fmtTime(last)}` : "Not run yet"}</Chip><Chip>{t.done} of 20 trades completed</Chip></div>
    <div className="mt-8 grid gap-4 md:grid-cols-3"><Big href="/karthik" who="Karthik, investment head" what="Every trade, its reason, the news behind it, and what the system costs to run." /><Big href="/family/iyer" who="Iyer Family" what="One family's share of the portfolio, in plain language." /><Big href="/owner" who="Mr Anand, owner" what="How the pilot is doing overall, on one page." /></div></>;
}
