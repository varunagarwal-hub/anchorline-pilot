/** Fills the DEV database with made-up data from the simulator, so the dashboard can be looked at. `--clear` empties it again. */
import { PROD } from "./_env";
import { neon } from "@neondatabase/serverless";
import { getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { db, setDb, jobRuns, equitySnapshots, trades, signals } from "../lib/db";
import * as schema from "../lib/db/schema";
import { resetEnv } from "../lib/env";
import { seed } from "../lib/seed";
import { providers } from "../lib/llm";
import { handleEmail } from "../lib/jobs/inbox";
import { report } from "../lib/jobs/report";
import { learn, snapshot } from "../lib/jobs/trade";
import { JOBS } from "../lib/jobs/runner";
import { addSignal, fiveDays } from "../evals/suite-e";
import { outbox } from "../evals/sim";
import { etToUtc } from "../lib/time";
import cases from "../evals/email_cases.json";
if (PROD) throw new Error("Preview data is never written to production");
const tables = (Object.values(schema) as unknown[]).filter((t): t is PgTable => is(t, PgTable));
const real = neon(process.env.DATABASE_URL_DEV!);
const wipe = () => real.query(`truncate ${tables.map((t) => `"${getTableName(t)}"`).join(",")} restart identity`);
if (process.argv.includes("--clear")) { await wipe(); await seed(); console.log("dev database reset"); process.exit(0); }

const until = etToUtc("2026-12-16", "12:05");
const log = await fiveDays(until);
console.log("simulated", log.opened, "opened", log.completed, "closed", JSON.stringify(log.violations));
await learn(); await snapshot();
process.env.GEMINI_API_KEY = process.env.GEMINI_MODEL = process.env.GROQ_API_KEY = process.env.GROQ_MODEL = "preview"; resetEnv();
let answer: unknown;
providers.gemini = providers.groq = async () => ({ text: JSON.stringify(answer), inputTokens: 900, outputTokens: 120 });
for (const c of (cases as any[]).filter((x) => ["C01", "C02", "C03", "C09", "C12"].includes(x.id))) {
  answer = c.model;
  console.log(c.id, c.input, "=>", await handleEmail({ messageId: `<${c.id}@preview>`, from: c.from.match(/<([^>]+)>/)?.[1] ?? c.from, to: "pilot@example.com", subject: c.subject, date: until, text: c.body, authHeaders: [c.authHeader], references: [], automatic: false }, until));
}
answer = { summary: "A quiet session so far.", paragraphs: [] };
console.log("report", JSON.stringify(await report()));
await addSignal("SZ", until, { direction: "bearish", decision: "rejected", rejectReason: "Bearish: we never short (used only to exit a holding)", score: null });
await addSignal("SY", until, { decision: "rejected", score: 0.31, rejectReason: "Score 0.31 is below the bar of 0.45" });
for (const t of (await db().select().from(trades)).filter((x) => x.status === "closed").slice(0, 8)) await db().update(trades).set({ judgeVerdict: { pass: true, specific_event: true, quote_supports_direction: true, reason_matches_event: true, reasoning: "PREVIEW DATA. The quote names an earnings beat.", model: "preview", judgedAt: until.toISOString() } }).where(sql`id = ${t.id}`);
for (const job of JOBS) await db().insert(jobRuns).values({ job, status: "ok", startedAt: new Date(), finishedAt: new Date(), stats: { preview: true } });
console.log("snapshots", (await db().select().from(equitySnapshots)).length, "signals", (await db().select().from(signals)).length);
const data = new Map<PgTable, Record<string, unknown>[]>();
for (const t of tables) data.set(t, await db().select().from(t as any));
setDb(undefined); await wipe();
for (const [t, rows] of data) {
  for (let i = 0; i < rows.length; i += 100) await db().insert(t as any).values(rows.slice(i, i + 100));
  if ("id" in getTableColumns(t) && (getTableColumns(t) as any).id.columnType.startsWith("PgBigSerial") && rows.length) await real.query(`select setval(pg_get_serial_sequence('${getTableName(t)}','id'), (select max(id) from "${getTableName(t)}"))`);
}
console.log("copied", [...data].map(([t, r]) => `${getTableName(t)} ${r.length}`).join(", "));
console.log("\n--- last email ---\n" + outbox.at(-1)?.subject + "\n" + outbox.at(-1)?.text);
process.exit(0);
