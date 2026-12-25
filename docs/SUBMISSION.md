# Submission

Deadline: 16 December 2026, 11:59 PM IST.

| Item | Value |
|---|---|
| Live URL | https://anchorline-pilot-tan.vercel.app |
| Karthik's dashboard | https://anchorline-pilot-tan.vercel.app/karthik |
| A family's dashboard (Iyer) | https://anchorline-pilot-tan.vercel.app/family/iyer |
| Mr Anand's dashboard | https://anchorline-pilot-tan.vercel.app/owner |
| Repository | https://github.com/varunagarwal-hub/anchorline-pilot |
| Email address the agent sends and reads from | varun_agarwal+anchorline@pg27.mesaschool.co |
| Components map | [components-map.png](components-map.png), [in text](components-map.md) |

**Graded window and extended run.** The graded window is 14 to 18 December 2026, and only trades completed in it count towards the 20. The agent then keeps running for review until **8 January 2027** (`RUN_END_DATE`), sells everything and pauses itself. Dashboards open on the graded window.

**Completed trades (25 December).** 17 in the graded window and 22 over the full run so far, matching Alpaca. The agent began trading on 15 December, a day into the window, and 10 trades was the daily limit that day. After that few stories passed the 0.45 score bar, and no trade was forced to reach 20.

**Matching a trade to Alpaca.** Each order's `client_order_id` is `AL-{first 8 characters of the trade ID}-{stock}-{news type}-{E, X, T or P}`, for example `AL-9F3C2A71-RTX-CONT-E`. Paste it, or Alpaca's order ID, into the box on the Trades page. Orders from 15 December use the older form `{trade ID}-entry`. Steps: [How to verify a trade in 60 seconds](../README.md#how-to-verify-a-trade-in-60-seconds).

## Checklist

- [x] Live URL opens without a login
- [x] Three views: Karthik, family, owner
- [x] Kill criteria pass in suites A, C and E, run twice
- [x] Components map exported
- [x] Alpaca paper keys added; the account shows `max_margin_multiplier` 1, `no_shorting` true and cash above zero (read on 16 Dec)
- [x] Gemini and Groq keys added; suites B and C-live run against the live URL
- [x] cron-job.org entries created; `npm run smoke` all good
- [x] First news-driven paper order placed, with a matching row in the Trades tab
- [x] Gmail added; evening report received
- [x] Rule change by email, live on 15 Dec from a test address that was authorised at the time: the most in one stock went from 10% to 8% and back, each a new rules version within a minute, with a reply
- [x] Same message from another address: ignored
- [x] Dashboard numbers match Alpaca
- [x] Repository pushed to GitHub
- [x] Graders can open the repository
