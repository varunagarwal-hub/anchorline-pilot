"use client";
import { useSyncExternalStore } from "react";
/** Which period the numbers cover. The choice is kept in the browser and shared by every page. The graded week is always the starting view. */
export type Choice = "graded" | "full";
const KEY = "period", EVT = "period-change";
const read = (): Choice => { try { return localStorage.getItem(KEY) === "full" ? "full" : "graded"; } catch { return "graded"; } };
const sub = (cb: () => void) => { addEventListener(EVT, cb); addEventListener("storage", cb); return () => { removeEventListener(EVT, cb); removeEventListener("storage", cb); }; };
const usePeriod = () => useSyncExternalStore(sub, read, () => "graded" as Choice);
export function ByPeriod({ graded, full }: { graded: React.ReactNode; full: React.ReactNode }) { return usePeriod() === "full" ? <div key="full">{full}</div> : <div key="graded">{graded}</div>; }
export function PeriodSwitch({ graded, full }: { graded: string; full: string }) {
  const p = usePeriod(), set = (v: Choice) => { try { localStorage.setItem(KEY, v); } catch { /* private mode */ } dispatchEvent(new Event(EVT)); };
  return <div role="group" aria-label="Period shown" className="inline-flex max-w-full flex-wrap rounded-2xl border border-line-strong bg-raised p-1 text-[13px]">{([["graded", graded], ["full", full]] as const).map(([k, n]) => <button key={k} type="button" aria-pressed={p === k} onClick={() => set(k)} className={`min-h-8 rounded-xl px-3 ${p === k ? "bg-accent-dim font-medium text-accent" : "text-mute hover:text-ink"}`}>{n}</button>)}</div>;
}
