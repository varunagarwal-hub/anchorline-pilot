"use client";
import { ArrowDownRight, ArrowUpRight, CircleSlash, Mail, MailX, Newspaper, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { AnimatePresence, domAnimation, LazyMotion, MotionConfig } from "motion/react";
import * as m from "motion/react-m";
import Link from "next/link";
import { Delta } from "@/components/ui/data";
import { Ago, useNow } from "@/components/ui/live";
import type { Activity } from "@/lib/ui-queries";
const I: Record<Activity["kind"], [LucideIcon, string]> = { news: [Newspaper, "var(--mute)"], rejected: [CircleSlash, "var(--mute)"], buy: [ArrowUpRight, "var(--info-ink)"], sell: [ArrowDownRight, "var(--warn)"], rule: [SlidersHorizontal, "var(--accent)"], mail: [Mail, "var(--info-ink)"], refused: [MailX, "var(--bad-ink)"] };
/** New items slide in; items already on screen stay still when the page refreshes. */
export function Feed({ items }: { items: Activity[] }) {
  const now = useNow();
  return <LazyMotion features={domAnimation}><MotionConfig reducedMotion="user"><ol><AnimatePresence initial={false}>{items.map((a) => {
    const [Icon, c] = I[a.kind], fresh = now != null && now - a.at < 120e3;
    const row = <><span aria-hidden className="grid size-8 flex-none place-items-center rounded-full bg-raised" style={{ color: c }}><Icon className="size-4" /></span><span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-3"><span className="truncate text-sm font-medium">{a.title}</span><span className="flex flex-none items-center gap-1.5 text-xs text-mute">{fresh && <span aria-hidden className="dot dot-live !size-1.5 bg-accent" />}<Ago at={a.at} /></span></span>{a.detail && <span className="line-clamp-2 text-[13px] text-mute first-letter:uppercase">{a.detail}</span>}{a.pnl != null && <Delta usd={a.pnl} className="text-[13px]" />}</span></>;
    return <m.li key={a.id} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} className="border-b border-line last:border-0">{a.href ? <Link href={a.href} className="-mx-2 flex gap-3 rounded-xl px-2 py-2.5 hover:bg-hover">{row}</Link> : <div className="flex gap-3 py-2.5">{row}</div>}</m.li>;
  })}</AnimatePresence></ol></MotionConfig></LazyMotion>;
}
