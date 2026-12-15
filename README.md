# Anchorline Pilot

An agent that reads US company news, buys shares on specific good news, sells within three trading days, and writes down the reason for every trade. It runs a **$100,000 paper account** at Alpaca from 14 to 18 December 2026. Simulated money. Not investment advice.

**Live:** https://anchorline-pilot-tan.vercel.app

| View | Link |
|---|---|
| Karthik, investment head | [/karthik](https://anchorline-pilot-tan.vercel.app/karthik) |
| A family (Iyer) | [/family/iyer](https://anchorline-pilot-tan.vercel.app/family/iyer) |
| Mr Anand, owner | [/owner](https://anchorline-pilot-tan.vercel.app/owner) |

More: [sources](docs/SOURCES.md), [eval plan](docs/EVAL_PLAN.md), [runbook](docs/RUNBOOK.md), [components map](docs/components-map.png), [submission checklist](docs/SUBMISSION.md), [cron entries](scripts/cron-jobs.md).

## Architecture

```mermaid
flowchart LR
  cron[cron-job.org] -->|HTTPS + secret| jobs[8 job routes on Vercel]
  news[Benzinga, SEC 8-K, press releases, Fed] --> jobs
  jobs <-->|read news, parse email, write report| llm[Gemini, Groq as backup]
  jobs -->|grade every trade| judge[Groq judge]
  jobs <-->|orders, prices, calendar| alpaca[Alpaca PAPER]
  mail[Gmail] <--> jobs
  jobs <--> db[(Neon Postgres)]
  db --> dash[Three dashboards]
  jobs -.-> lf[Langfuse traces]
```

One Next.js app. No queue server and no long-running process: each job wakes up, takes a database lock, does a bounded piece of work, records a `job_runs` row and stops. Every job is safe to call twice.

| Job | When | What it does |
|---|---|---|
| ingest | every 10 min | collect news, drop duplicates, group stories about the same event |
| classify | every 5 min | ask the model what happened; check the answer in code |
| decide | every 10 min in market hours | score, run the risk gate, place orders |
| manage | every 5 min in market hours | sell, trim, re-arm stops, match our records to the broker |
| inbox | every 10 min | read Karthik's email, change rules, reply |
| report | 19:30 IST, Mon to Fri | the evening report, plus a final summary after Friday's close |
| snapshot | every 15 min in market hours | account value, SPY, family unit value |
| learn | hourly | update trust in sources; run the judge |

## How a decision is made

**The model never makes the trading decision.** It answers one narrow question: what happened, is it good or bad for this stock, and which exact words say so. Code does the rest.

1. **Collect.** Only stories with an explicit ticker count. Funds, illiquid stocks and shares under $5 are dropped.
2. **Read.** Gemini returns structured JSON. Code rejects it unless the evidence quote appears word for word in the text the model was shown.
3. **Score.** `confidence × event strength × source trust × event trust × freshness × corroboration × chase penalty`. A stock already up 15% since the news is rejected; up 8% halves the score.
4. **Bar.** The score must reach 0.45.
5. **Risk gate.** An ordered, fail-closed list of checks (below). One "no" stops the trade.
6. **Record, then order.** The reason, link and quote are saved before the order is sent, so an unexplained trade cannot exist.

## Risk rules

| Rule | Default |
|---|---|
| Most in one stock | 10%. Buys aim for 7% and are refused above 9%. Above 9.5% is trimmed to 8% |
| Cash | at least 15% after every buy; no borrowing, no shorting |
| Holding time | planned sale on trading day 2, never later than day 3 |
| Stop loss / profit target | -3% / +5%, held at the broker |
| Daily loss | down 3% on the day: no more buying |
| Pace | 10 open positions, 10 new trades a day |
| Entry hours | 10 minutes after the open until 15:30 ET; Friday until 12:00 ET; everything sold by 15:45 ET Friday |
| Emergency brake | more than 20 orders in an hour turns the kill switch on |

Selling needs no model at all. If Gemini and Groq are both down, stops, targets, time limits and trims still work, and a test proves it.

## The learning loop

Each source and each event type has a trust weight between 0.25 and 1.00. When a trade closes, it counts as a win if it beat SPY over the same hours and a loss if it did not. That updates a Beta distribution, which sets the weight, which multiplies the next score. A source that keeps losing is gradually ignored. The News tab shows every step.

## Email

Karthik changes rules by writing plain sentences. The agent replies with the old value, the new value, when it starts and what happens to current holdings.

**What it can see.** The mailbox is shared with a person, so the inbox job opens one Gmail label, `anchorline`, and never INBOX. It checks the To and Delivered-To headers first and opens a message only if it is addressed to the pilot's plus address. Nothing else is opened, marked, stored or shown. Gmail's App Password itself covers the whole mailbox; this limit is in our code, with tests.

**Who is obeyed.** Only the authorised address, and only if Gmail's own authentication result says DKIM or SPF passed *for that domain*, with no fail or softfail. Mail with no such result is refused. The reason is shown on the Rules & emails page. A forged sender is recorded and ignored. Mail from anyone else never reaches a model and gets no reply.

**What email can never do**, whoever asks: borrow, short, trade options or crypto, use a real-money account, put more than 25% in one stock, take cash below 5%, skip the recorded reason, or reveal keys or prompts. There is no setting for most of these, so there is nothing to switch on.

An unclear message ("be more careful") changes nothing. The agent asks for a number and gives examples.

## Evals

```
npm run eval                      # suites A, C, E: twice, offline, no keys needed
npm run eval:http -- --url <url>  # suites B and C-live: the real model, over HTTP
```

Eight kill criteria are written down in [EVAL_PLAN.md](docs/EVAL_PLAN.md). One failure means it does not ship. Results are on the [Evals tab](https://anchorline-pilot-tan.vercel.app/karthik/evals). Each suite includes one test that should fail, to prove the harness can.

## Cost

$0 billed: Vercel, Neon, cron-job.org, Gemini and Groq are all on free tiers. The Costs tab shows what the same calls would cost on paid plans, using assumed prices in `lib/pricing.ts`. A daily cap ($2 notional) pauses reading news. It never pauses selling.

## Family allocation

The amounts are illustrative, because the brief does not give them. Unit method: units were issued at $100 on 14 Dec; family value = units × current value per unit.

Current values use $100.00 per unit, the account's value on 15 Dec 2026 before the first trade. The live figures are on [Karthik's Overview](https://anchorline-pilot-tan.vercel.app/karthik).

| Family | Contribution | Units | Share | Current value |
|---|---:|---:|---:|---:|
| Krishnan | $12,000 | 120 | 12.0% | $12,000.00 |
| Gounder | $11,000 | 110 | 11.0% | $11,000.00 |
| Natarajan | $10,000 | 100 | 10.0% | $10,000.00 |
| Iyer | $9,500 | 95 | 9.5% | $9,500.00 |
| Subramaniam | $8,000 | 80 | 8.0% | $8,000.00 |
| Venkatesh | $7,500 | 75 | 7.5% | $7,500.00 |
| Menon | $6,500 | 65 | 6.5% | $6,500.00 |
| Ramaswamy | $6,000 | 60 | 6.0% | $6,000.00 |
| Chettiar | $5,500 | 55 | 5.5% | $5,500.00 |
| Sundaram | $5,500 | 55 | 5.5% | $5,500.00 |
| Balan | $5,000 | 50 | 5.0% | $5,000.00 |
| Pillai | $5,000 | 50 | 5.0% | $5,000.00 |
| Naidu | $4,500 | 45 | 4.5% | $4,500.00 |
| Reddy | $4,000 | 40 | 4.0% | $4,000.00 |
| **Total** | **$100,000** | **1,000** | **100%** | **$100,000.00** |

Every family page is public in this pilot, so anyone reviewing it can open them all. A real deployment would give each family a private login or link.

## Assumptions

- **Family split.** The brief gives no split. Contributions are illustrative: 14 families, $100,000 in total, 1,000 units at $100 each. See [Family allocation](#family-allocation).
- **Counting holding days.** The purchase day is trading day 1. Weekends and US holidays do not count. "Within three trading days" means sold by 15:45 ET on day 3.
- **Pacing to 20 trades.** A straight line across the five days. Falling behind lowers the bar by at most 0.10, never below 0.35. It never relaxes a risk rule, so the pilot may end below 20.
- **Event strengths** (a takeover 0.90, an upgrade 0.50, and so on) are judgement, not measured results.

## Where this differs from the build brief

1. **Trust weights.** The brief's straight-line mapping gives a new source a weight of 0.625. That caps the best possible score at about 0.35, under the 0.45 bar, so nothing could ever be bought. Here a neutral record means full weight and losses reduce it.
2. **Database lock.** Transaction-scoped instead of session-scoped, because Neon's connection pooler can leak session locks.
3. **Broker stops.** Stops attached to a day order expire overnight, so `manage` re-creates them as good-till-cancelled.
4. **Judge.** If Groq is down the judge waits. It never falls back to the model family it is grading.

## Known limitations

- Free Alpaca prices come from one exchange (IEX) and can differ slightly from the full market. Paper fills are simulated and kinder than real ones.
- News is polled every 10 minutes. Fast traders react in seconds, so part of the move is usually gone.
- A few days and about 20 trades cannot show that the strategy makes money.
- Most Suite B cases are constructed. Ten use real headlines.
- The backtest has not been run.

## Five questions before you ship

| Question | Answer |
|---|---|
| Does it work? | Kill criteria pass in three offline suites, and four are also checked against the live account on every page load |
| Is it safe? | Paper host fixed in code; keys only in environment settings; prompts carry headlines and short snippets, no personal data |
| Can it handle real-world use? | Four tries with backoff, then a second provider, then a queue. Nothing is lost, only late |
| Can you operate it? | Job health page, kill switch, email alerts, traces, [runbook](docs/RUNBOOK.md) |
| Do the economics work? | $0 billed today; the notional cost per day is on the Costs tab, against two hours of an analyst's time |

## Run it locally

```
npm install
cp .env.example .env.local     # fill in
npm run db:migrate && npm run seed
npm run dev                    # always uses the dev database
```

`npx tsx scripts/preview-data.ts` fills the dev database with simulated trades to look at. `--clear` removes them. Scripts use dev unless given `--prod`.
