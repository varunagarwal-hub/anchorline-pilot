"use client";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
export type Series = { key: string; name: string; color: string };
const ist = (t: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...o }).format(t);
export function Lines({ data, series, digits = 2, prefix = "", label, height = 260, domain, step }: { data: Record<string, number | null>[]; series: Series[]; digits?: number; prefix?: string; label: string; height?: number; domain?: [number, number]; step?: boolean }) {
  const f = (v: number) => prefix + v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return <div role="img" aria-label={label} style={{ height }}><ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
    <CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={(t) => ist(t, { day: "numeric", month: "short", hour: "numeric" })} tick={{ fill: "var(--mute)", fontSize: 12 }} stroke="var(--axis)" minTickGap={48} />
    <YAxis domain={domain ?? ["auto", "auto"]} tickFormatter={f} tick={{ fill: "var(--mute)", fontSize: 12 }} stroke="transparent" width={prefix ? 84 : 52} />
    <Tooltip formatter={(v) => f(Number(v))} labelFormatter={(t) => `${ist(Number(t), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} IST`} contentStyle={{ background: "var(--card)", border: "1px solid var(--line)", borderRadius: 8, color: "var(--ink)" }} itemStyle={{ color: "var(--ink)" }} />
    {series.length > 1 && <Legend formatter={(v) => <span style={{ color: "var(--ink)" }}>{v}</span>} />}
    {series.map((s) => <Line key={s.key} type={step ? "stepAfter" : "linear"} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={data.length < 3} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} />)}
  </LineChart></ResponsiveContainer></div>;
}
