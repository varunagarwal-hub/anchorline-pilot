import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Disclaimer } from "@/components/shell/logo";
import "./globals.css";
const sans = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });
export const metadata: Metadata = { title: { default: "Anchorline Pilot", template: "%s | Anchorline Pilot" }, description: "A news-driven paper-trading pilot. Simulated money. Not investment advice." };
export const viewport: Viewport = { themeColor: "#07090d", colorScheme: "dark" };
/** Restores the collapsed sidebar before the first paint, so the page never jumps. */
const NAV = `try{if(localStorage.getItem("nav")==="mini")document.documentElement.dataset.nav="mini"}catch(e){}`;
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning><body><script dangerouslySetInnerHTML={{ __html: NAV }} /><a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-raised focus:px-4 focus:py-2">Skip to content</a><aside aria-label="Notice" className="shell-banner relative"><Disclaimer /></aside>{children}</body></html>;
}
