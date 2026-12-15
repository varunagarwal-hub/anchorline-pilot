import { beforeAll, expect, it, vi } from "vitest";
import { resetEnv } from "../lib/env";
import { checkSender, onlyInternalHops } from "../lib/inbox-logic";
import { isOwnAddress, parseRaw } from "../lib/jobs/inbox";
const D = "pg27.mesaschool.co", SQUAD = `squad_1@${D}`, ME = `pilot.owner@${D}`, MATE = `classmate@${D}`, ALLOWED = [SQUAD];
const HOPS = ["Received: by 2002:a05:6a10:8a4b:b0:5f1:aa11:22bb with SMTP id k11csp123456pxj;\r\n        Tue, 15 Dec 2026 02:10:00 -0800 (PST)", "Received: by mail-ej1-f41.google.com with SMTP id a640c23a62f3a-ab1234so5678.1;\r\n        Tue, 15 Dec 2026 02:09:59 -0800 (PST)"];
const OUTSIDE = "Received: from mail.evil.example (mail.evil.example. [203.0.113.9])\r\n        by mx.google.com with ESMTPS id x1si99; Tue, 15 Dec 2026 02:10:00 -0800 (PST)";
const raw = (from: string, headers: string[]) => Buffer.from([...headers, `From: ${from}`, `To: pilot.owner+anchorline@${D}`, "Subject: Status", "Message-ID: <a@b>", "", "What do you hold right now?"].join("\r\n"));
const check = async (from: string, headers: string[], allowed = ALLOWED) => { const m = await parseRaw(raw(from, headers)); return checkSender(m.from, { authHeaders: m.authHeaders, received: m.received!, otherStamps: m.otherStamps! }, allowed, ME); };
beforeAll(() => { vi.stubEnv("GMAIL_USER", ME); vi.stubEnv("AUTHORIZED_SENDERS", SQUAD); resetEnv(); });

it("accepts internal squad_1 mail with no stamp", async () => {
  expect(await check(SQUAD, HOPS)).toMatchObject({ ok: true, reason: "internal, verified by delivery path" });
});
it("refuses squad_1 forged from outside with spf=fail", async () => {
  const r = await check(SQUAD, [HOPS[0], `Authentication-Results: mx.google.com;\r\n       spf=fail (google.com: domain of ${SQUAD} does not designate 203.0.113.9 as permitted sender) smtp.mailfrom=${SQUAD}`, OUTSIDE]);
  expect(r).toMatchObject({ ok: false, reason: "Gmail's check shows a fail or softfail" });
});
it("refuses the pilot owner's own self-send", async () => {
  expect(isOwnAddress(ME)).toBe(true);
  expect((await check(ME, HOPS)).ok).toBe(false);
  // What Gmail really delivers for a self-send: no Received line at all. Refused even if the address were authorised.
  expect((await check(ME, [], [SQUAD, ME])).ok).toBe(false);
});
it("refuses an unauthorised classmate on the same domain", async () => {
  expect(await check(MATE, HOPS)).toMatchObject({ ok: false, reason: "sender is not authorised" });
});
it("refuses every way of faking an internal path", async () => {
  const bad: [string, string, string[]][] = [
    ["outside hop, no stamp", SQUAD, [...HOPS, OUTSIDE]],
    ["mail client with an outside IP", SQUAD, [HOPS[0], "Received: from [192.168.1.5] ([198.51.100.7]) by smtp.gmail.com with ESMTPSA id x1; Tue, 15 Dec 2026 02:10:00 -0800 (PST)"]],
    ["look-alike host", SQUAD, ["Received: by mail.google.com.evil.example with SMTP id x1; Tue, 15 Dec 2026 02:10:00 -0800 (PST)"]],
    ["Received-SPF present", SQUAD, [...HOPS, "Received-SPF: pass (google.com: ok) client-ip=203.0.113.9;"]],
    ["ARC result present", SQUAD, [...HOPS, "ARC-Authentication-Results: i=1; mx.google.com; spf=pass"]],
    ["stamp from another server", SQUAD, [...HOPS, `Authentication-Results: mail.evil.example; dkim=pass header.i=@${D}`]],
    ["softfail with a good DKIM", SQUAD, [`Authentication-Results: mx.google.com; dkim=pass header.i=@${D}; spf=softfail smtp.mailfrom=${SQUAD}`]],
    ["only X-Received", SQUAD, [`X-${HOPS[0]}`]],
  ];
  for (const [name, from, h] of bad) expect((await check(from, h)).ok, name).toBe(false);
  const other = "boss@other.example";
  expect((await check(other, HOPS, [other])).ok, "authorised, but not our domain").toBe(false);
  expect(onlyInternalHops([])).toBe(false);
});
it("still accepts a normal stamped message", async () => {
  expect(await check(SQUAD, [HOPS[0], `Authentication-Results: mx.google.com; dkim=pass header.i=@${D}; spf=pass smtp.mailfrom=${SQUAD}; dmarc=pass header.from=${D}`])).toMatchObject({ ok: true, reason: "verified by Gmail's stamp" });
});
