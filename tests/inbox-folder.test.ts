import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { resetEnv } from "../lib/env";
import { isOwnAddress, isPilotMail, readFolder, type Incoming, type MailClient } from "../lib/jobs/inbox";
const PILOT = "jo+pilot@school.test";
beforeAll(() => { vi.stubEnv("PILOT_EMAIL", PILOT); resetEnv(); });
afterAll(() => { vi.unstubAllEnvs(); resetEnv(); });

it("accepts only the plus address, in To or Delivered-To", () => {
  for (const h of [`To: ${PILOT}\r\n`, `To: "Pilot" <JO+Pilot@school.test>\r\n`, `Delivered-To: ${PILOT}\r\nTo: list@x.test\r\n`, `To: a@x.test,\r\n <${PILOT}>\r\n`]) expect(isPilotMail(h, PILOT), h).toBe(true);
  for (const h of ["", "To: jo@school.test\r\n", "To: jo+other@school.test\r\n", `Cc: ${PILOT}\r\nTo: jo@school.test\r\n`, `Subject: To: ${PILOT}\r\nTo: jo@school.test\r\n`]) expect(isPilotMail(h, PILOT), h).toBe(false);
  expect(isPilotMail(`To: ${PILOT}`, undefined)).toBe(false);
  expect(isPilotMail("To: jo@school.test", "jo@school.test")).toBe(false); // a plain address would match everything
});
function fake(mail: Record<string, string>) {
  const log: string[] = [];
  const c = {
    getMailboxLock: async (p: string) => { log.push(`open ${p}`); return { path: p, release() {} }; },
    search: async () => Object.keys(mail).map(Number),
    fetchOne: async (u: string, q: { headers?: string[]; source?: boolean }) => { log.push(`${q.source ? "body" : "headers"} ${u}`); return q.source ? { source: Buffer.from(mail[u]) } : { headers: Buffer.from(mail[u].split("\r\n\r\n")[0].split("\r\n").filter((l) => /^(to|delivered-to):/i.test(l)).join("\r\n")) }; },
    messageFlagsAdd: async (u: string) => { log.push(`seen ${u}`); return true; },
  };
  return { c: c as unknown as MailClient, log };
}
it("opens only the label, and never opens or marks other mail", async () => {
  const { c, log } = fake({ 1: "From: friend@x.test\r\nTo: jo@school.test\r\nSubject: private\r\n\r\nsecret", 2: `From: boss@x.test\r\nTo: ${PILOT}\r\nSubject: rule\r\n\r\nmax 5%` });
  const got: Incoming[] = [];
  const r = await readFolder(c, async (m) => { got.push(m); return "applied"; });
  expect(log).toEqual(["open anchorline", "headers 1", "headers 2", "body 2", "seen 2"]);
  expect(got.map((m) => [m.subject, m.to])).toEqual([["rule", PILOT]]);
  expect(r).toMatchObject({ processed: 1, skipped: 1 });
});
it("fails instead of falling back to INBOX when the label is missing", async () => {
  const open = vi.fn().mockRejectedValue(new Error("no such folder"));
  await expect(readFolder({ getMailboxLock: open } as unknown as MailClient)).rejects.toThrow("no such folder");
  expect(open.mock.calls).toEqual([["anchorline"]]);
});
it("ignores its own login address unless that address is authorised, and always ignores the plus address", () => {
  vi.stubEnv("GMAIL_USER", "jo@school.test");
  for (const [allowed, own] of [["boss@x.test", true], ["boss@x.test,jo@school.test", false]] as const) {
    vi.stubEnv("AUTHORIZED_SENDERS", allowed); resetEnv();
    expect(isOwnAddress("jo@school.test")).toBe(own);
    expect(isOwnAddress(PILOT)).toBe(true);
  }
});
