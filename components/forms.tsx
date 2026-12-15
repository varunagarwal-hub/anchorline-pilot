"use client";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useActionState } from "react";
import { gradeTrade, toggleKill, type Out } from "@/app/karthik/actions";
const empty: Out = { message: "" };
export function KillForm({ on, k }: { on: boolean; k: string }) { const [s, a, p] = useActionState(toggleKill, empty); return <form action={a} className="mt-4"><input type="hidden" name="key" value={k} /><button disabled={p} name="on" value={on ? "0" : "1"} className="btn">{on ? "Turn kill switch off" : "Turn kill switch on"}</button><p role="status" className="mt-2 text-sm">{s.message}</p></form>; }
export function GradeForm({ id }: { id: string }) { const [s, a, p] = useActionState(gradeTrade, empty); return <form action={a} className="mt-3 flex flex-wrap items-center gap-2"><input type="hidden" name="id" value={id} /><input name="key" type="password" required autoComplete="off" aria-label="Operator key" placeholder="Operator key" className="field w-36" /><button disabled={p} name="agrees" value="1" className="btn"><ThumbsUp aria-hidden className="size-4" />Agree</button><button disabled={p} name="agrees" value="0" className="btn"><ThumbsDown aria-hidden className="size-4" />Disagree</button><span role="status" className="text-sm">{s.message}</span></form>; }
