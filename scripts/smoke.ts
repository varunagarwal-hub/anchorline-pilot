/** Calls the health check and every job once, waits for each, and prints what it did. Usage: npm run smoke -- --url https://... */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
const i = process.argv.indexOf("--url"), base = ((i > 0 ? process.argv[i + 1] : undefined) || process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const get = async (p: string, auth = true) => { const t = Date.now(), r = await fetch(base + p, { headers: auth ? { authorization: `Bearer ${process.env.CRON_SECRET}` } : {}, signal: AbortSignal.timeout(290_000) }); return { status: r.status, ms: Date.now() - t, body: await r.text() }; };
let failed = 0;
const line = (ok: boolean, name: string, r: { status: number; ms: number; body: string }) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name.padEnd(22)} ${r.status} ${String(r.ms).padStart(6)} ms  ${r.body.slice(0, 260)}`); };
console.log("Target:", base);
let r = await get("/api/health", false); line(r.status === 200, "health", r);
r = await get("/api/jobs/manage", false); line(r.status === 401, "no key is refused", r);
for (const j of ["ingest", "classify", "decide", "manage", "snapshot", "learn", "inbox", "report"]) { try { r = await get(`/api/jobs/${j}`); line(r.status === 200, j, r); } catch (e) { line(false, j, { status: 0, ms: 0, body: String(e) }); } }
for (const p of ["/", "/karthik", "/karthik/trades", "/karthik/news", "/karthik/rules", "/karthik/costs", "/karthik/evals", "/karthik/system", "/family/iyer", "/owner"]) { r = await get(p, false); line(r.status === 200, p, { ...r, body: "" }); }
console.log(failed ? `\n${failed} failed` : "\nAll good");
process.exitCode = failed ? 1 : 0;
export {};
