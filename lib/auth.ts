import { timingSafeEqual } from "node:crypto";
import { env } from "./env";
export function keyOk(given: string | null | undefined) {
  const want = env().CRON_SECRET;
  if (!want || want.length < 16 || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const authorised = (req: Request) => keyOk(req.headers.get("authorization")?.replace(/^Bearer /, ""));
