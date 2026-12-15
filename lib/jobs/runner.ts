import { Pool } from "@neondatabase/serverless";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import { db, jobRuns } from "../db";
import { env } from "../env";
import { setState } from "../state";
import { flushTraces, langfuse } from "../trace";
import { errMsg } from "../util";

export const JOBS = ["ingest", "classify", "decide", "manage", "inbox", "report", "snapshot", "learn"] as const;
export type JobName = (typeof JOBS)[number];
type Release = () => Promise<void>;

/**
 * Neon's pooled endpoint runs PgBouncer in transaction mode, where session advisory locks leak between clients.
 * A transaction-scoped lock on one dedicated connection is safe, and Postgres frees it if the function dies.
 */
let acquire = async (name: string): Promise<Release | null> => {
  const pool = new Pool({ connectionString: env().DATABASE_URL, max: 1 });
  pool.on("error", () => {});
  try {
    const c = await pool.connect();
    await c.query("BEGIN");
    const { rows } = await c.query("select pg_try_advisory_xact_lock(hashtext($1)) as ok", [`anchorline:${name}`]);
    const done = async () => { try { await c.query("COMMIT"); c.release(); } catch { /* connection already gone: lock is free */ } await pool.end().catch(() => {}); };
    if (rows[0].ok) return done;
    await done();
    return null;
  } catch (e) { await pool.end().catch(() => {}); throw e; }
};
export const setLockForTests = (f: typeof acquire) => { acquire = f; };

/** decide and manage both move money, so they share one lock and can never act on the account at the same time. */
const lockName = (j: JobName) => (j === "decide" || j === "manage" ? "orders" : j);

export async function runJob(job: JobName, fn: () => Promise<Record<string, unknown>>) {
  let release = await acquire(lockName(job));
  for (let i = 0; !release && job === "manage" && i < 5; i++) { await new Promise((r) => setTimeout(r, 4000)); release = await acquire(lockName(job)); }
  if (!release) return { job, status: "skipped" as const, stats: { reason: "already running" } };
  const [row] = await db().insert(jobRuns).values({ job, status: "running" }).returning({ id: jobRuns.id });
  const trace = langfuse()?.trace({ name: `job:${job}`, metadata: { jobRunId: row.id } });
  try {
    const stats = await fn();
    const status = stats.skipped ? "skipped" : "ok";
    await db().update(jobRuns).set({ status, stats, finishedAt: new Date() }).where(eq(jobRuns.id, row.id));
    trace?.update({ output: stats });
    return { job, status, stats } as const;
  } catch (e) {
    const error = errMsg(e);
    console.error(`[job:${job}]`, e);
    await db().update(jobRuns).set({ status: "error", error, finishedAt: new Date() }).where(eq(jobRuns.id, row.id));
    await setState("last_error", { job, error, at: new Date().toISOString() });
    trace?.update({ output: { error } });
    return { job, status: "error" as const, error };
  } finally { await release(); await flushTraces(); }
}
/** A function killed mid-run leaves "running" behind. Mark it so health checks are honest. */
export const reapStuckRuns = () => db().update(jobRuns).set({ status: "error", error: "Timed out or was killed", finishedAt: new Date() }).where(and(eq(jobRuns.status, "running"), lt(jobRuns.startedAt, new Date(Date.now() - 6 * 60e3))));
/** A run that found nothing to do (market closed) still proves the job is alive. */
export async function lastGood(job: JobName, since?: Date) {
  const rows = await db().select().from(jobRuns).where(and(eq(jobRuns.job, job), since ? gte(jobRuns.startedAt, since) : undefined)).orderBy(desc(jobRuns.startedAt)).limit(30);
  return rows.find((r) => r.status === "ok" || r.status === "skipped");
}
