"use client";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { reducedMotion } from "@/components/ui/live";

/** Scroll effects for the landing page only. GSAP and Lenis load after the page is readable, and never when motion is reduced. */
export function LandingFx() {
  useEffect(() => {
    if (reducedMotion()) return;
    let dead = false, off = () => {};
    const go = async () => {
      const [{ gsap }, { ScrollTrigger }, { default: Lenis }] = await Promise.all([import("gsap"), import("gsap/ScrollTrigger"), import("lenis")]);
      if (dead) return;
      gsap.registerPlugin(ScrollTrigger);
      const lenis = new Lenis({ duration: 1 }), tick = (t: number) => lenis.raf(t * 1000);
      lenis.on("scroll", ScrollTrigger.update); gsap.ticker.add(tick); gsap.ticker.lagSmoothing(0);
      const ctx = gsap.context(() => {
        gsap.to("[data-mesh]", { yPercent: 18, ease: "none", scrollTrigger: { trigger: "[data-hero]", start: "top top", end: "bottom top", scrub: true } });
        const wide = window.matchMedia("(min-width:1024px)").matches, span = { trigger: "[data-pipe]", start: "top 85%", end: wide ? "clamp(top 40%)" : "clamp(bottom 70%)", scrub: 0.6 };
        gsap.fromTo("[data-pipe-line]", wide ? { scaleX: 0 } : { scaleY: 0 }, { ...(wide ? { scaleX: 1 } : { scaleY: 1 }), ease: "none", scrollTrigger: span });
        gsap.from("[data-step] > :first-child", { opacity: 0.2, scale: 0.8, stagger: 0.6, duration: 1, ease: "power2.out", scrollTrigger: span });
        gsap.from("[data-step] > :last-child", { y: 22, stagger: 0.6, duration: 1, ease: "power2.out", scrollTrigger: span });
      });
      off = () => { ctx.revert(); gsap.ticker.remove(tick); lenis.destroy(); };
    };
    const id = setTimeout(go, 200);
    return () => { dead = true; clearTimeout(id); off(); };
  }, []);
  return null;
}
/** A role card that leans slightly towards the pointer. */
export function RoleCard({ href, who, what, children }: { href: string; who: string; what: string; children: React.ReactNode }) {
  const el = useRef<HTMLAnchorElement>(null);
  const move = (e: React.PointerEvent) => { const n = el.current; if (!n || e.pointerType !== "mouse" || reducedMotion()) return; const r = n.getBoundingClientRect(); n.style.transform = `perspective(900px) rotateX(${(((e.clientY - r.top) / r.height - 0.5) * -5).toFixed(2)}deg) rotateY(${(((e.clientX - r.left) / r.width - 0.5) * 5).toFixed(2)}deg) translateY(-2px)`; };
  return <Link ref={el} href={href} onPointerMove={move} onPointerLeave={() => { if (el.current) el.current.style.transform = ""; }} className="card card-lift group flex min-h-52 flex-col p-6"><span aria-hidden className="grid size-11 place-items-center rounded-xl bg-raised text-accent [&_svg]:size-5">{children}</span><span className="mt-5 text-lg font-semibold">{who}</span><span className="mt-1 text-sm text-mute">{what}</span><span className="mt-auto flex items-center gap-2 pt-5 text-sm font-medium">Open<ArrowRight aria-hidden className="size-4 -translate-x-1 opacity-60 transition group-hover:translate-x-1 group-hover:text-accent group-hover:opacity-100" /></span></Link>;
}
