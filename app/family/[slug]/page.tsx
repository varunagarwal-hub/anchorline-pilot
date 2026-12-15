import { HandCoins, LineChart, PiggyBank, ShoppingBag, Sprout } from "lucide-react";
import Link from "next/link";
import { asc } from "drizzle-orm";
import { notFound } from "next/navigation";
import { TimeChart } from "@/components/charts/time-chart";
import { Card, Delta, EmptyState, Ext, NumberTicker } from "@/components/ui";
import { db, families } from "@/lib/db";
import { clockIst, pct, signedPct, usd, when, whenShort } from "@/lib/format";
import { FAMILIES, TOTAL_UNITS } from "@/lib/seed-data";
import { getBook, getSession, getTrades } from "@/lib/ui-queries";
import { plainEvent, plainExit } from "@/lib/view";
export const revalidate = 60;
export const generateStaticParams = () => FAMILIES.map(([slug]) => ({ slug }));
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) { const { slug } = await params; return { title: FAMILIES.find(([s]) => s === slug)?.[1] ?? "Family" }; }

export default async function P({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params, [all, b, ts, s] = await Promise.all([db().select().from(families).orderBy(asc(families.displayName)), getBook(), getTrades(), getSession()]), f = all.find((x) => x.slug === slug);
  if (!f) notFound();
  const share = f.units / TOTAL_UNITS, value = b.equity * share, pl = value - f.contributionUsd, name = (x: string) => ts.find((t) => t.symbol === x)?.companyName ?? x;
  const opens = s.open ? "We are waiting for news good enough to act on." : s.nextOpen ? `The market opens at ${clockIst(s.nextOpen)} IST.` : "The market is closed.";
  return <div className="mx-auto max-w-5xl">
    <section className="card overflow-hidden p-6 sm:p-9"><div className="glow" aria-hidden /><div className="relative"><h1 className="text-lg text-soft">{f.displayName}</h1><p className="mt-5 text-sm text-mute">Your family&apos;s share</p>
      <div className="hero-num mt-2 text-[42px] sm:text-[56px]"><NumberTicker value={value} format="usd" intro /></div>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-lg"><Delta usd={pl} pct={(pl / f.contributionUsd) * 100} className="font-semibold" /><span className="text-sm text-mute">since you put in {usd(f.contributionUsd, 0)}</span></div>
      <p className="mt-5 text-sm text-mute">That is {pct(share * 100)} of the whole portfolio: {f.units.toFixed(2)} units worth {usd(b.equity / TOTAL_UNITS)} each{b.at ? `, as of ${when(b.at)}` : ""}.</p></div></section>
    <div className="stagger mt-4 grid gap-4">
      <Card title="Your money over time">{b.curve.length > 1 ? <TimeChart height={240} format="usd" label={`Your value over time, now ${usd(value)}`} lines={[{ key: "v", name: "Your share", color: "var(--accent)", area: true, points: b.curve.map((c) => ({ t: c.t, v: c.equity * share })) }]} /> : <EmptyState icon={<LineChart />} title="Your chart starts with the first session">{opens}</EmptyState>}</Card>
      <Card title="What we hold for you"><ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{b.positions.map((p) => <li key={p.symbol} className="rounded-2xl border border-line bg-raised p-4"><p className="truncate font-medium">{name(p.symbol)}</p><p className="num mt-2 text-xl font-semibold">{usd(p.marketValue * share)}</p><p className="mt-1 text-sm"><Delta usd={p.unrealizedPl * share} /> <span className="text-mute">so far</span></p></li>)}<li className="rounded-2xl border border-line bg-raised p-4"><p className="flex items-center gap-2 font-medium"><PiggyBank aria-hidden className="size-5 text-accent" />Cash, kept safe</p><p className="num mt-2 text-xl font-semibold">{usd(b.cash * share)}</p><p className="mt-1 text-sm text-mute">ready for the next good idea</p></li></ul></Card>
      <Card title="Recent decisions">{ts.length ? <ul>{ts.slice(0, 12).map((t) => { const sold = t.status === "closed", good = (t.pnlUsd ?? 0) >= 0, Icon = sold ? (good ? Sprout : HandCoins) : ShoppingBag; return <li key={t.id} className="flex gap-4 border-b border-line py-3.5 first:pt-0 last:border-0 last:pb-0"><span aria-hidden className="grid size-9 flex-none place-items-center rounded-full bg-raised text-soft"><Icon className="size-[18px]" /></span><div className="min-w-0 flex-1"><p>{t.status === "cancelled" ? "Planned to buy" : "Bought"} <span className="font-medium">{t.companyName ?? t.symbol}</span> after it {plainEvent(t.eventType)}{sold ? `. Sold because it ${plainExit[t.exitReason!]}, ${signedPct(t.pnlPct!, 1)}.` : t.status === "cancelled" ? ", but the order did not go through." : ". Still held."}</p><p className="mt-0.5 text-[13px] text-mute">{whenShort(t.exitTime ?? t.entryTime ?? t.createdAt)} IST · <Ext href={t.newsUrl}>Read the news</Ext></p></div></li>; })}</ul> : <EmptyState icon={<Sprout />} title="No trades yet">{opens}</EmptyState>}</Card>
    </div>
    <p className="mt-5 text-[13px] text-mute">Assumption: family contributions are illustrative. They total $100,000 across 14 families, issued as units of $100 on 14 December 2026.</p>
    <nav aria-label="Other families" className="mt-3 flex flex-wrap gap-2">{all.filter((x) => x.slug !== slug).map((x) => <Link key={x.slug} href={`/family/${x.slug}`} className="chip">{x.displayName.replace(" Family", "")}</Link>)}</nav></div>;
}
