import { XMLParser } from "fast-xml-parser";
import { alpacaFetch } from "./broker";
import { secUserAgent } from "./env";
import { safeUrl, sleep, squash, stripHtml } from "./util";

export type RawItem = { source: string; sourceSubtype?: string; url: string; headline: string; snippet: string; symbols: string[]; publishedAt: Date; cik?: string; accession?: string };
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", trimValues: true, processEntities: { enabled: true, maxTotalExpansions: 100_000 } as any, htmlEntities: false });
const arr = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const txt = (v: any): string => (v == null ? "" : typeof v === "object" ? String(v["#text"] ?? "") : String(v));
const UA = "AnchorlinePilot/1.0 (paper-trading research)";

async function getText(url: string, ua: string) {
  const r = await fetch(url, { headers: { "user-agent": ua, accept: "*/*" }, cache: "no-store", signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error(`${new URL(url).host} HTTP ${r.status}`);
  return r.text();
}

export async function fetchAlpacaNews(since: Date, maxPages = 6): Promise<RawItem[]> {
  const out: RawItem[] = [];
  let token = "";
  for (let p = 0; p < maxPages; p++) {
    const q = new URLSearchParams({ start: since.toISOString(), limit: "50", include_content: "false", sort: "asc", ...(token ? { page_token: token } : {}) });
    const r = await alpacaFetch<any>(`https://data.alpaca.markets/v1beta1/news?${q}`);
    for (const n of r.news ?? []) {
      const url = safeUrl(n.url);
      if (url) out.push({ source: "alpaca_benzinga", url, headline: stripHtml(n.headline ?? ""), snippet: stripHtml(n.summary ?? "").slice(0, 1500), symbols: n.symbols ?? [], publishedAt: new Date(n.created_at) });
    }
    token = r.next_page_token ?? "";
    if (!token) break;
  }
  return out;
}

/** Tickers count only when the text names an exchange, e.g. "(NASDAQ: ABCD)". Company names are never guessed. */
export function explicitTickers(s: string): string[] {
  return [...new Set([...s.matchAll(/\b(?:NASDAQ|NYSE(?:\s+(?:American|Arca))?|Nasdaq(?:GS|GM|CM)?)\s*:\s*([A-Z]{1,5}(?:\.[A-Z])?)\b/gi)].map((m) => m[1]).filter((x) => x === x.toUpperCase()))];
}
export const RSS_FEEDS: [string, string][] = [
  ["prnewswire", "https://www.prnewswire.com/rss/news-releases-list.rss"],
  ...["financial-services", "health", "business-technology", "energy"].map((c): [string, string] => ["prnewswire", "https://www.prnewswire.com/rss/" + c + "-latest-news/" + c + "-latest-news-list.rss"]),
  ["businesswire", "https://feed.businesswire.com/rss/home/?rss=G1QFDERJXkJeEFpRWg=="],
  ["globenewswire", "https://www.globenewswire.com/RssFeed/orgclass/1/feedTitle/GlobeNewswire%20-%20News%20about%20Public%20Companies"],
  ["fed", "https://www.federalreserve.gov/feeds/press_all.xml"],
];
export function parseRss(source: string, body: string): RawItem[] {
  return arr<any>(xml.parse(body)?.rss?.channel?.item).flatMap((i) => {
    const url = safeUrl(txt(i.link)), publishedAt = new Date(txt(i.pubDate));
    if (!url || isNaN(+publishedAt)) return [];
    const headline = stripHtml(txt(i.title)), snippet = stripHtml(txt(i.description)).slice(0, 1500);
    return [{ source, url, headline, snippet, symbols: explicitTickers(`${headline} ${snippet}`), publishedAt }];
  });
}
export const fetchRss = async (source: string, url: string) => parseRss(source, await getText(url, UA));

export function parse8k(body: string): RawItem[] {
  const seen = new Set<string>();
  return arr<any>(xml.parse(body)?.feed?.entry).flatMap((e) => {
    const title = stripHtml(txt(e.title)), url = safeUrl(arr<any>(e.link)[0]?.["@href"]);
    const m = title.match(/^8-K(?:\/A)?\s*-\s*(.+?)\s*\((\d{10})\)/), acc = txt(e.id).match(/accession-number=([\d-]+)/)?.[1];
    if (!url || !m || !acc || seen.has(acc)) return [];
    seen.add(acc);
    const summary = stripHtml(stripHtml(txt(e.summary)));
    const items = [...summary.matchAll(/Item\s+(\d\.\d{2}):?\s*(.*?)(?=Item\s+\d\.\d{2}|$)/g)].map((x) => ({ code: x[1], label: squash(x[2]) }));
    return [{ source: "sec_8k", sourceSubtype: items.map((x) => x.code).join(","), url, headline: `${m[1]} filed an 8-K: ${items.map((x) => x.label).filter(Boolean).join("; ") || "current report"}`, snippet: "", symbols: [], publishedAt: new Date(txt(e.updated)), cik: String(Number(m[2])), accession: acc }];
  });
}
let tickers: Map<string, string> | undefined;
async function cikToTicker() {
  if (!tickers) { const j = JSON.parse(await getText("https://www.sec.gov/files/company_tickers.json", secUserAgent()!)) as Record<string, { cik_str: number; ticker: string }>; tickers = new Map(); for (const v of Object.values(j)) if (!tickers.has(String(v.cik_str))) tickers.set(String(v.cik_str), v.ticker.replace("-", ".")); }
  return tickers;
}
export async function fetch8k(): Promise<RawItem[]> {
  const ua = secUserAgent();
  if (!ua) throw new Error("SEC needs a contact address: set SEC_USER_AGENT");
  const items = parse8k(await getText("https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&count=100&output=atom", ua));
  const map = await cikToTicker();
  return items.map((i) => ({ ...i, symbols: map.has(i.cik!) ? [map.get(i.cik!)!] : [] }));
}
/** The feed has only item codes. Read the start of the attached press release so there is real evidence to quote. */
export async function filingSnippet(indexUrl: string): Promise<string> {
  const ua = secUserAgent()!;
  const html = await getText(indexUrl, ua);
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
  const pick = (re: RegExp) => rows.find((r) => re.test(stripHtml(r)) && /href="[^"]+\.html?"/i.test(r));
  const href = (pick(/EX-99\.?\d*/i) ?? pick(/\b8-K\b/))?.match(/href="([^"]+)"/i)?.[1]?.replace("/ix?doc=", "");
  if (!href) return "";
  const url = new URL(href, "https://www.sec.gov");
  if (url.host !== "www.sec.gov") return "";
  await sleep(150); // well under SEC's 10 requests a second
  const t = stripHtml(await getText(url.href, ua));
  const start = t.search(/\b(announced|today reported|reported (?:financial|results|record)|entered into)\b/i);
  return t.slice(start > 200 ? start - 200 : 0).slice(0, 1500);
}
export function sectorFromSic(sic: number): string {
  const within = (...r: [number, number][]) => r.some(([a, b]) => sic >= a && sic <= b);
  if (within([2830, 2836], [3826, 3826], [3840, 3851], [5122, 5122], [5912, 5912], [6324, 6324], [8000, 8099], [8731, 8731])) return "healthcare";
  if (within([3570, 3579], [3660, 3679], [3812, 3812], [3825, 3825], [7370, 7379])) return "technology";
  if (within([1300, 1389], [2900, 2999], [4610, 4619], [1220, 1221])) return "energy";
  if (within([4900, 4991])) return "utilities";
  if (within([6500, 6552], [6798, 6798])) return "real_estate";
  if (within([6000, 6799])) return "financials";
  if (within([4800, 4899], [2710, 2741], [7810, 7829])) return "communications";
  if (within([1000, 1499], [2600, 2699], [2800, 2829], [2840, 2899], [3300, 3399])) return "materials";
  if (within([100, 999], [2000, 2399], [2500, 2599], [3000, 3199], [3630, 3659], [3710, 3716], [5000, 5999], [7000, 7299], [7830, 7999])) return "consumer";
  if (within([1500, 1799], [3400, 3999], [4000, 4799], [7300, 7369], [7380, 7699], [8700, 8799])) return "industrials";
  return "other";
}
export async function fetchSector(symbol: string): Promise<string | null> {
  const ua = secUserAgent();
  if (!ua) return null;
  const cik = [...(await cikToTicker())].find(([, t]) => t === symbol)?.[0];
  if (!cik) return null;
  await sleep(120);
  const j = JSON.parse(await getText(`https://data.sec.gov/submissions/CIK${cik.padStart(10, "0")}.json`, ua));
  return j.sic ? sectorFromSic(Number(j.sic)) : null;
}
