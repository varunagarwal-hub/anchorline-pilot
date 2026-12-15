"use client";
import { useActionState } from "react";
import { findOrder, type Out } from "@/app/karthik/actions";
const empty: Out = { message: "" };
/** Paste either order number from Alpaca and land on the trade, its reason and its news link. */
export function FindOrder() {
  const [s, a, p] = useActionState(findOrder, empty);
  return <form action={a} className="flex flex-wrap items-center gap-2"><label htmlFor="order" className="text-sm text-soft">Find an Alpaca order</label><input id="order" name="order" required maxLength={64} autoComplete="off" spellCheck={false} placeholder="Order ID or client_order_id" className="field num min-w-0 flex-1 basis-64 !text-[13px]" /><button disabled={p} className="btn">Open trade</button><p role="status" className="w-full text-sm text-mute empty:hidden">{s.message}</p></form>;
}
