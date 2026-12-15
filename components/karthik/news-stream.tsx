"use client";
import { Newspaper } from "lucide-react";
import { useState } from "react";
import { Badge, EmptyState, Ext, type Tone } from "@/components/ui/data";
import { Ago } from "@/components/ui/live";
export type NewsCard = { id: number; headline: string; url: string; source: string; symbols: string[]; at: number; state: "Traded" | "Scored" | "Rejected" | "Skipped" | "Queued" | "Failed"; reason: string | null };
const TONE: Record<NewsCard["state"], Tone> = { Traded: "good", Scored: "info", Rejected: "mute", Skipped: "mute", Queued: "warn", Failed: "bad" };
export function NewsStream({ items }: { items: NewsCard[] }) {
  const [f, set] = useState(""), [n, setN] = useState(12);
  if (!items.length) return <EmptyState icon={<Newspaper />} title="No news collected yet">The sources are checked every few minutes.</EmptyState>;
  const states = (Object.keys(TONE) as NewsCard["state"][]).filter((s) => items.some((i) => i.state === s)), list = items.filter((i) => !f || i.state === f);
  return <><div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter news"><button type="button" aria-pressed={!f} onClick={() => set("")} className="chip">All</button>{states.map((s) => <button key={s} type="button" aria-pressed={f === s} onClick={() => set(s)} className="chip">{s}<span className="num text-mute">{items.filter((i) => i.state === s).length}</span></button>)}</div>
    <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{list.slice(0, n).map((i) => <li key={i.id} className="flex min-w-0 flex-col rounded-2xl border border-line bg-raised p-4"><div className="flex items-center justify-between gap-3 text-xs text-mute"><span className="truncate">{i.source}</span><Ago at={i.at} className="flex-none" /></div><p className="mt-2 line-clamp-3 text-sm font-medium [overflow-wrap:anywhere]"><Ext href={i.url} className="hover:underline">{i.headline}</Ext></p><div className="mt-auto flex flex-wrap items-center gap-2 pt-3"><Badge tone={TONE[i.state]}>{i.state}</Badge>{i.symbols.slice(0, 3).map((s) => <span key={s} className="num text-xs text-soft">{s}</span>)}{i.reason && <span className="w-full text-[13px] text-mute">{i.reason}</span>}</div></li>)}</ul>
    {list.length > n && <button type="button" onClick={() => setN(n + 24)} className="btn mt-4">Show more</button>}</>;
}
