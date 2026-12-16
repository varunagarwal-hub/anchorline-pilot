"use client";
import { Check, Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ago, clockEt, clockIst, num, pct, signedPct, signedUsd, usd } from "@/lib/format";

const sub = (cb: () => void) => { const i = setInterval(cb, 15e3); return () => clearInterval(i); };
/** Null while rendering on the server, then the time, refreshed every 15 seconds. */
export const useNow = () => useSyncExternalStore(sub, () => Math.floor(Date.now() / 15e3) * 15e3, () => null as number | null);
const RM = "(prefers-reduced-motion: reduce)";
export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia(RM).matches;

export function Ago({ at, className }: { at: number; className?: string }) { const n = useNow(); return <time dateTime={new Date(at).toISOString()} className={className}>{n == null ? `${clockIst(new Date(at))} IST` : ago(n - at)}</time>; }
export function Clock() { const n = useNow(); return <span className="num inline-block min-w-[176px] whitespace-nowrap text-[13px] text-soft">{n == null ? "" : `${clockIst(new Date(n))} IST (${clockEt(new Date(n))} ET)`}</span>; }
/** The time with its zone, and how long ago that was. */
export function LastSync({ at }: { at: number }) { const n = useNow(); return <time dateTime={new Date(at).toISOString()} title={`${clockEt(new Date(at))} ET`}>{clockIst(new Date(at))} IST{n == null ? "" : ` (${ago(n - at)})`}</time>; }
/** A scrolling strip. The copies that fill the loop are added in the browser only, so the page itself holds every item once. */
export function Marquee({ children, copy, reps }: { children: React.ReactNode; copy: React.ReactNode; reps: number }) {
  const on = useSyncExternalStore(() => () => {}, () => true, () => false);
  return <div className="tape flex w-max pl-4"><div className="flex gap-8 pr-8">{children}</div>{on && Array.from({ length: reps * 2 - 1 }, (_, i) => <div key={i} aria-hidden="true" className="tape-copy flex gap-8 pr-8">{copy}</div>)}</div>;
}
/** Asks the server for fresh numbers while the tab is visible: every minute in market hours, every five minutes otherwise. */
export function AutoRefresh({ open }: { open: boolean }) {
  const r = useRouter();
  useEffect(() => { const i = setInterval(() => { if (document.visibilityState === "visible") r.refresh(); }, open ? 60e3 : 300e3); return () => clearInterval(i); }, [r, open]);
  return null;
}
const FMT = { usd, usd0: (n: number) => usd(n, 0), signedUsd, signedPct, pct, int: (n: number) => num(n) };
/** Tweens to a new value and briefly lights up green or red. The first view shows the real number at once: a count-up would briefly show a wrong balance. */
export function NumberTicker({ value, format, className }: { value: number; format: keyof typeof FMT; className?: string }) {
  const text = useRef<HTMLSpanElement>(null), [flash, setFlash] = useState(0), prev = useRef<number | null>(null);
  useEffect(() => {
    const from = prev.current ?? value;
    prev.current = value;
    // Written straight to the page, so a count-up never re-renders React.
    const set = (n: number) => { if (text.current) text.current.textContent = FMT[format](n); };
    if (from === value || reducedMotion()) { set(value); return; }
    let raf = 0; const t0 = performance.now(), ms = 600;
    setFlash(value > from ? 1 : -1); setTimeout(() => setFlash(0), 120);
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); set(k === 1 ? value : from + (value - from) * (1 - (1 - k) ** 3)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); set(value); };
  }, [value, format]);
  return <span className={`relative inline-block ${className ?? ""}`}><span aria-hidden className={`flash ${flash ? "flash-on" : ""}`} style={{ background: flash < 0 ? "var(--bad)" : "var(--good)" }} />{/* One text node only: a hidden copy for screen readers would show up twice in copied or crawled text. */}<span ref={text} suppressHydrationWarning>{FMT[format](value)}</span></span>;
}
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [ok, set] = useState(false);
  return <button type="button" aria-label={ok ? "Copied" : label} onClick={() => navigator.clipboard.writeText(text).then(() => { set(true); setTimeout(() => set(false), 1500); }, () => {})} className="grid size-8 flex-none place-items-center rounded-lg text-mute hover:bg-hover hover:text-ink">{ok ? <Check className="size-4 text-good" /> : <Copy className="size-4" />}</button>;
}
