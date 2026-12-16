"use client";
import { ArrowDown, ArrowLeftRight, ArrowUp, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Delta, EmptyState, Ext, Mark } from "@/components/ui/data";
import { CopyButton } from "@/components/ui/live";
import { usd } from "@/lib/format";
export type Row = { id: string; symbol: string; company: string | null; state: "open" | "closed" | "other"; status: string; at: number; when: string; entry: number | null; exit: number | null; pnl: number | null; pnlPct: number | null; days: number | null; exitReason: string; score: number | null; order: string; source: string; site: string; firstSeen: string | null; event: string; url: string; judge: boolean | null };
type Key = "symbol" | "at" | "entry" | "exit" | "pnl" | "days" | "score";
const COLS: [Key | null, string, boolean][] = [["symbol", "Stock", false], [null, "Status", false], ["at", "Bought", false], ["entry", "In", true], ["exit", "Out", true], ["pnl", "Result", true], ["days", "Days", true], ["score", "Score", true], [null, "News", false], [null, "Alpaca order", false], [null, "Judge", false]];
const F: [string, string, (r: Row) => boolean][] = [["all", "All", () => true], ["open", "Open", (r) => r.state === "open"], ["closed", "Closed", (r) => r.state === "closed"], ["win", "Winners", (r) => (r.pnl ?? 0) > 0], ["loss", "Losers", (r) => (r.pnl ?? 0) < 0]];
export function TradeTable({ rows, empty }: { rows: Row[]; empty: string }) {
  const [f, setF] = useState("all"), [src, setSrc] = useState(""), [q, setQ] = useState(""), [sort, setSort] = useState<{ k: Key; up: boolean }>({ k: "at", up: false });
  if (!rows.length) return <EmptyState icon={<ArrowLeftRight />} title="No trades yet" action={<Link className="link" href="/karthik/news#decisions">See the news being assessed</Link>}>{empty}</EmptyState>;
  const sources = [...new Set(rows.map((r) => r.source))].sort(), test = F.find((x) => x[0] === f)![2];
  const list = rows.filter((r) => test(r) && (!src || r.source === src) && `${r.symbol} ${r.order} ${r.company ?? ""} ${r.event} ${r.exitReason}`.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => {
    const x = a[sort.k], y = b[sort.k];
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1; // blanks always last
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.up ? 1 : -1);
  });
  return <><div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filters">{F.map(([k, n, t]) => <button key={k} type="button" aria-pressed={f === k} onClick={() => setF(k)} className="chip">{n}<span className="num text-mute">{rows.filter(t).length}</span></button>)}
      <select aria-label="Source" value={src} onChange={(e) => setSrc(e.target.value)} className="field !min-h-8 !rounded-full !text-[13px]"><option value="">Every source</option>{sources.map((s) => <option key={s}>{s}</option>)}</select><input aria-label="Search trades" placeholder="Stock or event" value={q} onChange={(e) => setQ(e.target.value)} className="field !min-h-8 w-full !rounded-full !text-[13px] sm:w-44" /></div>
    <div className="scroll-slim md:max-h-[70vh] md:overflow-auto"><table className="tbl sticky-head"><caption className="sr-only">Every trade</caption><thead><tr>{COLS.map(([k, n, r]) => <th key={n} scope="col" className={r ? "r" : ""} aria-sort={k && sort.k === k ? (sort.up ? "ascending" : "descending") : undefined}>{k ? <button type="button" onClick={() => setSort({ k, up: sort.k === k ? !sort.up : k === "symbol" })} className="inline-flex items-center gap-1 hover:text-ink">{n}{sort.k === k && (sort.up ? <ArrowUp aria-hidden className="size-3" /> : <ArrowDown aria-hidden className="size-3" />)}</button> : n}</th>)}<th scope="col"><span className="sr-only">Open</span></th></tr></thead>
      <tbody>{list.map((r) => <tr key={r.id} className="group">
        <td data-label="Stock"><div><Link href={`/karthik/trades/${r.id}`} className="num font-semibold hover:underline">{r.symbol}</Link>{r.company && r.company !== r.symbol && <div className="max-w-40 truncate text-xs text-mute">{r.company}</div>}</div></td>
        <td data-label="Status"><div><Badge tone={r.state === "open" ? "info" : "mute"}>{r.status}</Badge>{r.exitReason && <div className="mt-1 text-xs text-mute">{r.exitReason}</div>}</div></td>
        <td data-label="Bought" className="text-[13px] text-soft md:whitespace-nowrap">{r.when}</td><td data-label="In" className="r num">{r.entry != null ? usd(r.entry) : ""}</td><td data-label="Out" className="r num">{r.exit != null ? usd(r.exit) : ""}</td>
        <td data-label="Result" className="r">{r.pnl != null ? <Delta usd={r.pnl} pct={r.pnlPct} /> : r.state === "open" ? <span className="text-mute">running</span> : ""}</td><td data-label="Days" className="r num">{r.days?.toFixed(1)}</td><td data-label="Score" className="r num">{r.score?.toFixed(2)}</td>
        <td data-label="News"><div className="text-[13px] md:whitespace-nowrap"><Ext href={r.url}>{r.event}</Ext><div className="text-mute">Found via: {r.source}</div><div className="text-mute">Source: {r.site}{r.firstSeen && <> · <Ext href={r.firstSeen} className="link">first seen at</Ext></>}</div></div></td><td data-label="Alpaca order"><div className="flex min-w-0 items-center gap-1"><span className="num min-w-0 text-xs [overflow-wrap:anywhere] md:whitespace-nowrap">{r.order}</span><CopyButton text={r.order} label={`Copy the ${r.symbol} order number`} /></div></td><td data-label="Judge" className="text-[13px] md:whitespace-nowrap"><Mark ok={r.judge}>{r.judge == null ? "waiting" : r.judge ? "pass" : "fail"}</Mark></td>
        <td data-label=""><Link href={`/karthik/trades/${r.id}`} aria-label={`View ${r.symbol}`} className="inline-flex items-center gap-1 text-[13px] text-mute transition-transform group-hover:translate-x-0.5 group-hover:text-ink"><span className="transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">View</span><ChevronRight aria-hidden className="size-4" /></Link></td></tr>)}</tbody></table></div>
    {!list.length && <EmptyState title="No trades match these filters" />}</>;
}
