"use client";
import { ArrowRight, ChevronDown, Search, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Delta } from "@/components/ui/data";
import { reducedMotion } from "@/components/ui/live";
import { pct, usd } from "@/lib/format";
import type { FamilyCard } from "@/lib/ui-queries";

/** Arrow keys move between cards, Home and End jump, and Enter follows the link as usual. Up and down work in a grid. */
function arrows(e: KeyboardEvent<HTMLElement>) {
  const all = [...e.currentTarget.querySelectorAll<HTMLAnchorElement>("a[data-family]")], i = all.indexOf(document.activeElement as HTMLAnchorElement);
  if (i < 0) return;
  const cols = all.filter((a) => a.offsetTop === all[0].offsetTop).length, grid = cols < all.length;
  const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1, ...(grid ? { ArrowDown: i + cols, ArrowUp: i - cols } : {}) }[e.key];
  if (to == null) return;
  e.preventDefault();
  all[Math.max(0, Math.min(all.length - 1, to))].focus();
}
function Tile({ f, on, className = "" }: { f: FamilyCard; on?: boolean; className?: string }) {
  return <Link data-family={f.slug} href={`/family/${f.slug}`} prefetch={false} aria-current={on ? "page" : undefined}
    className={`relative flex h-[88px] flex-col justify-between rounded-2xl border px-2.5 py-2.5 sm:px-3.5 ${on ? "family-on border-accent bg-accent-dim" : "border-line bg-surface hover:border-line-strong hover:bg-hover"} ${className}`}>
    <span className="truncate text-[15px] font-semibold">{f.name}<span className="sr-only"> Family</span></span>
    <span className="num flex items-baseline justify-between gap-1"><span className="text-[15px] font-medium">{usd(f.value)}</span><span className="text-xs text-soft">{pct(f.share)}</span></span>
    <span className="flex items-center justify-between gap-2 text-xs"><span><Delta usd={f.day} /><span className="sr-only"> today</span></span>{on && <span className="font-medium text-accent">Viewing</span>}</span></Link>;
}

