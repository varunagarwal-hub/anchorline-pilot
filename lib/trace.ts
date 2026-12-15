import { Langfuse } from "langfuse";
import { env } from "./env";
let client: Langfuse | null | undefined;
export function langfuse(): Langfuse | null {
  if (client !== undefined) return client;
  const e = env();
  client = e.LANGFUSE_PUBLIC_KEY && e.LANGFUSE_SECRET_KEY ? new Langfuse({ publicKey: e.LANGFUSE_PUBLIC_KEY, secretKey: e.LANGFUSE_SECRET_KEY, baseUrl: e.LANGFUSE_HOST }) : null;
  return client;
}
/** Tracing must never break or delay trading. */
export async function flushTraces() { try { await Promise.race([langfuse()?.flushAsync(), new Promise((r) => setTimeout(r, 3000))]); } catch { /* ignored on purpose */ } }
