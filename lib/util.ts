import { createHash } from "node:crypto";
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
/** SIM_FAST makes waits instant inside the simulation only. */
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, process.env.SIM_FAST === "1" ? 0 : ms));
/** Gives up waiting after a while. The work itself is not cancelled. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> { let t: ReturnType<typeof setTimeout>; return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error("timed out")), ms); })]).finally(() => clearTimeout(t)); }
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 1000);
export const squash = (s: string) => s.replace(/\s+/g, " ").trim();
export const escapeHtml = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", reg: "®", trade: "™" };
export function stripHtml(s: string) {
  const dec = (x: string) => x.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
  return squash(dec(s.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")));
}
/** Only http(s) links may ever be stored or rendered. */
export const safeUrl = (u: unknown) => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
export const usd = (n: number, d = 2) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
export const pct = (n: number, d = 2) => `${n >= 0 ? "+" : "-"}${Math.abs(n).toFixed(d)}%`;
export const words = (s: string) => s.replace(/_/g, " ");
