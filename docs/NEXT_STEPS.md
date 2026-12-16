# Setup notes

These are the original setup steps, kept for reference. The setup was finished and the pilot went live on 15 December 2026.

Put each value in `.env.local` next to its name. Never paste keys into chat.

## Before 8 PM IST today (nothing trades without these)

| Name in `.env.local` | Where to get it |
|---|---|
| `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` | Alpaca, with the **Paper** account selected. The key ID starts with `PK`. Use a paper account that still holds exactly $100,000 |
| `GEMINI_API_KEY` | Google AI Studio: a free key. The model is already set |
| `GROQ_API_KEY` | Groq console: a free key. The model is already set to `openai/gpt-oss-120b`, because Groq now keeps its Llama models for enterprise customers |
| `CRONJOB_API_KEY` | cron-job.org, Settings, API. Or add the entries in `scripts/cron-jobs.md` by hand |

## For email and the 7:30 PM report

| Name | Where to get it |
|---|---|
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | The Gmail login and an App Password. The pilot opens only the label `anchorline`, which a Gmail filter fills with mail for the plus address in `PILOT_EMAIL`. `SEC_USER_AGENT` switches on the SEC filings source |

## Optional

`LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` (traces). `FINNHUB_API_KEY` and `FRED_API_KEY` are not used yet.

## Then, in this order

1. `node scripts/push-env.mjs`, then `vercel deploy --prod`
2. `npx tsx scripts/alpaca-setup.ts --prod`: must print "no borrowing, no shorting"
3. `npm run smoke`: must print "All good"
4. `npm run eval:http -- --save --prod`: the first test of the real models
5. `npx tsx scripts/cron-setup.ts`: starts the schedule

## Not proven until the keys are in

Real orders at Alpaca, the real models, reading and sending Gmail, and SEC filings. The backtest script is not written: the brief puts it after the first three phases are live.
