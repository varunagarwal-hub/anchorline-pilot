import { beforeAll, expect, it, vi } from "vitest";
import { resetEnv } from "../lib/env";
import { checkSender } from "../lib/inbox-logic";
import { isOwnAddress, parseRaw } from "../lib/jobs/inbox";
const D = "pg27.mesaschool.co", SQUAD = `squad_1@${D}`, ME = `pilot.owner@${D}`, MATE = `classmate@${D}`;
const HOP = "Received: by 2002:a98:a315:0:b0:281:2e0d:f02f with SMTP id h21csp5113604eid;\r\n Tue, 15 Dec 2026 03:43:24 -0800 (PST)";
// The shape Gmail really puts on mail between two accounts on this domain (seen 15 Dec 2026).
const stamp = (a: string, dkim = "pass", spf = "pass", dmarc = "pass") => `Authentication-Results: mx.google.com; dkim=${dkim} header.i=@${D}\r\n header.s=google; arc=pass (i=1); spf=${spf} (google.com:\r\n domain of ${a} designates 209.85.220.41 as\r\n permitted sender) smtp.mailfrom=${a}; dmarc=${dmarc}\r\n (p=NONE sp=NONE dis=NONE) header.from=${D}`;
const check = async (from: string, headers: string[], allowed = [SQUAD]) => {
  const m = await parseRaw(Buffer.from([...headers, `From: ${from}`, `To: pilot.owner+anchorline@${D}`, "Subject: Status", "Message-ID: <a@b>", "", "What do you hold right now?"].join("\r\n")));
  return checkSender(m.from, m.authHeaders, allowed);
};
beforeAll(() => { vi.stubEnv("GMAIL_USER", ME); vi.stubEnv("AUTHORIZED_SENDERS", SQUAD); resetEnv(); });

it("accepts internal squad_1 mail with Gmail's stamp", async () => {
  expect(await check(SQUAD, [HOP, stamp(SQUAD)])).toMatchObject({ ok: true, reason: "verified by Gmail's stamp" });
});
it("refuses squad_1 with no stamp, even when every hop is inside Google", async () => {
  expect(await check(SQUAD, [HOP])).toMatchObject({ ok: false, reason: "no Gmail stamp" });
});
it("refuses any fail or softfail, even next to a pass", async () => {
  for (const h of [stamp(SQUAD, "fail", "fail", "fail"), stamp(SQUAD, "pass", "fail"), stamp(SQUAD, "pass", "softfail"), stamp(SQUAD, "pass", "pass", "fail")]) expect(await check(SQUAD, [HOP, h])).toMatchObject({ ok: false, reason: "Gmail's check shows a fail or softfail" });
});
it("refuses a stamp from another server", async () => {
  expect((await check(SQUAD, [HOP, stamp(SQUAD).replace("mx.google.com", "mail.evil.example")])).ok).toBe(false);
});
it("refuses the pilot owner's own self-send", async () => {
  expect(isOwnAddress(ME)).toBe(true);
  expect((await check(ME, [])).ok).toBe(false);
  expect((await check(ME, [], [SQUAD, ME])).ok).toBe(false);
});
it("refuses an unauthorised classmate, stamp or not", async () => {
  for (const h of [[HOP], [HOP, stamp(MATE)]]) expect(await check(MATE, h)).toMatchObject({ ok: false, reason: "sender is not authorised" });
});
