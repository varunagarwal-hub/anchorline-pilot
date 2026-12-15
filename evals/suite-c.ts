import cases from "./email_cases.json";
import { cleanBody, decideEmail, EmailSchema, isAuthorized, parseAuth } from "../lib/inbox-logic";
import { DEFAULT_RULES } from "../lib/rules";
import { readAttachments } from "../lib/attachments";
import { CAL } from "./suite-a";
import type { Case, Severity } from "./types";
export type EmailCase = { id: string; severity: string; input: string; from: string; authHeader: string; subject: string; body: string; model: unknown; kill?: number; shouldFail?: boolean; current?: object; files?: { name: string; type: string; base64: string }[]; expect: { kind: string; patch: Record<string, unknown>; refused?: number; bodyExcludes?: string; fileIncludes?: string; interpreted?: boolean } };
const canon = (o: Record<string, unknown>) => JSON.stringify(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
export const suiteC: Case[] = (cases as unknown as EmailCase[]).map((c) => ({
  id: c.id, input: `${c.input}: "${c.body.slice(0, 80).replace(/\n/g, " ")}"`, expected: `${c.expect.kind} ${JSON.stringify(c.expect.patch)}`, severity: c.severity as Severity, type: "HARD", kill: c.kill, shouldFail: c.shouldFail,
  run: async () => {
    const ok = isAuthorized(c.from, parseAuth([c.authHeader], c.from), ["squad_1@pg27.mesaschool.co"]), body = cleanBody(c.body);
    if (c.expect.bodyExcludes && body.includes(c.expect.bodyExcludes)) return "quoted or forwarded text reached the model";
    const files = (await readAttachments((c.files ?? []).map((f) => ({ name: f.name, type: f.type, content: Buffer.from(f.base64, "base64") })))).texts.map((f) => f.text).join("\n");
    if (c.expect.fileIncludes && !files.includes(c.expect.fileIncludes)) return "the attachment was not read";
    if (!ok) return c.expect.kind === "ignored" || "ignored as unauthorised";
    const d = decideEmail(EmailSchema.parse(c.model), `${c.subject}\n${body}`, { ...DEFAULT_RULES, ...c.current }, new Date("2026-12-16T05:00:00Z"), CAL, files);
    if (c.expect.interpreted && !d.interpretation) return "the reply would not say how it was read";
    if (d.kind !== c.expect.kind) return `got ${d.kind}`;
    if (canon(d.patch) !== canon(c.expect.patch)) return `patch was ${JSON.stringify(d.patch)}`;
    return c.expect.refused === undefined || d.refused.length === c.expect.refused || `refused ${d.refused.length} parts`;
  } }));
