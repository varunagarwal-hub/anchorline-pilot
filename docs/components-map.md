# Components map in text

The picture is [components-map.png](components-map.png). It is drawn by `python docs/components-map.py`.

**In one sentence.** Every 5 to 10 minutes in US hours, the scheduler pulls new stories; code filters them; AI reads each one and quotes it; code checks the quote, scores it and applies the limits Karthik set; the broker buys with a stop and target; the database logs everything; results change how much each source is trusted.

| Actor | Trigger | Input | Context | Processing | AI | Output |
|---|---|---|---|---|---|---|
| **Scheduler** (cron-job.org) | 1. Every 5–10 min in US hours, 30 min at night, or Run now | | *If it fails: GitHub backup still collects news and sells* | | | |
| **News feeds** (Benzinga, SEC, newswires, Fed) | | 2. New stories and 8-K filings from 5 feeds | | | | |
| **Karthik** (investment head) | Emails a rule change in plain words | | | | | **Human gate:** can stop all buying at any time |
| **Rule book and trust** (versioned in the database) | | | Rules v8: 5% a stock, 2 stocks a sector, 15% cash kept. Memory: trust in each source and event, 0.25 to 1.00 | | | |
| **News filter** (code) | | | | 3. Drops duplicates, funds and thinly traded stocks | | |
| **Gemini** (reader) | | | | | 4. Extracts event, direction and exact quote. Turns Karthik's email into a proposed rule | *If Gemini fails: Groq reads. Both fail: news waits* |
| **Rule checker** (code) | | | | 5. Matches the quote word for word, corrects the event type, caps confidence on rumours. Checks sender and fixed limits, saves a new rules version | *If the request is unclear: takes the stricter reading and says so* | |
| **Scorer and risk gate** (code) | | | | 6. Scores and ranks: 0.45 needed to buy. 8. Checks every limit, sizes stop and shares to the stock | | |
| **Groq** (second reader and judge) | | | | | 7. Checks scores below 0.50, can only stop. Judge: 4 yes/no questions per trade | |
| **Alpaca PAPER** (broker) | | | | | *If Groq fails: the trade waits, nothing is bought* | 9. Buys with stop and target set. 10. Sells at stop, target or day 3, 10:30 AM ET |
| **Neon Postgres** (log, memory) | | | | 12. Compares each closed trade with the S&P 500 | | 11. Logs order, link, quote, score and reason |
| **Reports and evals** | | | | | 13. Drafts the summary from saved facts | 14. 3 dashboards, email report at 7:30 PM IST. Evals: 8 kill criteria, test suites, judge verdicts |

**Loop 1.** Wins and losses (12) change trust in each source and event, which changes the next score (6).

**Loop 2.** Karthik's email becomes a new rules version, which the next risk check uses (8).

**About the human gate.** There is no approval for each trade, on purpose: this is paper money and news goes stale in minutes. Karthik sets the limits in advance and can stop buying by email. The team also has a kill switch.

## Drawing it by hand

- Solid line: main flow. Thick line: feedback loop. Dashed line: exception.
- Dashed box: human gate. Shade the AI boxes or write "AI" in the corner.
- Draw the actors in this order, so the boxes step down and to the right, then number the main flow 1 to 14.
- Where two arrows would cross badly, use the same circled letter at both ends.