/** The row at the top of every family page. Only this row scrolls sideways, never the page. */
export function FamilySwitcher({ families }: { families: FamilyCard[] }) {
  const slug = usePathname().split("/")[2], row = useRef<HTMLUListElement>(null), first = useRef(true);
  useEffect(() => {
    const ul = row.current, li = ul?.querySelector<HTMLElement>(`[data-family="${slug}"]`)?.parentElement;
    if (!ul || !li) return;
    ul.scrollTo({ left: li.offsetLeft - (ul.clientWidth - li.offsetWidth) / 2, behavior: first.current || reducedMotion() ? "auto" : "smooth" });
    first.current = false;
  }, [slug]);
  return <nav aria-label="Choose a family" className="flex items-stretch gap-3">
    <ul ref={row} onKeyDown={arrows} className="family-row scroll-slim relative -mx-1 flex min-w-0 flex-1 snap-x snap-proximity gap-2.5 overflow-x-auto px-1 pb-2.5 pt-1">{families.map((f) => <li key={f.slug} className="w-[176px] flex-none snap-center"><Tile f={f} on={f.slug === slug} /></li>)}</ul>
    <Finder families={families} slug={slug} />
  </nav>;
}
/** Type a name to jump. A standard combobox: arrows choose, Enter opens, Escape closes. */
function Finder({ families, slug }: { families: FamilyCard[]; slug: string }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [at, setAt] = useState(0), box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), id = useId(), router = useRouter();
  const hits = families.filter((f) => `${f.name} family`.toLowerCase().includes(q.trim().toLowerCase())), pick = hits[Math.min(at, hits.length - 1)];
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away); return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  useEffect(() => { if (open && pick) document.getElementById(`${id}${pick.slug}`)?.scrollIntoView({ block: "nearest" }); }, [open, pick, id]);
  const close = () => { setOpen(false); button.current?.focus(); }, go = (f: FamilyCard) => { close(); router.push(`/family/${f.slug}`); };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Enter" && pick) { e.preventDefault(); go(pick); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = hits.length; if (n) setAt((Math.min(at, n - 1) + (e.key === "ArrowDown" ? 1 : n - 1)) % n); }
  };
  return <div ref={box} onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }} className="relative hidden flex-none pb-2.5 pt-1 md:block">
    <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => { setQ(""); setAt(0); setOpen(!open); }} className="flex h-[88px] items-center gap-2 rounded-2xl border border-line-strong bg-raised px-4 text-sm font-medium hover:bg-hover">All {families.length} families<ChevronDown aria-hidden className="size-4 text-mute" /></button>
    {open && <div role="dialog" aria-label="Find a family" className="page-in absolute right-0 top-full z-40 w-80 rounded-2xl border border-line-strong bg-raised p-2 shadow-2xl">
      <div className="flex items-center gap-2 px-2"><Search aria-hidden className="size-4 flex-none text-mute" /><input autoFocus role="combobox" aria-label="Family name" aria-expanded="true" aria-controls={`${id}list`} aria-activedescendant={pick ? `${id}${pick.slug}` : undefined} autoComplete="off" placeholder="Type a family name" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={key} className="h-11 w-full min-w-0 rounded-lg bg-transparent px-2 text-[15px] placeholder:text-mute" /></div>
      <ul id={`${id}list`} role="listbox" aria-label="Families" className="scroll-slim mt-1 max-h-80 overflow-y-auto border-t border-line pt-1">{hits.map((f) => <li key={f.slug} id={`${id}${f.slug}`} role="option" aria-selected={f === pick} onPointerMove={() => setAt(hits.indexOf(f))} onClick={() => go(f)} className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 text-sm ${f === pick ? "bg-hover" : ""}`}><span className="font-medium">{f.name}{f.slug === slug && <span className="ml-2 text-xs text-accent">Viewing</span>}</span><span className="num text-[13px] text-soft">{usd(f.value)}</span></li>)}</ul>
      {!hits.length && <p role="status" className="px-3 py-4 text-sm text-mute">No family matches “{q.trim()}”.</p>}
    </div>}
  </div>;
}

/** Landing page card. The card opens the picker; the link below it goes straight to one family. */
export function FamilyPickerCard({ families, first }: { families: FamilyCard[]; first: FamilyCard }) {
  const d = useRef<HTMLDialogElement>(null);
  return <div className="card card-lift group flex min-h-52 flex-col p-6">
    <span aria-hidden className="grid size-11 place-items-center rounded-xl bg-raised text-accent"><Users className="size-5" /></span>
    <button type="button" aria-haspopup="dialog" onClick={() => { d.current?.showModal(); d.current?.querySelector<HTMLElement>("a[data-family]")?.focus(); }} className="mt-5 text-left text-lg font-semibold after:absolute after:inset-0 after:rounded-[18px]">Family view</button>
    <span className="mt-1 text-sm text-mute">Each family&apos;s share of the portfolio, in plain language. Choose one of {families.length}.</span>
    <span className="mt-auto flex flex-wrap items-center justify-between gap-x-4 pt-5 text-sm font-medium"><span aria-hidden className="flex items-center gap-2">Choose<ArrowRight className="size-4 opacity-60 group-hover:text-accent group-hover:opacity-100" /></span><Link href={`/family/${first.slug}`} className="link relative z-[1] py-1 font-normal">Open {first.name} Family</Link></span>
    <Picker d={d} families={families} />
  </div>;
}
function Picker({ d, families }: { d: RefObject<HTMLDialogElement | null>; families: FamilyCard[] }) {
  const id = useId();
  return <dialog ref={d} aria-labelledby={id} data-lenis-prevent onClick={(e) => { if (e.target === e.currentTarget) d.current?.close(); }} className="family-dialog m-auto w-[min(1320px,calc(100vw-24px))] max-w-none rounded-3xl border border-line-strong bg-page text-ink">
    <div className="p-4 sm:p-6"><div className="flex items-center justify-between gap-4"><h2 id={id} className="text-xl font-semibold">Choose a family</h2><button type="button" aria-label="Close" onClick={() => d.current?.close()} className="grid size-11 place-items-center rounded-xl text-mute hover:bg-hover hover:text-ink"><X aria-hidden className="size-5" /></button></div>
      <ul onKeyDown={arrows} className="mt-4 grid grid-cols-2 gap-2.5 md:grid-cols-4 xl:grid-cols-7">{families.map((f) => <li key={f.slug} className="min-w-0"><Tile f={f} /></li>)}</ul>
      <p className="mt-4 text-[13px] text-mute">Family amounts are illustrative (the brief doesn&apos;t give them).</p></div></dialog>;
}
