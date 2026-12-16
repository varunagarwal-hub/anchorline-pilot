import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../lib/db/schema";
import { setDb, type DB } from "../lib/db";
import { HttpError, type Broker, type Order, type OrderRequest } from "../lib/broker";
import { setTransport } from "../lib/email";
import { seed } from "../lib/seed";
import { etDate, etToUtc } from "../lib/time";
import { CAL } from "./suite-a";

/** A real Postgres, in memory, with the real migrations. */
export async function testDb() {
  process.env.SIM_FAST = "1";
  const d = drizzle(new PGlite(), { schema });
  await migrate(d, { migrationsFolder: "./drizzle" });
  setDb(d as unknown as DB);
  await seed();
  return d;
}
export const outbox: { subject: string; text: string; to: string; inReplyTo?: string }[] = [];
export const captureMail = () => { outbox.length = 0; setTransport(async (m) => { outbox.push(m); return `<sim-${outbox.length}@test>`; }); };

type SimOrder = Omit<Order, "legs"> & { legs: SimOrder[]; tif: string; stop?: number; pair?: string; isChild?: boolean };
const DONE = new Set(["filled", "canceled", "expired", "rejected"]);

/** Simulated Alpaca: bracket/OCO legs reserve shares, day orders expire, duplicate client ids and oversells are refused. */
export class SimBroker implements Broker {
  now = etToUtc("2026-12-14", "09:00");
  cash = 100_000; minCash = 100_000; lastEquity = 100_000;
  pos = new Map<string, { qty: number; avg: number }>();
  all: SimOrder[] = []; submits: string[] = []; dropNextResponse = false;
  private n = 0;
  constructor(public price: (s: string, t: Date) => number) {}

  px(s: string, t = this.now) { return Math.round(this.price(s, t) * 100) / 100; }
  private flat() { return this.all.flatMap((o) => [o, ...o.legs]); }
  private byId(id?: string) { return this.flat().find((o) => o.id === id); }
  isOpen() { const d = CAL.find((x) => x.date === etDate(this.now)); return !!d && this.now >= etToUtc(d.date, d.open) && this.now < etToUtc(d.date, d.close); }
  equity() { return this.cash + [...this.pos].reduce((s, [k, p]) => s + p.qty * this.px(k), 0); }

  async clock() { return { isOpen: this.isOpen(), timestamp: this.now.toISOString(), nextOpen: this.now.toISOString(), nextClose: new Date(+this.now + 3600e3).toISOString() }; }
  async calendar() { return CAL; }
  async account() { return { equity: this.equity(), cash: this.cash, lastEquity: this.lastEquity, longMarketValue: this.equity() - this.cash, multiplier: "1" }; }
  async positions() { return [...this.pos].map(([symbol, p]) => ({ symbol, qty: p.qty, avgEntryPrice: p.avg, currentPrice: this.px(symbol), marketValue: p.qty * this.px(symbol), unrealizedPl: p.qty * (this.px(symbol) - p.avg) })); }
  async orders(q: { status: "open" | "all"; symbol?: string; after?: Date }): Promise<Order[]> {
    const live = (o: SimOrder): boolean => !DONE.has(o.status) || o.legs.some(live);
    return structuredClone(this.all.filter((o) => (!q.symbol || o.symbol === q.symbol) && (!q.after || +new Date(o.submittedAt) > +q.after) && (q.status === "all" || live(o))));
  }
  async orderByClientId(id: string): Promise<Order | null> { const o = this.flat().find((x) => x.clientOrderId === id); return o ? structuredClone(o) : null; }

