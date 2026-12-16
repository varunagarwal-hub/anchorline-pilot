import { env, requireEnv } from "./env";
import { sleep } from "./util";
import { etDate, type TradingDay } from "./time";
import type { DayBar } from "./sizing";

export type Account = { equity: number; cash: number; lastEquity: number; longMarketValue: number; multiplier: string };
export type Position = { symbol: string; qty: number; avgEntryPrice: number; currentPrice: number; marketValue: number; unrealizedPl: number };
export type Order = { id: string; clientOrderId: string; symbol: string; side: "buy" | "sell"; type: string; qty: number; filledQty: number; status: string; limitPrice: number | null; filledAvgPrice: number | null; submittedAt: string; filledAt: string | null; legs: Order[]; raw?: unknown };
export type Asset = { symbol: string; name: string; exchange: string; tradable: boolean; class: string };
export type Clock = { isOpen: boolean; timestamp: string; nextOpen: string; nextClose: string };
export type Quote = { ask: number; last: number };
export type OrderRequest = { symbol: string; qty: number; side: "buy" | "sell"; type: "limit" | "market"; timeInForce: "day" | "gtc"; clientOrderId: string; limitPrice?: number; orderClass?: "bracket" | "oco"; takeProfit?: number; stopLoss?: number };

export interface Broker {
  account(): Promise<Account>; clock(): Promise<Clock>; calendar(start: string, end: string): Promise<TradingDay[]>; positions(): Promise<Position[]>;
  orders(q: { status: "open" | "all"; symbol?: string; after?: Date }): Promise<Order[]>;
  orderByClientId(id: string): Promise<Order | null>; submit(o: OrderRequest): Promise<Order>; cancel(id: string): Promise<void>;
  quote(symbol: string): Promise<Quote | null>; priceAt(symbol: string, at: Date): Promise<number | null>;
  /** Finished daily bars, oldest first. Today is left out: its range is not complete. */
  dailyBars(symbol: string): Promise<DayBar[]>;
  dailyStats(symbol: string): Promise<{ last: number; avgDollarVolume: number } | null>; asset(symbol: string): Promise<Asset | null>;
}

export class HttpError extends Error { constructor(public status: number, public body: string, where: string) { super(`${where} -> HTTP ${status}: ${body.slice(0, 300)}`); } }
const DATA = "https://data.alpaca.markets";

export async function alpacaFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  requireEnv("alpaca");
  const get = !init.method || init.method === "GET";
  for (let n = 0; ; n++) {
    let res: Response | undefined, err: unknown;
    try {
      res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(12_000), headers: { "APCA-API-KEY-ID": env().ALPACA_KEY_ID!, "APCA-API-SECRET-KEY": env().ALPACA_SECRET_KEY!, "content-type": "application/json" } });
    } catch (e) { err = e; }
    if (res?.ok) return (res.status === 204 ? undefined : await res.json()) as T;
    // Only reads are retried blindly. A write that fails ambiguously is looked up by client_order_id instead.
    if (get && n < 3 && (!res || res.status === 429 || res.status >= 500)) { await sleep(500 * 2 ** n + Math.random() * 250); continue; }
    if (!res) throw err;
    throw new HttpError(res.status, await res.text(), new URL(url).pathname);
  }
}
const n0 = (v: unknown) => Number(v ?? 0);
export function toOrder(o: any): Order {
  return { id: o.id, clientOrderId: o.client_order_id, symbol: o.symbol, side: o.side, type: o.type, qty: n0(o.qty), filledQty: n0(o.filled_qty), status: o.status, limitPrice: o.limit_price ? Number(o.limit_price) : null,
    filledAvgPrice: o.filled_avg_price ? Number(o.filled_avg_price) : null, submittedAt: o.submitted_at, filledAt: o.filled_at, legs: (o.legs ?? []).map(toOrder), raw: { ...o, legs: undefined } };
}
const t = () => `${env().ALPACA_BASE_URL}/v2`;

