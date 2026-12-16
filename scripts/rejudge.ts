/** Asks the judge again about trades judged by an older version of its questions. It writes an opinion only: no order, stop, target or planned sale is changed. Safe to run again. */
import "./_env";
const { judgeTrade, toJudge } = await import("../lib/jobs/trade"), { sql } = await import("drizzle-orm"), { trades } = await import("../lib/db");
const todo = await toJudge(sql`${trades.judgeVerdict} is null or not (${trades.judgeVerdict} ? 'event_type_correct')`, 50);
console.log(`${todo.length} trades to judge`);
for (const x of todo) {
  try { const v = await judgeTrade(x), m = (b?: boolean) => (b ? "yes" : "NO"); console.log(`${x.t.symbol.padEnd(5)} ${x.t.eventType.padEnd(20)} ${v.pass ? "PASS" : "FAIL"}  event ${m(v.specific_event)} | quote ${m(v.quote_supports_direction)} | reason ${m(v.reason_matches_event)} | type ${m(v.event_type_correct)}  ${v.reasoning}`); }
  catch (e) { console.log(`${x.t.symbol}: ${e instanceof Error ? e.message : e}`); }
  await new Promise((r) => setTimeout(r, 2500));
}
process.exit(0);