  private make(r: OrderRequest, side: "buy" | "sell", type: string, limitPrice: number | null, o: Partial<SimOrder> = {}): SimOrder {
    const id = `o${++this.n}`;
    return { id, clientOrderId: `leg-${id}`, symbol: r.symbol, side, type, qty: r.qty, filledQty: 0, status: "new", limitPrice, filledAvgPrice: null, submittedAt: new Date(+this.now + this.n).toISOString(), filledAt: null, legs: [], tif: r.timeInForce, ...o };
  }
  async submit(r: OrderRequest): Promise<Order> {
    if (this.flat().some((o) => o.clientOrderId === r.clientOrderId)) throw new HttpError(422, "client_order_id must be unique", "sim");
    this.submits.push(r.clientOrderId);
    if (r.side === "sell") {
      // One leg of each pair holds the shares; its partner is marked isChild.
      const reserved = this.flat().filter((o) => o.symbol === r.symbol && o.side === "sell" && !DONE.has(o.status) && !o.isChild).reduce((s, o) => s + o.qty, 0);
      if ((this.pos.get(r.symbol)?.qty ?? 0) - reserved < r.qty) throw new HttpError(403, "insufficient qty available for order", "sim");
    }
    const top = this.make(r, r.side, r.type, r.limitPrice ?? (r.orderClass === "oco" ? r.takeProfit! : null), { clientOrderId: r.clientOrderId });
    if (r.orderClass) {
      const stop = this.make(r, "sell", "stop", null, { stop: r.stopLoss, status: "held", isChild: true });
      const target = r.orderClass === "oco" ? top : this.make(r, "sell", "limit", r.takeProfit!, { status: "held" });
      stop.pair = target.id; target.pair = stop.id;
      top.legs = r.orderClass === "oco" ? [stop] : [target, stop];
    }
    this.all.push(top);
    this.match();
    if (this.dropNextResponse) { this.dropNextResponse = false; throw new Error("socket hang up"); }
    return structuredClone(top);
  }
  private end(o: SimOrder | undefined, status = "canceled") { if (o && !DONE.has(o.status)) o.status = status; }
  async cancel(id: string) {
    const o = this.byId(id);
    if (!o) return;
    this.end(o); this.end(this.byId(o.pair));
    if (!o.filledQty) o.legs.forEach((l) => this.end(l));
  }
  private fill(o: SimOrder, price: number) {
    Object.assign(o, { status: "filled", filledQty: o.qty, filledAvgPrice: price, filledAt: new Date(+this.now + ++this.n).toISOString() });
    const p = this.pos.get(o.symbol) ?? { qty: 0, avg: 0 }, sign = o.side === "buy" ? 1 : -1;
    if (sign > 0) p.avg = (p.avg * p.qty + price * o.qty) / (p.qty + o.qty);
    p.qty += sign * o.qty; this.cash -= sign * price * o.qty; this.minCash = Math.min(this.minCash, this.cash);
    if (p.qty < 0) throw new Error(`SHORT POSITION in ${o.symbol}`);
    if (p.qty) this.pos.set(o.symbol, p); else this.pos.delete(o.symbol);
    this.end(this.byId(o.pair));
  }
  private hit(o: SimOrder) {
    const m = this.px(o.symbol);
    return o.type === "market" || (o.stop !== undefined ? m <= o.stop : o.side === "buy" ? m <= o.limitPrice! : m >= o.limitPrice!);
  }
  match() {
    if (!this.isOpen()) return;
    for (const top of this.all) {
      if (!DONE.has(top.status) && this.hit(top)) this.fill(top, this.px(top.symbol));
      if (top.side === "buy" && top.status !== "filled") continue;
      for (const l of top.legs) if (!DONE.has(l.status) && this.hit(l)) this.fill(l, this.px(l.symbol));
    }
  }
  advance(to: Date) {
    if (etDate(to) !== etDate(this.now)) { for (const o of this.flat()) if (o.tif === "day") this.end(o, "expired"); this.lastEquity = this.equity(); }
    this.now = to;
    this.match();
  }
  async quote(s: string) { const p = this.px(s); return { ask: p, last: p }; }
  async priceAt(s: string, at: Date): Promise<number | null> { return this.px(s, at); }
  /** Every stock moves 2% a day, so the stop is 3%: the same as the fixed one. */
  range = 2;
  async dailyBars() { return Array.from({ length: 19 }, (_, i) => ({ date: `2026-11-${String(i + 10)}`, high: 50 + this.range / 4, low: 50 - this.range / 4, close: 50 })); }
  async dailyStats() { return { last: 50, avgDollarVolume: 1e9 }; }
  async asset(symbol: string) { return { symbol, name: `${symbol} Inc`, exchange: "NASDAQ", tradable: true, class: "us_equity" }; }
}
