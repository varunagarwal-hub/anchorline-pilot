"use server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { keyOk } from "@/lib/auth";
import { db, trades } from "@/lib/db";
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
