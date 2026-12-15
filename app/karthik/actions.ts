"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq, or } from "drizzle-orm";
import { keyOk } from "@/lib/auth";
import { db, orders, trades } from "@/lib/db";
import { setKillSwitch } from "@/lib/state";
export type Out = { message: string };
export async function toggleKill(_: Out, f: FormData): Promise<Out> {
  if (!keyOk(String(f.get("key") ?? ""))) return { message: "That key is not correct. Nothing changed." };
  const on = f.get("on") === "1";
  await setKillSwitch(on, on ? "Turned on from the dashboard" : "");
  revalidatePath("/", "layout");
  return { message: on ? "Kill switch is ON. No new buying; selling continues." : "Kill switch is off." };
}
export async function gradeTrade(_: Out, f: FormData): Promise<Out> {
  if (!keyOk(String(f.get("key") ?? ""))) return { message: "That key is not correct. Nothing changed." };
  const id = String(f.get("id")), agrees = f.get("agrees") === "1";
  if (!/^[0-9a-f-]{36}$/.test(id)) return { message: "Unknown trade." };
  await db().update(trades).set({ humanAgrees: agrees }).where(eq(trades.id, id));
  revalidatePath("/karthik", "layout");
  return { message: agrees ? "Recorded: you agree with the judge." : "Recorded: you disagree with the judge." };
}
/** Public and read-only: the same order numbers are already shown on each trade page. */
export async function findOrder(_: Out, f: FormData): Promise<Out> {
  const q = String(f.get("order") ?? "").trim();
  if (!/^[\w.-]{6,64}$/.test(q)) return { message: "That does not look like an order number." };
  const [o] = await db().select({ t: orders.tradeId }).from(orders).where(or(eq(orders.id, q.toLowerCase()), eq(orders.clientOrderId, q), eq(orders.clientOrderId, q.toUpperCase()))).limit(1);
  if (!o?.t) return { message: "No trade here has that order number. Very new orders appear within 5 minutes." };
  redirect(`/karthik/trades/${o.t}`);
}
