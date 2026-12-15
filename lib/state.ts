import { eq } from "drizzle-orm";
import { db, systemState } from "./db";
import { env } from "./env";
export async function getState<T>(key: string): Promise<T | undefined> { return (await db().select().from(systemState).where(eq(systemState.key, key)))[0]?.value as T | undefined; }
export async function setState(key: string, value: unknown) {
  await db().insert(systemState).values({ key, value, updatedAt: new Date() }).onConflictDoUpdate({ target: systemState.key, set: { value, updatedAt: new Date() } });
}
export type KillSwitch = { on: boolean; reason: string; at: string };
export async function killSwitch(): Promise<KillSwitch> {
  if (!env().TRADING_ENABLED) return { on: true, reason: "TRADING_ENABLED is false in the environment", at: "" };
  return (await getState<KillSwitch>("kill_switch")) ?? { on: false, reason: "", at: "" };
}
export const setKillSwitch = (on: boolean, reason: string) => setState("kill_switch", { on, reason, at: new Date().toISOString() } satisfies KillSwitch);
