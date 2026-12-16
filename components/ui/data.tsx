import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { direction, signedPct, signedUsd } from "@/lib/format";
import { safeUrl } from "@/lib/util";
import { cx } from "./cx";

/** Gain or loss: always an arrow and a sign as well as a colour. */
export function Delta({ usd, pct, digits = 2, className }: { usd?: number | null; pct?: number | null; digits?: number; className?: string }) {
  const v = usd ?? pct;
  if (v == null) return <span className="text-mute">n/a</span>;
  const s = direction(v, digits);
  return <span className={cx("num inline-flex flex-wrap items-baseline gap-x-1.5", s > 0 ? "text-good" : s < 0 ? "text-bad" : "text-soft", className)}><span className="whitespace-nowrap"><span aria-hidden className="mr-1.5 text-[.7em]">{s > 0 ? "▲" : s < 0 ? "▼" : "•"}</span>{usd != null ? signedUsd(usd, digits) : signedPct(pct!, digits)}</span>{pct != null && usd != null && <span>({signedPct(pct)})</span>}</span>;
}
export const Stat = ({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) => <div className="min-w-0"><div className="eyebrow">{label}</div><div className="num mt-1 text-lg font-semibold">{value}</div>{sub && <div className="mt-0.5 text-[13px] text-mute">{sub}</div>}</div>;
export const Kpi = ({ label, value, sub, className, glow }: { label: string; value: ReactNode; sub?: ReactNode; className?: string; glow?: string }) => <div className={cx("card p-4 sm:p-5", className)} style={glow ? ({ "--glow": glow } as React.CSSProperties) : undefined}>{glow && <div className="glow" aria-hidden />}<div className="relative"><div className="eyebrow">{label}</div><div className="num mt-2 text-[22px] font-semibold leading-tight max-sm:text-[17px] md:max-lg:text-[18px]">{value}</div>{sub && <div className="mt-1.5 text-[13px] text-mute">{sub}</div>}</div></div>;

export type Tone = "good" | "bad" | "warn" | "info" | "mute" | "accent";
const TONE: Record<Tone, string> = { good: "var(--good)", bad: "var(--bad-ink)", warn: "var(--warn)", info: "var(--info-ink)", mute: "var(--mute)", accent: "var(--accent)" };
export const toneColor = (t: Tone) => TONE[t];
export const Badge = ({ tone = "mute", children, className }: { tone?: Tone; children: ReactNode; className?: string }) => <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium", className)} style={{ color: TONE[tone], background: `color-mix(in srgb, ${TONE[tone]} 13%, transparent)` }}>{children}</span>;
export const StatusPill = ({ tone, live, children }: { tone: Tone; live?: boolean; children: ReactNode }) => <span className="inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-raised px-3 text-[13px] text-soft"><span aria-hidden className={cx("dot", live && "dot-live")} style={{ background: TONE[tone] }} />{children}</span>;
/** ✓ pass, ✕ fail, ○ not known yet. */
export const Mark = ({ ok, children }: { ok: boolean | null; children: ReactNode }) => <span className={ok == null ? "text-mute" : ok ? "text-good" : "text-bad"}><span aria-hidden>{ok == null ? "○ " : ok ? "✓ " : "✕ "}</span><span className="sr-only">{ok == null ? "Waiting: " : ok ? "Pass: " : "Fail: "}</span>{children}</span>;
export function Ext({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  const u = safeUrl(href);
  return u ? <a href={u} target="_blank" rel="noopener noreferrer" className={className ?? "link"}>{children}<ArrowUpRight aria-hidden className="ml-0.5 inline size-3.5 align-[-2px]" /><span className="sr-only"> (opens in a new tab)</span></a> : <span>{children}</span>;
}
/** A limit and how close we are to it. Green, then amber at 75%, then red at the limit. `floor` means the value must stay ABOVE the limit. */
export function ProgressLimit({ label, value, limit, unit = "%", digits = 1, floor, note }: { label: string; value: number; limit: number; unit?: string; digits?: number; floor?: boolean; note?: string }) {
  const used = floor ? (value > 0 ? limit / value : 9) : limit > 0 ? value / limit : value > 0 ? 9 : 0, state = floor ? (value < limit ? 2 : used > 0.75 ? 1 : 0) : used > 1 || (used === 1 && unit !== " days") ? 2 : used >= 0.75 ? 1 : 0;
  const f2 = (n: number) => unit === " days" && n === 1 ? "1 day" : `${n.toFixed(digits)}${unit}`, color = [TONE.good, TONE.warn, TONE.bad][state], word = floor ? ["Safe", "Close", "Below minimum"][state] : ["Safe", "Close", "At limit"][state], f = f2;
  return <div><div className="flex items-baseline justify-between gap-3 text-[13px]"><span className="text-soft">{label}</span><span className="font-medium" style={{ color }} title={word === "Safe" ? "Safe: within the limit the committee set" : undefined}>{word}</span></div>
    <div className="mt-1 flex items-baseline gap-1.5"><span className="num text-lg font-semibold">{f(value)}</span><span className="text-[13px] text-mute">{floor ? "min" : "of"} {f(limit)}</span></div>
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-hover" role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={floor ? 100 : limit} aria-valuetext={`${f(value)}, ${floor ? "minimum" : "limit"} ${f(limit)}, ${word}`}><div className="bar-x h-full rounded-full" style={{ width: `${Math.max(used > 0 ? 2 : 0, Math.min(100, used * 100))}%`, background: color }} /></div>{note && <p className="mt-1.5 text-xs text-mute">{note}</p>}</div>;
}
export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-line-strong px-6 py-9 text-center">{icon && <div className="mb-2 grid size-10 place-items-center rounded-full bg-raised text-mute [&_svg]:size-5" aria-hidden>{icon}</div>}<p className="font-medium">{title}</p>{children && <p className="max-w-md text-sm text-mute">{children}</p>}{action && <div className="mt-3 text-sm">{action}</div>}</div>;
}
export const Skeleton = ({ className }: { className?: string }) => <div className={cx("skel", className)} aria-hidden />;

export type Col = { key: string; label: string; right?: boolean; className?: string };
export function DataTable({ cols, rows, caption }: { cols: Col[]; rows: { id: string | number; cells: Record<string, ReactNode> }[]; caption: string }) {
  return <div className="scroll-slim md:overflow-x-auto"><table className="tbl"><caption className="sr-only">{caption}</caption><thead><tr>{cols.map((c) => <th key={c.key} scope="col" className={c.right ? "r" : ""}>{c.label}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.id}>{cols.map((c) => <td key={c.key} data-label={c.label} className={cx(c.right && "r", c.className)}>{r.cells[c.key]}</td>)}</tr>)}</tbody></table></div>;
}
export type Step = { id: string | number; title: ReactNode; at?: ReactNode; body?: ReactNode; tone?: Tone; icon?: ReactNode };
export const Timeline = ({ steps }: { steps: Step[] }) => <ol className="space-y-0">{steps.map((s, i) => <li key={s.id} className="relative flex gap-4 pb-6 last:pb-0">{i < steps.length - 1 && <span aria-hidden className="absolute left-[15px] top-8 h-[calc(100%-2rem)] w-px bg-line-strong" />}<span aria-hidden className="relative z-[1] grid size-8 flex-none place-items-center rounded-full border border-line-strong bg-raised [&_svg]:size-4" style={{ color: TONE[s.tone ?? "mute"] }}>{s.icon ?? <span className="dot" style={{ background: TONE[s.tone ?? "mute"] }} />}</span><div className="min-w-0 flex-1 pt-1"><div className="flex flex-wrap items-baseline justify-between gap-x-4"><span className="font-medium">{s.title}</span>{s.at && <span className="text-[13px] text-mute">{s.at}</span>}</div>{s.body && <div className="mt-1 text-sm text-soft [overflow-wrap:anywhere]">{s.body}</div>}</div></li>)}</ol>;
