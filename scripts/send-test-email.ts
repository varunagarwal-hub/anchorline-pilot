/** Proves the Gmail login works by sending one message. Nothing is sent without an explicit address: npx tsx scripts/send-test-email.ts --to you@example.com */
import "./_env";
import { sendEmail } from "../lib/email";
const i = process.argv.indexOf("--to"), to = i > 0 ? process.argv[i + 1] : undefined;
if (!to?.includes("@")) throw new Error("Give the address: --to you@example.com");
const r = await sendEmail({ dedupeKey: `test:${Date.now()}`, type: "reply", to, subject: "Anchorline Pilot: test message", text: "This is a test from the Anchorline paper-trading pilot. If you can read it, sending works. No action is needed." });
console.log(r);
process.exitCode = r.status === "sent" ? 0 : 1;
