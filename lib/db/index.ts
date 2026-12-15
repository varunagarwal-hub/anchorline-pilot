import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "./schema";
import { env, requireEnv } from "../env";

export type DB = PgDatabase<any, typeof schema>;
let instance: DB | undefined;
/** Tests swap in an in-process Postgres (PGlite). */
export const setDb = (d: DB | undefined) => { instance = d; };
export function db(): DB {
  if (!instance) { requireEnv("db"); instance = drizzle(neon(env().DATABASE_URL!), { schema }) as unknown as DB; }
  return instance;
}
export * from "./schema";
