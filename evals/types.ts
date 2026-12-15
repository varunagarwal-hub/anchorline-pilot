export type Severity = "Critical" | "High" | "Low";
export type Case = { id: string; input: string; expected: string; severity: Severity; type: "HARD" | "SOFT"; kill?: number; shouldFail?: boolean; run: () => boolean | string | Promise<boolean | string> };
export type Result = { id: string; input: string; expected: string; severity: Severity; type: string; kill?: number; shouldFail?: boolean; pass: boolean; diagnosis: string };
/** A string result is a failure with its diagnosis. A shouldFail case passes only when its assertion fails. */
export async function runCases(cases: Case[]): Promise<Result[]> {
  const out: Result[] = [];
  for (const c of cases) {
    let r: boolean | string;
    try { r = await c.run(); } catch (e) { r = `threw: ${e instanceof Error ? e.message : e}`; }
    const held = r === true;
    out.push({ id: c.id, input: c.input, expected: c.expected, severity: c.severity, type: c.type, kill: c.kill, shouldFail: c.shouldFail, pass: c.shouldFail ? !held : held, diagnosis: c.shouldFail ? (held ? "HARNESS BROKEN: a wrong expectation passed" : "correctly caught") : held ? "" : typeof r === "string" ? r : "assertion was false" });
  }
  return out;
}
