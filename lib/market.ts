import { broker, type Clock } from "./broker";
import { env } from "./env";
import { getState, setState } from "./state";
import { etDate, findDay, type TradingDay } from "./time";
export type Market = { now: Date; clock: Clock; cal: TradingDay[]; today: TradingDay | undefined };
/** Hours always come from the broker. The calendar is cached for the day; the clock never is. */
export async function market(): Promise<Market> {
  const clock = await broker().clock(), now = new Date(clock.timestamp), day = etDate(now);
  let c = await getState<{ day: string; cal: TradingDay[] }>("calendar");
  if (c?.day !== day) {
    const end = new Date(Math.max(+now, +new Date(env().PILOT_END_DATE)) + 21 * 864e5);
    c = { day, cal: await broker().calendar(env().PILOT_START_DATE, etDate(end)) };
    await setState("calendar", c);
  }
  await setState("market_clock", clock);
  return { now, clock, cal: c.cal, today: findDay(c.cal, day) };
}
