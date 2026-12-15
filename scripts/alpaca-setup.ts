/** Locks the PAPER account down at the broker: no borrowing, no shorting. Reads it back and prints it. Add --prod so the live dashboard records it. */
import "./_env";
import { alpaca, alpacaFetch } from "../lib/broker";
import { env } from "../lib/env";
import { setState } from "../lib/state";
const url = `${env().ALPACA_BASE_URL}/v2/account/configurations`;
await alpacaFetch(url, { method: "PATCH", body: JSON.stringify({ max_margin_multiplier: "1", no_shorting: true, trade_confirm_email: "none" }) });
const c = await alpacaFetch<Record<string, unknown>>(url), a = await alpaca.account();
console.log("Host:", env().ALPACA_BASE_URL, "\nConfiguration:", c, "\nAccount:", a);
const ok = String(c.max_margin_multiplier) === "1" && c.no_shorting === true;
await setState("alpaca_config", { ok, max_margin_multiplier: c.max_margin_multiplier, no_shorting: c.no_shorting, at: new Date().toISOString() });
if (Math.abs(a.equity - 100_000) > 1) console.log(`NOTE: equity is $${a.equity}. The pilot assumes it starts at exactly $100,000. Reset the paper account if it has been used before.`);
console.log(ok ? "OK: no borrowing, no shorting." : "PROBLEM: the settings did not stick.");
process.exit(ok ? 0 : 1);
