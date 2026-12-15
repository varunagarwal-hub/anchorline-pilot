"use client";
import { ArrowLeftRight, BadgeCheck, ChevronLeft, Coins, LayoutDashboard, type LucideIcon, Mail, Newspaper, Server, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Tip } from "@/components/ui/live";
import { Glyph, Wordmark } from "./logo";
export type Role = "karthik" | "family" | "owner";
type Item = { href: string; name: string; short: string; icon: LucideIcon };
const K: Item[] = [{ href: "/karthik", name: "Overview", short: "Overview", icon: LayoutDashboard }, { href: "/karthik/trades", name: "Trades", short: "Trades", icon: ArrowLeftRight }, { href: "/karthik/news", name: "News & Sources", short: "News", icon: Newspaper }, { href: "/karthik/rules", name: "Rules & Emails", short: "Rules", icon: Mail }, { href: "/karthik/costs", name: "Costs", short: "Costs", icon: Coins }, { href: "/karthik/evals", name: "Evals & Readiness", short: "Evals", icon: BadgeCheck }, { href: "/karthik/system", name: "System", short: "System", icon: Server }];
const itemsFor = (r: Role, path: string): Item[] => r === "karthik" ? K : r === "owner" ? [{ href: "/owner", name: "Summary", short: "Summary", icon: Sparkles }] : [{ href: path, name: "Your family", short: "Your family", icon: Users }];
export function Nav({ role }: { role: Role }) {
  const p = usePathname(), items = itemsFor(role, p), on = (h: string) => h === "/karthik" ? p === h : p.startsWith(h);
  const flip = () => { const d = document.documentElement.dataset, v = d.nav === "mini" ? "" : "mini"; d.nav = v; try { localStorage.setItem("nav", v); } catch { /* private mode */ } };
  return <>
    <aside className="shell-nav fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-line bg-surface px-3 py-4 md:flex">
      <Link href="/" aria-label="Anchorline, start page" className="mb-6 flex h-10 items-center gap-2.5 px-2"><Glyph className="size-8 flex-none" /><span className="nav-text"><Wordmark /></span></Link>
      <nav aria-label="Sections" className="space-y-1">{items.map((i) => { const a = on(i.href); return <Tip key={i.href} text={i.name} side="right"><Link href={i.href} aria-label={i.name} aria-current={a ? "page" : undefined} className={`relative flex h-11 items-center gap-3 rounded-xl px-3.5 text-sm ${a ? "bg-accent-dim font-medium text-ink" : "text-soft hover:bg-hover hover:text-ink"}`}><i.icon aria-hidden className={`size-5 flex-none ${a ? "text-accent" : ""}`} /><span className="nav-text truncate">{i.name}</span></Link></Tip>; })}</nav>
      <button type="button" onClick={flip} aria-label="Collapse or expand the sidebar" className="nav-toggle mt-auto flex h-10 items-center gap-3 rounded-xl px-3.5 text-[13px] text-mute hover:bg-hover hover:text-ink"><ChevronLeft aria-hidden className="nav-flip size-5 flex-none" /><span className="nav-text">Collapse</span></button>
    </aside>
    <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line-strong bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">{items.map((i) => { const a = on(i.href); return <Link key={i.href} href={i.href} aria-current={a ? "page" : undefined} className={`flex h-[60px] min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] ${a ? "text-ink" : "text-mute"}`}><i.icon aria-hidden className={`size-5 ${a ? "text-accent" : ""}`} /><span className="max-w-full truncate">{i.short}</span></Link>; })}</nav>
  </>;
}
const ROLES: [Role, string, string][] = [["karthik", "Karthik", "/karthik"], ["family", "Family", "/family/iyer"], ["owner", "Owner", "/owner"]];
export const RoleSwitch = ({ role }: { role: Role }) => <nav aria-label="Switch view" className="flex rounded-full border border-line bg-raised p-0.5 text-[13px]">{ROLES.map(([r, n, h]) => <Link key={r} href={h} aria-current={r === role ? "true" : undefined} className={`flex h-8 items-center rounded-full px-3 ${r === role ? "bg-hover font-medium text-ink" : "text-mute hover:text-ink"}`}>{n}</Link>)}</nav>;
