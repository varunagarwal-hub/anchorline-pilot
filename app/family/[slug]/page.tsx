import Link from "next/link";
import { asc } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Lines } from "@/components/charts";
import { Card, Empty, Ext, Stat, Stats } from "@/components/ui";
import { db, families } from "@/lib/db";
import { FAMILIES, TOTAL_UNITS } from "@/lib/seed-data";
import { fmtTime } from "@/lib/time";
import { pct, usd } from "@/lib/util";
import { allTrades, book, plainEvent, plainExit } from "@/lib/view";
export const revalidate = 60;
export const generateStaticParams = () => FAMILIES.map(([slug]) => ({ slug }));
export default async function P({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params, [all, b, ts] = await Promise.all([db().select().from(families).orderBy(asc(families.displayName)), book(), allTrades()]), f = all.find((x) => x.slug === slug);
  if (!f) notFound();
  const share = f.units / TOTAL_UNITS, value = b.equity * share, pl = value - f.contributionUsd, name = (s: string) => ts.find((t) => t.symbol === s)?.companyName ?? s;
  return <><Link href="/" className="text-sm">Anchorline Pilot</Link><h1 className="text-2xl font-semibold tracking-tight">{f.displayName}</h1>
    <Card><Stats><Stat label="Your value today" value={usd(value)} sub={b.at ? `as of ${fmtTime(b.at)}` : "starting value"} /><Stat label="You put in" value={usd(f.contributionUsd)} /><Stat label="Gain or loss" value={usd(pl)} tone={pl} sub={pct((pl / f.contributionUsd) * 100)} /><Stat label="Your units" value={f.units.toFixed(2)} sub={`worth ${usd(b.equity / TOTAL_UNITS)} each`} /><Stat label="Your share of the portfolio" value={`${(share * 100).toFixed(1)}%`} /></Stats></Card>
    <Card title="Your value over time">{b.curve.length > 1 ? <Lines label="Family value over time" prefix="$" digits={0} data={b.curve.map((c) => ({ t: c.t, v: c.equity * share }))} series={[{ key: "v", name: "Your value", color: "var(--s1)" }]} /> : <Empty>The chart appears once the market has been open for a while.</Empty>}</Card>
    <Card title="What your money is in"><ul className="space-y-1.5">{b.positions.map((p) => <li key={p.symbol}>{usd(p.marketValue * share)} in {name(p.symbol)}, {p.unrealizedPl >= 0 ? "up" : "down"} {usd(Math.abs(p.unrealizedPl * share))} so far</li>)}<li>{usd(b.cash * share)} in cash</li></ul></Card>
    <Card title="Recent trades">{ts.length ? <ul className="space-y-2">{ts.slice(0, 12).map((t) => <li key={t.id}>Bought {t.companyName ?? t.symbol} after it {plainEvent(t.eventType)}{t.status === "closed" ? `; sold because it ${plainExit[t.exitReason!]}, ${pct(t.pnlPct!, 1)}` : "; still held"}. <Ext href={t.newsUrl}>Read the news</Ext></li>)}</ul> : <Empty>No trades yet. The system waits for news good enough to act on.</Empty>}</Card>
    <p className="mt-4 text-sm text-mute">Assumption: family contributions are illustrative. They total $100,000 across 14 families, issued as units of $100 on 14 December 2026.</p>
    <nav aria-label="Other families" className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm">{all.filter((x) => x.slug !== slug).map((x) => <Link key={x.slug} href={`/family/${x.slug}`}>{x.displayName}</Link>)}</nav></>;
}
