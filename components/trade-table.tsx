"use client";
import Link from "next/link";
import { useState } from "react";
import { Empty, Ext, Mark, Pl, Scroll } from "./ui";
type Row = { id: string; symbol: string; status: string; when: string; entry: number | null; exit: number | null; pnl: number | null; pnlPct: number | null; days: number | null; exitReason: string; score: number | null; source: string; event: string; url: string; judge: boolean | null };
export function TradeTable({ rows }: { rows: Row[] }) {
  const [q, setQ] = useState(""), [st, setSt] = useState("");
  const list = rows.filter((r) => (!st || r.status === st) && `${r.symbol} ${r.event} ${r.source} ${r.exitReason}`.toLowerCase().includes(q.toLowerCase())), c = "rounded-md border border-line bg-card px-3 py-1.5";
  if (!rows.length) return <Empty>No trades yet. The first one appears here with its news link and written reason.</Empty>;
  return <><div className="mb-3 flex flex-wrap gap-2"><input aria-label="Filter trades" placeholder="Stock, event or source" value={q} onChange={(e) => setQ(e.target.value)} className={c} /><select aria-label="Status" value={st} onChange={(e) => setSt(e.target.value)} className={c}><option value="">All statuses</option>{[...new Set(rows.map((r) => r.status))].map((s) => <option key={s}>{s}</option>)}</select></div>
    <Scroll><table><thead><tr><th>Stock</th><th>Status</th><th>Bought</th><th className="n">In</th><th className="n">Out</th><th className="n">Result</th><th className="n">Days</th><th>Why sold</th><th className="n">Score</th><th>News</th><th>Judge</th></tr></thead><tbody>{list.map((r) => <tr key={r.id}><td><Link href={`/karthik/trades/${r.id}`}>{r.symbol}</Link></td><td>{r.status}</td><td>{r.when}</td><td className="n">{r.entry?.toFixed(2)}</td><td className="n">{r.exit?.toFixed(2)}</td><td className="n">{r.pnl != null && <Pl v={r.pnl} p={r.pnlPct} />}</td><td className="n">{r.days?.toFixed(1)}</td><td>{r.exitReason}</td><td className="n">{r.score?.toFixed(2)}</td><td><Ext href={r.url}>{r.event}</Ext><div className="text-mute">{r.source}</div></td><td><Mark ok={r.judge}>{r.judge == null ? "waiting" : r.judge ? "pass" : "fail"}</Mark></td></tr>)}</tbody></table></Scroll>{!list.length && <Empty>No trades match this filter.</Empty>}</>;
}
