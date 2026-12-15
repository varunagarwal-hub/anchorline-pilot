/** Boot check: invalid env throws; missing keys are shouted in the log and shown on /api/health. */
export async function register() {
  const { env, missingEnv } = await import("./lib/env");
  env();
  const m = missingEnv();
  if (m.length) console.error(`[BOOT] MISSING ENVIRONMENT VARIABLES: ${m.join(", ")}. Jobs that need them will refuse to run.`);
}
