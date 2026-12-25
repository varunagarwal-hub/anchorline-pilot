import { z } from "zod";

const opt = z.string().trim().optional().transform((v) => v || undefined);
const PAPER = "https://paper-api.alpaca.markets";

const schema = z.object({
  DATABASE_URL: opt,
  // Hard invariant: only the paper host is ever accepted.
  ALPACA_BASE_URL: z.string().trim().default(PAPER).transform((v) => (v || PAPER).replace(/\/(v2\/?)?$/, "")).pipe(z.literal(PAPER)),
  ALPACA_KEY_ID: opt.refine((v) => !v || v.startsWith("PK"), "must be a PAPER key (starts with PK)"),
  ALPACA_SECRET_KEY: opt,
  GEMINI_API_KEY: opt, GEMINI_MODEL: opt, GROQ_API_KEY: opt, GROQ_MODEL: opt,
  // Karthik's emails can use a stronger Gemini model than the news does. Blank means the same one.
  GEMINI_EMAIL_MODEL: opt,
  // The login is a personal mailbox. PILOT_EMAIL is its plus address: the only address the pilot reads for, sends from or shows.
  PILOT_EMAIL: opt.transform((v) => v?.toLowerCase()).refine((v) => !v || /^[^\s@+]+\+[^\s@+]+@[^\s@]+$/.test(v), "must be a plus address such as name+pilot@example.com"),
  GMAIL_USER: opt, GMAIL_APP_PASSWORD: opt.transform((v) => v?.replace(/\s/g, "")),
  REPORT_TO: z.string().default("squad_1@pg27.mesaschool.co"),
  AUTHORIZED_SENDERS: z.string().default("squad_1@pg27.mesaschool.co").transform((s) => s.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)),
  CRON_SECRET: opt,
  LANGFUSE_PUBLIC_KEY: opt, LANGFUSE_SECRET_KEY: opt, LANGFUSE_HOST: z.string().default("https://cloud.langfuse.com"),
  SEC_USER_AGENT: opt,
  PILOT_START_DATE: z.iso.date().default("2026-12-14"),
  PILOT_END_DATE: z.iso.date().default("2026-12-18"),
  // The graded window ends on PILOT_END_DATE. The pilot keeps running until this date so it can still be reviewed.
  RUN_END_DATE: z.iso.date().default("2027-01-08"),
  // System alerts go to whoever runs the pilot, never to the investment head.
  ALERT_TO: opt,
  APP_BASE_URL: opt.transform((v) => v?.replace(/\/$/, "")),
  DAILY_LLM_BUDGET_USD: z.coerce.number().positive().default(2),
  TRADING_ENABLED: z.string().default("true").transform((v) => v.trim().toLowerCase() === "true"),
  CLASSIFY_BATCH: z.coerce.number().int().min(1).max(20).default(8),
});
export type Env = z.infer<typeof schema>;

let cached: Env | undefined;
export function env(): Env {
  if (cached) return cached;
  const r = schema.safeParse(process.env);
  if (!r.success) throw new Error("INVALID ENVIRONMENT: " + r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  // `next dev` always talks to the dev branch. Only a production build reads the live database.
  if (process.env.NODE_ENV === "development") r.data.DATABASE_URL = process.env.DATABASE_URL_DEV || undefined;
  return (cached = r.data);
}
export const resetEnv = () => { cached = undefined; };

const GROUPS = {
  db: ["DATABASE_URL"],
  cron: ["CRON_SECRET"],
  alpaca: ["ALPACA_KEY_ID", "ALPACA_SECRET_KEY"],
  gemini: ["GEMINI_API_KEY", "GEMINI_MODEL"],
  groq: ["GROQ_API_KEY", "GROQ_MODEL"],
  gmail: ["PILOT_EMAIL", "GMAIL_USER", "GMAIL_APP_PASSWORD"],
} as const;
export type EnvGroup = keyof typeof GROUPS;
export const missingEnv = (...groups: EnvGroup[]) =>
  (groups.length ? groups : (Object.keys(GROUPS) as EnvGroup[])).flatMap((g) => GROUPS[g].filter((k) => !env()[k]));
export function requireEnv(...groups: EnvGroup[]) {
  const m = missingEnv(...groups);
  if (m.length) throw new Error(`MISSING ENVIRONMENT: ${m.join(", ")}`);
}
export const secUserAgent = () => {
  const e = env();
  return e.SEC_USER_AGENT || (e.PILOT_EMAIL ? `Anchorline Pilot ${e.PILOT_EMAIL}` : undefined);
};
/** Without ALERT_TO, alerts go to the mailbox behind the plus address. */
export const alertTo = () => env().ALERT_TO || env().PILOT_EMAIL?.replace(/\+[^@]*/, "") || env().GMAIL_USER || "";
export const appUrl = () => env().APP_BASE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
