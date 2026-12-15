import { broker, type Clock } from "./broker";
import { getState, setState } from "./state";
import { runWindow, type Window } from "./window";
import { etDate, findDay, type TradingDay } from "./time";
export type Market = { now: Date; clock: Clock; cal: TradingDay[]; today: TradingDay | undefined; win: Window };
/** Hours always come from the broker. The calendar is cached for the day; the clock never is. */
export async function market(): Promise<Market> {
  const clock = await broker().clock(), now = new Date(clock.timestamp), day = etDate(now), win = await runWindow(), from = win.start, to = win.runEnd;
  let c = await getState<{ day: string; from?: string; to?: string; cal: TradingDay[] }>("calendar");
  if (c?.day !== day || c.from !== from || c.to !== to) {
    const end = new Date(Math.max(+now, +new Date(to)) + 21 * 864e5);
    c = { day, from, to, cal: await broker().calendar(from, etDate(end)) };
    await setState("calendar", c);
  }
  await setState("market_clock", clock);
  return { now, clock, cal: c.cal, today: findDay(c.cal, day), win };
}
