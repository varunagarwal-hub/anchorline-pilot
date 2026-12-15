import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: { default: "Anchorline Pilot", template: "%s | Anchorline Pilot" }, description: "A news-driven paper-trading pilot. Simulated money. Not investment advice." };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><p className="px-4 py-2 text-center text-sm" style={{ background: "var(--warnbg)", color: "var(--warnink)" }}>Paper-trading pilot. Simulated money. Not investment advice.</p><main className="mx-auto max-w-6xl px-4 pb-16 pt-6">{children}</main></body></html>;
}
