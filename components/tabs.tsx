"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
const T = [["", "Overview"], ["/trades", "Trades"], ["/news", "News & sources"], ["/rules", "Rules & emails"], ["/costs", "Costs"], ["/evals", "Evals & readiness"], ["/system", "System"]];
export function Tabs() { const p = usePathname(); return <nav aria-label="Sections" className="mt-4 flex gap-5 overflow-x-auto border-b border-line">{T.map(([h, n]) => { const on = h ? p.startsWith(`/karthik${h}`) : p === "/karthik"; return <Link key={h} href={`/karthik${h}`} aria-current={on ? "page" : undefined} className={`whitespace-nowrap border-b-2 pb-2 ${on ? "border-[var(--s1)] font-semibold !text-ink" : "border-transparent !text-mute"}`}>{n}</Link>; })}</nav>; }
