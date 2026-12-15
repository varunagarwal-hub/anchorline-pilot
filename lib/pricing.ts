/**
 * NOTIONAL paid-tier prices, USD per 1M tokens. We run on free tiers, so the actual bill is $0.
 * These are editable ASSUMPTIONS, not quotes: check them against the providers' price pages.
 */
export const PRICES: Record<"gemini" | "groq", { input: number; output: number }> = {
  gemini: { input: 0.5, output: 3 },
  groq: { input: 0.59, output: 0.79 },
};
export const costUsd = (p: "gemini" | "groq", i: number, o: number) => (i * PRICES[p].input + o * PRICES[p].output) / 1e6;
