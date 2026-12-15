/** Which copy of a story to rely on, and whether a link really points at one. Pure, so every rule is covered by a test. */
const WIRE = ["prnewswire", "businesswire", "globenewswire"], WIRE_HOST = /(^|\.)(prnewswire|businesswire|globenewswire)\.com$/, NEWS_HOST = /(^|\.)(reuters|apnews)\.com$/, GOV_HOST = /(^|\.)(sec|federalreserve|fda)\.gov$/;
const host = (u: string) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ""; } };
/** 1 = the filing itself, 2 = the company's own release, 3 = Reuters or AP, 4 = everyone else. */
export function sourceRank(source: string, url: string): 1 | 2 | 3 | 4 {
  const h = host(url);
  return source === "sec_8k" || GOV_HOST.test(h) ? 1 : WIRE.includes(source) || WIRE_HOST.test(h) ? 2 : NEWS_HOST.test(h) ? 3 : 4;
}
const SECTION = /^(news|newsroom|press|press-?releases?|news-releases|latest(-news)?|articles?|stories|topics?|tags?|category|categories|search|markets?|stocks?|quotes?|archives?|media|media-center|investors?|investor-relations|events|all|index(\.\w+)?|default(\.\w+)?|en|en-us|us|home)$/i;
/** Home pages, sections, tags, searches and quote pages change every hour, so they prove nothing about a trade later. */
export function isListingUrl(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return true; }
  if (/(^|\.)sec\.gov$/i.test(u.hostname)) return !/\/archives\/edgar\/data\/\d+\//i.test(u.pathname); // a filing's own "-index.htm" page is the filing
  const parts = u.pathname.split("/").filter(Boolean), last = parts.at(-1) ?? "";
  if (!parts.length) return [...u.searchParams].length === 0 || u.searchParams.has("q") || u.searchParams.has("s");
  if (/^(tags?|topics?|category|categories|search|quotes?|author)$/i.test(parts.at(-2) ?? "") || u.searchParams.has("page") || /^(rss|feed)$/i.test(last)) return true;
  // A story has an id in its address, or a long title.
  const idInQuery = [...u.searchParams].some(([, v]) => /\d{4,}/.test(v) || (/\d/.test(v) && /^[\w-]{8,}$/.test(v)));
  return parts.every((p) => SECTION.test(p) || (/^[a-z]{2,12}$/i.test(p) && parts.length <= 3)) && !idInQuery;
}
const EN = new Set("the of and to in for with on its by from as at an is are has will that this new over per after company results announces reports".split(" "));
const OTHER = new Set("der die das und für mit auf ein eine des dem den von im zum zur le la les du et pour avec sur dans une un aux el los las del y para con por en una que al il lo gli della di e per da do dos das em com uma não é à het een van voor op och att som på".split(" "));
/** Good enough to tell an English release from a German, French or Spanish one. Short or unclear text counts as English. */
export function isEnglish(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.filter((c) => !/\p{Script=Latin}/u.test(c)).length > letters.length * 0.2) return false;
  const w = text.toLowerCase().match(/\p{L}+/gu) ?? [], n = (s: Set<string>) => w.filter((x) => s.has(x)).length, other = n(OTHER), en = n(EN);
  return other < 2 || other <= en;
}
export type Story = { source: string; url: string; headline: string; snippet: string };
/** English first, then the most direct source, then the fullest text. */
export const bestStory = <T extends Story>(items: T[]): T | undefined => [...items].sort((a, b) => Number(isEnglish(`${b.headline} ${b.snippet}`)) - Number(isEnglish(`${a.headline} ${a.snippet}`)) || sourceRank(a.source, a.url) - sourceRank(b.source, b.url) || b.snippet.length - a.snippet.length)[0];
