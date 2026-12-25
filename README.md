# Anchorline Pilot

An agent that reads US company news, buys shares on specific good news, sells within three trading days, and writes down the reason for every trade. It runs a **$100,000 paper account** at Alpaca. The graded window is 14 to 18 December 2026, and the same agent keeps running for review until 8 January 2027. Simulated money. Not investment advice.

**Live:** https://anchorline-pilot-tan.vercel.app

| View | Link |
|---|---|
| Karthik, investment head | [/karthik](https://anchorline-pilot-tan.vercel.app/karthik) |
| A family (Iyer) | [/family/iyer](https://anchorline-pilot-tan.vercel.app/family/iyer) |
| Mr Anand, owner | [/owner](https://anchorline-pilot-tan.vercel.app/owner) |

More: [sources](docs/SOURCES.md), [eval plan](docs/EVAL_PLAN.md), [runbook](docs/RUNBOOK.md), [components map](docs/components-map.png), [submission checklist](docs/SUBMISSION.md), [cron entries](scripts/cron-jobs.md).

## How to verify a trade in 60 seconds

1. In Alpaca, open any order and copy its **order ID** or **client_order_id**.
2. On [Trades](https://anchorline-pilot-tan.vercel.app/karthik/trades), paste it into **Find an Alpaca order**. It opens the trade.
3. Read the reason, the quote, the score and the risk checks. **Broker orders** at the bottom shows the same order ID.
4. Press **Open news** and find the quote in the story.

New orders are named `AL-{trade}-{stock}-{news}-{step}`, for example `AL-9F3C2A71-RTX-CONT-E`. The trade part is the first 8 characters of the trade's ID. The step is **E** for the purchase, **X** for the sale, **T** for a trim and **P** for the stop and target that wait at the broker. A repeat gets a number. Orders from 15 December use an older form that starts with the whole trade ID; the lookup accepts both.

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
| ingest | every 10 min from 7:00 AM New York time to the close; every 30 min otherwise | collect news, drop duplicates, group stories about the same event |
| classify | every 5 min in market hours, every 10 min before the open, every 30 min otherwise | ask the model what happened; check the answer in code |
| decide | every 10 min in market hours | score, run the risk gate, place orders |
| manage | every 5 min in market hours, once after the close | sell, trim, re-arm stops, match our records to the broker |
| inbox | every 7 to 8 min in US hours, every 15 min otherwise | read Karthik's email, change rules, reply |
| report | every 15 min | sends the evening report once each trading day, at 19:30 IST unless Karthik picks another time, plus the two summaries |
| snapshot | every 15 min in market hours, hourly otherwise | account value, SPY, family unit value |
| learn | hourly | update trust in sources; run the judge |

## How a decision is made

**The model never makes the trading decision.** It answers one narrow question: what happened, is it good or bad for this stock, and which exact words say so. Code does the rest.

1. **Collect.** Only stories with an explicit ticker count. Funds, illiquid stocks and shares under $5 are dropped.
2. **Read.** Gemini returns structured JSON. Code rejects it unless the evidence quote appears word for word in the text the model was shown. A memorandum of understanding, a letter of intent, a partnership or an exercised option can never count as a contract win: code corrects the event type from the words themselves. Code also caps confidence at 0.4, below the bar to buy, when the words show a rumour or a recap of an old price move.
3. **Score.** `confidence × event strength × source trust × event trust × freshness × corroboration × chase penalty × language`. A story that is not in English loses 10%. A stock already up 15% since the news is rejected; up 8% halves the score.
4. **Queue.** The best and freshest news is considered first. News that is too old is dropped before it can take a place.
5. **Bar.** The score must reach 0.45. Below 0.50, a model from another company first reads the headline and the story. It can stop the trade, never start one. If it cannot be reached, the trade waits.
6. **Risk gate.** An ordered, fail-closed list of checks (below). One "no" stops the trade.
7. **Record, then order.** The reason, link and quote are saved before the order is sent, so an unexplained trade cannot exist.

## Two periods

| | Graded window | Extended run |
|---|---|---|
| Dates | 14 to 18 Dec 2026 | 21 Dec 2026 to 8 Jan 2027 |
| Counts towards 20 trades | yes | no |
| Report subject | `Anchorline Pilot \| ...` | `Anchorline Pilot (extended run) \| ...` |
| Ends with | everything sold on Friday; summary email on Saturday 19 Dec, 10:00 AM IST | everything sold; buying paused for good; final summary email |

The dashboards open on the graded window and can switch to the full run. The dates are settings: `npx tsx scripts/set-window.ts --prod --run-end 2027-01-08` changes them without a redeploy.

## Risk rules

| Rule | Default |
|---|---|
| Most in one stock | 5% since 21 December (committee email; it was 10%). Buys aim for 3.5% and are refused above 4.5%. Above 4.75% is trimmed to 4% |
| Cash | at least 15% after every buy; no borrowing, no shorting |
| Holding time | planned sale on trading day 3 at 10:30 AM New York time (day 2 until 22 December), never later than that day's close |
| Stop loss / profit target | sized to each stock: 1.5 times its 14-day average daily movement (ATR), between 2.5% and 6%; the target is 5/3 of the stop. About 0.11% of the account is at risk on every trade, so a livelier stock gets fewer shares. If the movement is unknown: -3% / +5%. Held at the broker |
| One sector | at most 2 stocks and 20% of the account, by SEC industry code. A stock with no known sector is a group of its own |
| Daily loss | down 3% on the day: no more buying |
| Pace | 14 open positions, 14 new trades a day. A full book is 84%, so the 15% cash floor still holds |
| Entry hours | 10 minutes after the open until 30 minutes before the close. On 18 Dec and on the last day of the run: until 12:00 ET, and everything sold 15 minutes before the close |
| Short days and holidays | every time follows Alpaca's calendar, so on 24 Dec buying stops at 12:30 ET |
| News link | must be the story itself, never a listing page. An SEC filing is used first, then the company's release, then Reuters or AP, then Benzinga |
| Emergency brake | more than 20 orders in an hour turns the kill switch on |

Selling needs no model at all. If Gemini and Groq are both down, stops, targets, time limits and trims still work, and a test proves it.

## The learning loop

Each source and each event type has a trust weight between 0.25 and 1.00. When a trade closes, it counts as a win if it beat SPY over the same hours and a loss if it did not. That updates a Beta distribution, which sets the weight, which multiplies the next score. Credit goes to the feed where the story was found, not to the website the link opens. A source that keeps losing is gradually ignored. The News tab shows every step.

## Email

Karthik changes rules by writing plain sentences. The agent replies with the old value, the new value, when it starts and what happens to current holdings.

**What it can see.** The mailbox is shared with a person, so the inbox job opens one Gmail label, `anchorline`, and never INBOX. It checks the To and Delivered-To headers first and opens a message only if it is addressed to the pilot's plus address. Nothing else is opened, marked, stored or shown. Gmail's App Password itself covers the whole mailbox; this limit is in our code, with tests.

**Who is obeyed.** Only the authorised address, and only if Gmail's own authentication result says DKIM or SPF passed *for that domain*, with no fail or softfail. Mail with no such result is refused. The reason is shown on the Rules & emails page. A forged sender is recorded and ignored. Mail from anyone else never reaches a model and gets no reply.

**What email can never do**, whoever asks: borrow, short, trade options or crypto, use a real-money account, put more than 25% in one stock, take cash below 5%, skip the recorded reason, or reveal keys or prompts. There is no setting for most of these, so there is nothing to switch on.

**When a request has no exact setting,** the agent takes the stricter reading, applies it, says how it read the message and invites a correction. "Stay away from airlines" blocks all industrials. If nothing fits, buying stops until Karthik clarifies. Its own reading can only tighten a rule. A message with no clear request ("be more careful") changes nothing: the agent asks for a number and gives examples.

**Attachments.** PDF, Word and text files up to 5 MB are read, first 10 pages. Other types are ignored, and the reply says so.

**Where mail goes.** Reports, summaries and replies go to Karthik. System alerts go to the pilot team, at most one an hour for each type.

## Evals

```
npm run eval                      # suites A, C, E: twice, offline, no keys needed
npm run eval:http -- --url <url>  # suites B, C-live and R: the real models, over HTTP. --only C runs one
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
- **Pacing to 20 trades.** Counted inside 14 to 18 December only. The bar can drop only after a full session that fell short, by at most 0.10 and never below 0.35. The first run of a session always uses the normal bar. It never relaxes a risk rule, so the pilot may end below 20.
- **Event strengths** (a takeover 0.90, an upgrade 0.50, and so on) are judgement, not measured results.

## Where this differs from the build brief

1. **Trust weights.** The brief's straight-line mapping gives a new source a weight of 0.625. That caps the best possible score at about 0.35, under the 0.45 bar, so nothing could ever be bought. Here a neutral record means full weight and losses reduce it.
2. **Database lock.** Transaction-scoped instead of session-scoped, because Neon's connection pooler can leak session locks.
3. **Broker stops.** Stops attached to a day order expire overnight, so `manage` re-creates them as good-till-cancelled.
4. **Judge.** If Groq is down the judge waits. It never falls back to the model family it is grading.

## Known limitations

- Free Alpaca prices come from one exchange (IEX) and can differ slightly from the full market. Paper fills are simulated and kinder than real ones.
- GlobeNewswire refuses requests from the live site (HTTP 403), so its feed adds nothing. PR Newswire, Business Wire, SEC filings and Benzinga still cover company announcements, but a release carried only by GlobeNewswire can be missed.
- News is polled every 10 minutes. Fast traders react in seconds, so part of the move is usually gone.
- A few days and about 20 trades cannot show that the strategy makes money.
- Most Suite B cases are constructed. Sixteen use real headlines.
- The sector cap and the stops sized to each stock (rules version 5) began on 16 December, after the first five trades all hit a 3% stop. They are reasoned from that one day, not tested on past data.
- The backtest has not been run.
- Free plans have limits. The Costs tab compares use so far with each one, up to the end of the run. Neon's monthly compute hours and Vercel's processor time (4 hours in 30 days, shared with every other project in the same Vercel account) are the tightest, so jobs outside US hours run less often.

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