export const alpaca: Broker = {
  async account() { const a = await alpacaFetch<any>(`${t()}/account`); return { equity: n0(a.equity), cash: n0(a.cash), lastEquity: n0(a.last_equity), longMarketValue: n0(a.long_market_value), multiplier: a.multiplier }; },
  async clock() { const c = await alpacaFetch<any>(`${t()}/clock`); return { isOpen: c.is_open, timestamp: c.timestamp, nextOpen: c.next_open, nextClose: c.next_close }; },
  async calendar(start, end) { return (await alpacaFetch<any[]>(`${t()}/calendar?start=${start}&end=${end}`)).map((d) => ({ date: d.date, open: d.open, close: d.close })); },
  async positions() { return (await alpacaFetch<any[]>(`${t()}/positions`)).map((p) => ({ symbol: p.symbol, qty: n0(p.qty), avgEntryPrice: n0(p.avg_entry_price), currentPrice: n0(p.current_price), marketValue: n0(p.market_value), unrealizedPl: n0(p.unrealized_pl) })); },
  async orders({ status, symbol, after }) {
    const q = new URLSearchParams({ status, limit: "500", nested: "true", direction: "desc" });
    if (symbol) q.set("symbols", symbol);
    if (after) q.set("after", after.toISOString());
    return (await alpacaFetch<any[]>(`${t()}/orders?${q}`)).map(toOrder);
  },
  async orderByClientId(id) {
    try {
      const o = await alpacaFetch<any>(`${t()}/orders:by_client_order_id?client_order_id=${encodeURIComponent(id)}`);
      return toOrder(await alpacaFetch<any>(`${t()}/orders/${o.id}?nested=true`));
    } catch (e) { if (e instanceof HttpError && e.status === 404) return null; throw e; }
  },
  async submit(o) {
    const body = { symbol: o.symbol, qty: String(o.qty), side: o.side, type: o.type, time_in_force: o.timeInForce, client_order_id: o.clientOrderId,
      ...(o.limitPrice ? { limit_price: o.limitPrice.toFixed(2) } : {}), ...(o.orderClass ? { order_class: o.orderClass } : {}),
      ...(o.takeProfit ? { take_profit: { limit_price: o.takeProfit.toFixed(2) } } : {}), ...(o.stopLoss ? { stop_loss: { stop_price: o.stopLoss.toFixed(2) } } : {}) };
    return toOrder(await alpacaFetch<any>(`${t()}/orders`, { method: "POST", body: JSON.stringify(body) }));
  },
  async cancel(id) { try { await alpacaFetch(`${t()}/orders/${id}`, { method: "DELETE" }); } catch (e) { if (!(e instanceof HttpError && (e.status === 404 || e.status === 422))) throw e; } },
  async quote(symbol) {
    const s = await alpacaFetch<any>(`${DATA}/v2/stocks/${symbol}/snapshot?feed=iex`);
    const last = n0(s?.latestTrade?.p), ask = n0(s?.latestQuote?.ap);
    if (!last) return null;
    // IEX is a thin slice of the market. Ignore asks that are missing or far from the last trade.
    return { last, ask: ask > 0 && Math.abs(ask / last - 1) < 0.01 ? ask : last };
  },
  async priceAt(symbol, at) {
    // Free plans may not query the most recent SIP data, so always use IEX.
    const q = new URLSearchParams({ timeframe: "1Min", feed: "iex", sort: "desc", limit: "1", start: new Date(at.getTime() - 5 * 864e5).toISOString(), end: at.toISOString() });
    const r = await alpacaFetch<any>(`${DATA}/v2/stocks/${symbol}/bars?${q}`);
    return r?.bars?.[0]?.c ?? null;
  },
  async dailyBars(symbol) {
    const q = new URLSearchParams({ timeframe: "1Day", feed: "sip", adjustment: "split", sort: "desc", limit: "20", start: new Date(Date.now() - 45 * 864e5).toISOString(), end: new Date(Date.now() - 20 * 60e3).toISOString() }), today = etDate(new Date());
    const bars: any[] = (await alpacaFetch<any>(`${DATA}/v2/stocks/${symbol}/bars?${q}`))?.bars ?? [];
    return bars.map((b) => ({ date: etDate(new Date(b.t)), high: n0(b.h), low: n0(b.l), close: n0(b.c) })).filter((b) => b.date < today).reverse();
  },
  async dailyStats(symbol) {
    // Consolidated (SIP) volume: IEX alone is ~2-3% of real volume. The free plan allows SIP older than 15 minutes.
    const q = new URLSearchParams({ timeframe: "1Day", feed: "sip", sort: "desc", limit: "20", start: new Date(Date.now() - 45 * 864e5).toISOString(), end: new Date(Date.now() - 20 * 60e3).toISOString() });
    const bars: any[] = (await alpacaFetch<any>(`${DATA}/v2/stocks/${symbol}/bars?${q}`))?.bars ?? [];
    if (!bars.length) return null;
    return { last: bars[0].c, avgDollarVolume: bars.reduce((s, b) => s + b.c * b.v, 0) / bars.length };
  },
  async asset(symbol) { try { const a = await alpacaFetch<any>(`${t()}/assets/${encodeURIComponent(symbol)}`); return { symbol: a.symbol, name: a.name, exchange: a.exchange, tradable: a.tradable && a.status === "active", class: a.class }; } catch (e) { if (e instanceof HttpError && e.status === 404) return null; throw e; } },
};
let current: Broker = alpaca;
export const broker = () => current;
export const setBroker = (b: Broker) => { current = b; };
export const ACTIVE = new Set(["new", "accepted", "held", "partially_filled", "pending_new", "accepted_for_bidding", "pending_cancel", "pending_replace", "calculated", "stopped", "suspended"]);
export const flatten = (os: Order[]): Order[] => os.flatMap((o) => [o, ...flatten(o.legs)]);
