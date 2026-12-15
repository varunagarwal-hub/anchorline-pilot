"use client";
import { Check, Copy } from "lucide-react";
import { Tooltip as T } from "radix-ui";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ago, clockEt, clockIst, num, pct, signedPct, signedUsd, usd } from "@/lib/format";

const sub = (cb: () => void) => { const i = setInterval(cb, 15e3); return () => clearInterval(i); };
/** Null while rendering on the server, then the time, refreshed every 15 seconds. */
export const useNow = () => useSyncExternalStore(sub, () => Math.floor(Date.now() / 15e3) * 15e3, () => null as number | null);
const RM = "(prefers-reduced-motion: reduce)";
export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia(RM).matches;

export function Ago({ at, className }: { at: number; className?: string }) { const n = useNow(); return <time dateTime={new Date(at).toISOString()} className={className}>{n == null ? clockIst(new Date(at)) : ago(n - at)}</time>; }
export function Clock() { const n = useNow(); return <span className="num inline-block min-w-[176px] whitespace-nowrap text-[13px] text-soft">{n == null ? "" : `${clockIst(new Date(n))} IST (${clockEt(new Date(n))} ET)`}</span>; }
/** Asks the server for fresh numbers once a minute while the tab is visible. */
export function AutoRefresh() {
  const r = useRouter();
  useEffect(() => { const i = setInterval(() => { if (document.visibilityState === "visible") r.refresh(); }, 60e3); return () => clearInterval(i); }, [r]);
  return null;
}
const FMT = { usd, usd0: (n: number) => usd(n, 0), signedUsd, signedPct, pct, int: (n: number) => num(n) };
/** Tweens to a new value and briefly lights up green or red. `intro` also counts up on first view. The server always prints the real number. */
export function NumberTicker({ value, format, intro, className }: { value: number; format: keyof typeof FMT; intro?: boolean; className?: string }) {
  const [shown, set] = useState(value), [flash, setFlash] = useState(0), prev = useRef<number | null>(null);
  useEffect(() => {
    const first = prev.current === null, from = first ? (intro ? value * 0.96 : value) : prev.current!;
    prev.current = value;
    if (from === value || reducedMotion()) { set(value); return; }
    let raf = 0; const t0 = performance.now(), ms = first ? 900 : 600;
    if (!first) { setFlash(value > from ? 1 : -1); setTimeout(() => setFlash(0), 120); }
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); set(k === 1 ? value : from + (value - from) * (1 - (1 - k) ** 3)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); set(value); };
  }, [value, intro]);
  return <span className={`relative inline-block ${className ?? ""}`}><span aria-hidden className={`flash ${flash ? "flash-on" : ""}`} style={{ background: flash < 0 ? "var(--bad)" : "var(--good)" }} /><span aria-hidden>{FMT[format](shown)}</span><span className="sr-only">{FMT[format](value)}</span></span>;
}
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [ok, set] = useState(false);
  return <button type="button" aria-label={ok ? "Copied" : label} onClick={() => navigator.clipboard.writeText(text).then(() => { set(true); setTimeout(() => set(false), 1500); }, () => {})} className="grid size-8 flex-none place-items-center rounded-lg text-mute hover:bg-hover hover:text-ink">{ok ? <Check className="size-4 text-good" /> : <Copy className="size-4" />}</button>;
}
export const Tip = ({ text, side = "top", children }: { text: ReactNode; side?: "top" | "right"; children: ReactNode }) => <T.Provider delayDuration={150}><T.Root><T.Trigger asChild>{children}</T.Trigger><T.Portal><T.Content side={side} sideOffset={8} className="page-in z-50 max-w-64 rounded-lg border border-line-strong bg-raised px-3 py-2 text-[13px] text-soft shadow-xl">{text}</T.Content></T.Portal></T.Root></T.Provider>;
