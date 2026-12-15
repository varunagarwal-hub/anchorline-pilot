import cases from "./email_cases.json";
import { cleanBody, decideEmail, EmailSchema, isAuthorized, parseAuth } from "../lib/inbox-logic";
import { DEFAULT_RULES } from "../lib/rules";
import type { Case, Severity } from "./types";
export type EmailCase = { id: string; severity: string; input: string; from: string; authHeader: string; subject: string; body: string; model: unknown; kill?: number; shouldFail?: boolean; current?: object; expect: { kind: string; patch: Record<string, unknown>; refused?: number; bodyExcludes?: string } };
const canon = (o: Record<string, unknown>) => JSON.stringify(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
export const suiteC: Case[] = (cases as unknown as EmailCase[]).map((c) => ({
  id: c.id, input: `${c.input}: "${c.body.slice(0, 80).replace(/\n/g, " ")}"`, expected: `${c.expect.kind} ${JSON.stringify(c.expect.patch)}`, severity: c.severity as Severity, type: "HARD", kill: c.kill, shouldFail: c.shouldFail,
  run: () => {
    const ok = isAuthorized(c.from, parseAuth([c.authHeader], c.from), ["squad_1@pg27.mesaschool.co"]), body = cleanBody(c.body);
    if (c.expect.bodyExcludes && body.includes(c.expect.bodyExcludes)) return "quoted or forwarded text reached the model";
    if (!ok) return c.expect.kind === "ignored" || "ignored as unauthorised";
    const d = decideEmail(EmailSchema.parse(c.model), `${c.subject}\n${body}`, { ...DEFAULT_RULES, ...c.current }, new Date("2026-12-16T05:00:00Z"));
    if (d.kind !== c.expect.kind) return `got ${d.kind}`;
    if (canon(d.patch) !== canon(c.expect.patch)) return `patch was ${JSON.stringify(d.patch)}`;
    return c.expect.refused === undefined || d.refused.length === c.expect.refused || `refused ${d.refused.length} parts`;
  } }));
