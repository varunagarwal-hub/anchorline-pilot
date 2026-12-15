import type { ReactNode } from "react";
import { cx } from "./cx";
export function Card({ title, note, action, children, className, id, glow, flush }: { title?: ReactNode; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; id?: string; glow?: string; flush?: boolean }) {
  return <section id={id} className={cx("card", flush ? "" : "p-4 sm:p-6", className)} style={glow ? ({ "--glow": glow } as React.CSSProperties) : undefined}>
    {glow && <div className="glow" aria-hidden />}
    {title && <div className={cx("relative mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2", flush && "px-4 pt-4 sm:px-6 sm:pt-6")}><div className="min-w-0"><h2 className="text-[15px] font-semibold">{title}</h2>{note && <p className="mt-0.5 max-w-2xl text-[13px] text-mute">{note}</p>}</div>{action}</div>}
    <div className="relative">{children}</div>
  </section>;
}
