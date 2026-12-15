/** Small SVG figures drawn on the server: no script needed. */
import type { ReactNode } from "react";
export function Sparkline({ values, width = 84, height = 26, label, color, domain }: { values: number[]; width?: number; height?: number; label: string; color?: string; domain?: [number, number] }) {
  if (values.length < 2) return null;
  const lo = domain?.[0] ?? Math.min(...values), hi = domain?.[1] ?? Math.max(...values), y = (v: number) => hi === lo ? height / 2 : height - 3 - ((v - lo) / (hi - lo)) * (height - 6), pts = values.map((v, i) => `${((i / (values.length - 1)) * (width - 6) + 2).toFixed(1)},${y(v).toFixed(1)}`), up = values.at(-1)! >= values[0], c = color ?? (up ? "var(--good)" : "var(--bad)");
  return <svg role="img" aria-label={label} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="inline-block align-middle"><polyline points={pts.join(" ")} fill="none" stroke={c} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" /><circle cx={pts.at(-1)!.split(",")[0]} cy={pts.at(-1)!.split(",")[1]} r="2" fill={c} /></svg>;
}
export function ProgressRing({ value, max, size = 92, children, color = "var(--accent)", label }: { value: number; max: number; size?: number; children?: ReactNode; color?: string; label: string }) {
  const r = size / 2 - 6, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, max ? value / max : 0));
  return <div className="relative grid flex-none place-items-center" style={{ width: size, height: size }} role="img" aria-label={label}><svg width={size} height={size} className="absolute inset-0 -rotate-90"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--hover)" strokeWidth="7" />{f > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${c * f} ${c}`} />}</svg><div className="relative text-center">{children}</div></div>;
}
/** A half-circle dial for a value between two ends. */
export function RadialGauge({ value, min = 0, max = 1, label, size = 108, color = "var(--c1)" }: { value: number; min?: number; max?: number; label: string; size?: number; color?: string }) {
  const r = size / 2 - 7, len = Math.PI * r, f = Math.max(0, Math.min(1, (value - min) / (max - min))), d = `M7 ${size / 2} A${r} ${r} 0 0 1 ${size - 7} ${size / 2}`;
  return <div role="img" aria-label={label} className="relative" style={{ width: size, height: size / 2 + 8 }}><svg width={size} height={size / 2 + 8}><path d={d} fill="none" stroke="var(--hover)" strokeWidth="8" strokeLinecap="round" />{f > 0 && <path d={d} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${len * f} ${len}`} />}</svg><span className="num absolute inset-x-0 bottom-0 text-center text-lg font-semibold">{value.toFixed(2)}</span></div>;
}
