# Runbook

Live app: https://anchorline-pilot-tan.vercel.app. Job health: `/karthik/system`. Machine-readable: `/api/health`.

## Stop buying now

Any one of these is enough. Selling continues in every case.

1. Open `/karthik/system?key=<CRON_SECRET>` and press **Turn kill switch on**. Immediate.
2. Karthik emails "stop buying". Within about 10 minutes.
3. Set `TRADING_ENABLED=false` in Vercel and redeploy.

The key in that link is a password. Don't share the link or open it on a shared screen.

To sell everything, Karthik emails "sell everything today". To stop the system completely, disable the entries at cron-job.org **and** the `backup-cron` workflow on GitHub. Nothing is sold automatically after that, so check open positions at Alpaca first.

## Change dates or the planned sale time

```
npx tsx scripts/set-window.ts --prod                        # show the run dates
npx tsx scripts/set-window.ts --prod --run-end 2027-01-08   # change the last day
npx tsx scripts/operator-exit.ts --prod                     # show what the 10:30 change would move
npx tsx scripts/operator-exit.ts --prod --apply             # make it, as a recorded rules version
npx tsx scripts/operator-v5.ts --prod --apply               # sector cap and stops sized to each stock (without --apply: show only)
npx tsx scripts/operator-v6.ts --prod --apply               # more, smaller positions: 14 open, 14 a day, 6% each
npx tsx scripts/fill-sectors.ts --prod                      # look up missing sectors
npx tsx scripts/rejudge.ts --prod                           # ask the judge again; opinions only
npx tsx scripts/cron-setup.ts                               # make cron-job.org match lib/schedule.ts
```

## Go back to the app from before 16 December

The older app cannot read the new rules and would stop, so the order matters. Only do this while the market is closed and before any trade has been opened by the new app.

1. `npx tsx scripts/operator-exit.ts --prod --undo`
2. `vercel rollback <previous deployment>`
3. Check `/api/health`.

After the new app has bought something, fix forward instead: the older app does not recognise the new order names.

To return to one fixed stop for every new trade without a rollback, Karthik emails "use a fixed 3% stop".

## Run a job again

Jobs are safe to repeat. A report is never sent twice for the same day.

```
curl -H "Authorization: Bearer $CRON_SECRET" https://anchorline-pilot-tan.vercel.app/api/jobs/manage
```

`npm run smoke` runs every job once and checks every page.

## Change a key

1. Create the new key at the provider.
2. Put it in `.env.local`.
3. `node scripts/push-env.mjs`, then `vercel deploy --prod`.
4. `npm run smoke`. Delete the old key at the provider once it passes.

If you change `CRON_SECRET`, also run `npx tsx scripts/cron-setup.ts` (or edit the header on each cron-job.org entry) and update the GitHub secret. Until then every scheduled job is refused.

## What each alert means

| Email subject | Meaning | Do this |
|---|---|---|
| Any alert | Goes to `ALERT_TO`, not to Karthik. At most one an hour for each type | See below |
| *job* not running | No good run for 30 minutes in market hours | Check cron-job.org history, then run the job by hand and read the error |
| Daily loss limit reached | Down 3% since yesterday's close. Buying stopped for today | Nothing. It resets tomorrow |
| Order-rate brake tripped | More than 20 orders in an hour. Kill switch is on | Look for repeated orders in the Trades tab. Turn the switch off only when you understand why |
| Daily model budget reached | News reading paused until midnight IST | Nothing, or raise `DAILY_LLM_BUDGET_USD` |
| Position without a recorded reason | The broker holds something we did not buy | Someone used the account by hand. Sell it at Alpaca |
| Problem while managing positions | One holding could not be handled. Retries every 5 minutes | If it repeats, sell that holding at Alpaca |
| Cash is negative | Should be impossible. Kill switch is on | Check the account at Alpaca before anything else |

## Read a trace in Langfuse

Each model call is one trace, named by purpose: `classify_news`, `parse_email`, `write_report`, `judge`. Open one to see the exact prompt, the answer, tokens and retries. `job:*` traces show what each job did. Traces hold news text and email wording, so treat the project as private.

## Changing code while positions are open

Run `npm run eval` first. All eight kill criteria must pass. Deploy outside US market hours (after 2:30 AM and before 8 PM IST), then run `npm run smoke`.

## Which AI model does what (since 25 December)

- **News:** `GEMINI_MODEL`, now Gemini 3.5 Flash-Lite. It passed all 47 news cases on four full runs. Groq is the backup.
- **Rule emails:** `GEMINI_EMAIL_MODEL`, Gemini 3.8 Flash. Flash-Lite failed three Critical email cases, so it never reads emails. Groq is the backup. The free plan allows 20 requests a day on 3.8 Flash.
- **Second checks and verdicts:** the family that did not read the news, usually Groq (free plan: 200,000 tokens a day).
- **Rumours:** `hypeGuard` in `lib/sizing.ts` caps confidence at 0.4 on wording that shows a rumour or a recap. On its own it caught 11 of 24 unseen rumour headlines; together with Flash-Lite, all 24 were stopped.

To go back: set `GEMINI_MODEL` to `gemini-3.8-flash` in Vercel and redeploy while the market is closed. That needs a key with a higher limit than the free plan.
