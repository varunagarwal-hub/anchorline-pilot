"use client";
import type { IChartApi, ISeriesApi, SeriesMarker, UTCTimestamp } from "lightweight-charts";
import { ToggleGroup } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { num, signedPct, usd } from "@/lib/format";

export type Line = { key: string; name: string; color: string; area?: boolean; dashed?: boolean; step?: boolean; points: { t: number; v: number | null }[] };
export type ChartMark = { t: number; side: "buy" | "sell"; text: string; /** shown next to the matching row under "Show the numbers" */ note?: string };
export type Level = { v: number; label: string; color: string };
type Fmt = "index" | "usd" | "usd0" | "weight";
const F: Record<Fmt, (n: number) => string> = { index: (n) => num(n, 2), usd: (n) => usd(n), usd0: (n) => usd(n, 0), weight: (n) => num(n, 2) };
const OFF = 19800; // India is UTC+5:30 all year. The chart draws UTC, so times are shifted before they go in.
const ist = (sec: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(sec * 1e3);
const full = (sec: number) => `${ist(sec, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).replace(/[ap]m/, (x) => x.toUpperCase())} IST`;
const etDay = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(t);

/** Time chart with a crosshair readout, optional buy and sell marks, price levels and range tabs. Drawn by TradingView Lightweight Charts (Apache-2.0). */
export function TimeChart({ lines, marks = [], levels = [], height = 320, format, label, ranges, min, max, closed }: { /** The market is closed: say when the last point was taken. */ closed?: boolean;  lines: Line[]; marks?: ChartMark[]; levels?: Level[]; height?: number; format: Fmt; label: string; ranges?: boolean; min?: number; max?: number }) {
  const box = useRef<HTMLDivElement>(null), api = useRef<{ chart: IChartApi; s: ISeriesApi<"Line" | "Area">[] } | null>(null);
  const [range, setRange] = useState("pilot"), [hover, setHover] = useState<{ t: number; v: (number | null)[] } | null>(null), [ready, setReady] = useState(false);
  const days = useMemo(() => [...new Set(lines.flatMap((l) => l.points.map((p) => etDay(p.t))))].sort(), [lines]);
  const shown = useMemo(() => { const keep = range === "pilot" ? null : new Set(days.slice(range === "1d" ? -1 : -3)); return lines.map((l) => ({ ...l, points: keep ? l.points.filter((p) => keep.has(etDay(p.t))) : l.points })); }, [lines, days, range]);
  const sig = JSON.stringify([shown, marks, levels]);
  useEffect(() => {
    let dead = false, off = () => {};
    (async () => {
      const L = await import("lightweight-charts");
      if (dead || !box.current) return;
      const css = getComputedStyle(document.documentElement), v = (n: string) => css.getPropertyValue(n).trim(), col = (c: string) => c.startsWith("var(") ? v(c.slice(4, -1)) : c;
      const chart = L.createChart(box.current, { autoSize: true, layout: { background: { color: "transparent" }, textColor: v("--mute"), fontFamily: getComputedStyle(document.body).getPropertyValue("--font-geist-mono") || "monospace", fontSize: 11, attributionLogo: true },
        grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,.05)" } }, rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.14, bottom: 0.1 } }, timeScale: { borderVisible: false, timeVisible: true, fixLeftEdge: true, fixRightEdge: true, tickMarkFormatter: (t: number, type: number) => ist(t, type < 3 ? { day: "numeric", month: "short" } : { hour: "numeric", minute: "2-digit", hour12: true }) },
        crosshair: { vertLine: { color: "rgba(255,255,255,.25)", labelBackgroundColor: v("--hover") }, horzLine: { color: "rgba(255,255,255,.15)", labelBackgroundColor: v("--hover") } }, handleScroll: { vertTouchDrag: false, mouseWheel: false }, handleScale: { mouseWheel: false }, localization: { priceFormatter: F[format], timeFormatter: (t: number) => full(t) } });
      const D = JSON.parse(sig) as [Line[], ChartMark[], Level[]];
      const s = D[0].map((l) => {
        const c = col(l.color), seen = new Map<number, number | null>(); for (const p of l.points) seen.set(Math.floor(p.t / 1e3) + OFF, p.v);
        const data = [...seen].sort((a, b) => a[0] - b[0]).map(([time, value]) => value == null ? { time: time as UTCTimestamp } : { time: time as UTCTimestamp, value });
        const base = { lineWidth: 2 as const, priceLineVisible: false, lastValueVisible: !D[2].length, lineType: l.step ? 1 : 0, lineStyle: l.dashed ? 2 : 0, pointMarkersVisible: data.length < 3, ...(min != null && max != null ? { autoscaleInfoProvider: () => ({ priceRange: { minValue: min, maxValue: max } }) } : D[2].length ? { autoscaleInfoProvider: (o: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => { const r = o(); if (r?.priceRange) { const ls = D[2].map((x) => x.v); r.priceRange.minValue = Math.min(r.priceRange.minValue, ...ls); r.priceRange.maxValue = Math.max(r.priceRange.maxValue, ...ls); } return r; } } : {}) };
        const x = l.area ? chart.addSeries(L.AreaSeries, { ...base, lineColor: c, topColor: c + "33", bottomColor: c + "00" } as never) : chart.addSeries(L.LineSeries, { ...base, color: c } as never);
        x.setData(data as never); return x as ISeriesApi<"Line" | "Area">;
      });
      for (const l of D[2]) s[0]?.createPriceLine({ price: l.v, color: col(l.color), lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: l.label });
      // Marks sit on the nearest point of the first line; several on one point become a count.
      const at = D[0][0]?.points.map((p) => p.t) ?? [], group = new Map<string, ChartMark[]>();
      for (const m of D[1].filter((m) => at.length && m.t >= at[0] - 18e5 && m.t <= at.at(-1)! + 18e5)) { const t = at.reduce((a, b) => Math.abs(b - m.t) < Math.abs(a - m.t) ? b : a), k = `${m.side}${t}`; group.set(k, [...(group.get(k) ?? []), { ...m, t }]); }
      const ms: SeriesMarker<UTCTimestamp>[] = [...group.values()].map((g) => ({ time: (Math.floor(g[0].t / 1e3) + OFF) as UTCTimestamp, position: g[0].side === "buy" ? "belowBar" as const : "aboveBar" as const, shape: g[0].side === "buy" ? "arrowUp" as const : "arrowDown" as const, color: g[0].side === "buy" ? v("--info-ink") : v("--warn"), size: 1, text: g.length > 2 ? `${g.length} ${g[0].side === "buy" ? "buys" : "sells"}` : g.map((m) => m.text).join(", ") })).sort((a, b) => a.time - b.time);
      if (s[0] && ms.length) L.createSeriesMarkers(s[0] as never, ms as never);
      chart.timeScale().fitContent();
      chart.subscribeCrosshairMove((p) => setHover(p.time == null || !p.point ? null : { t: Number(p.time), v: s.map((x) => (p.seriesData.get(x as never) as { value?: number } | undefined)?.value ?? null) }));
      api.current = { chart, s }; setReady(true); off = () => { chart.remove(); api.current = null; };
    })();
    return () => { dead = true; off(); };
  }, [sig, format, min, max]);
  const lastOf = (l: Line) => l.points.findLast((p) => p.v != null)?.v ?? null, rows = shown[0]?.points ?? [];
  const noteAt = new Map<number, string>(); for (const m of marks) if (m.note && rows.length) { const t = rows.reduce((a, b) => (Math.abs(b.t - m.t) < Math.abs(a.t - m.t) ? b : a)).t; noteAt.set(t, [noteAt.get(t), m.note].filter(Boolean).join(", ")); }
  return <figure>
    <div className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-x-5 gap-y-2">
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">{shown.map((l, i) => { const x = hover ? hover.v[i] : lastOf(l); return <li key={l.key} className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-4 rounded" style={{ background: l.color }} /><span className="text-soft">{l.name}</span><span className="num min-w-14 font-medium">{x == null ? "n/a" : F[format](x)}</span>{format === "index" && x != null && <span className="num text-mute">{signedPct(x - 100)}</span>}</li>; })}{hover ? <li className="text-mute">{full(hover.t)}</li> : closed && rows.length > 0 && <li className="text-mute">Last snapshot: {full(Math.floor(rows.at(-1)!.t / 1e3) + OFF)} (market closed)</li>}</ul>
      {ranges && <ToggleGroup.Root type="single" value={range} onValueChange={(v) => v && setRange(v)} aria-label="Chart range" className="flex gap-1">{[["1d", "1D"], ["3d", "3D"], ["pilot", "Pilot"]].map(([v, n]) => <ToggleGroup.Item key={v} value={v} className="chip !min-h-8 !px-3">{n}</ToggleGroup.Item>)}</ToggleGroup.Root>}
    </div>
    <div className="relative overflow-hidden" style={{ height }}><div ref={box} role="group" aria-label={label} className="absolute inset-0" />{ready ? <div aria-hidden className="curtain pointer-events-none absolute inset-0 z-[3] bg-surface" /> : <div aria-hidden className="skel absolute inset-0" />}</div>
    {rows.length > 0 && <details className="mt-2 text-[13px] text-mute"><summary className="w-fit cursor-pointer hover:text-ink">Show the numbers</summary><div className="scroll-slim mt-2 max-h-64 overflow-auto"><table className="w-full text-left"><thead><tr><th className="py-1 pr-4 font-medium">Time</th>{shown.map((l) => <th key={l.key} className="py-1 pr-4 font-medium">{l.name}</th>)}{noteAt.size > 0 && <th><span className="sr-only">What happened</span></th>}</tr></thead><tbody className="num">{(noteAt.size ? rows : rows.slice(-120)).toReversed().map((p) => <tr key={p.t} className={noteAt.has(p.t) ? "bg-accent-dim text-ink" : undefined}><td className="whitespace-nowrap py-1 pr-4">{full(Math.floor(p.t / 1e3) + OFF)}</td>{shown.map((l) => { const x = l.points.find((q) => q.t === p.t)?.v; return <td key={l.key} className="py-1 pr-4">{x == null ? "n/a" : F[format](x)}</td>; })}{noteAt.size > 0 && <td className="whitespace-nowrap py-1 pr-4 font-sans">{noteAt.has(p.t) && `◄ ${noteAt.get(p.t)}`}</td>}</tr>)}</tbody></table></div></details>}
  </figure>;
}
