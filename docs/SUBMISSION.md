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
| Components map | [components-map.png](components-map.png) |

**Graded window and extended run.** The graded window is 14 to 18 December 2026, and only trades completed in it count towards the 20. The agent then keeps running for review until **8 January 2027** (`RUN_END_DATE`), sells everything and pauses itself. Dashboards open on the graded window.

**Matching a trade to Alpaca.** Each order's `client_order_id` is `AL-{first 8 characters of the trade ID}-{stock}-{news type}-{E, X, T or P}`, for example `AL-9F3C2A71-RTX-CONT-E`. Paste it, or Alpaca's order ID, into the box on the Trades page. Orders from 15 December use the older form `{trade ID}-entry`. Steps: [How to verify a trade in 60 seconds](../README.md#how-to-verify-a-trade-in-60-seconds).

## Checklist

- [x] Live URL opens without a login
- [x] Three views: Karthik, family, owner
- [x] Kill criteria pass in suites A, C and E, run twice
- [x] Components map exported
- [ ] Alpaca paper keys added; `alpaca-setup.ts --prod` shows multiplier 1 and no shorting
- [ ] Gemini and Groq keys added; suites B and C-live run against the live URL
- [ ] cron-job.org entries created; `npm run smoke` all good
- [ ] First news-driven paper order placed, with a matching row in the Trades tab
- [ ] Gmail added; evening report received
- [ ] "Max 5% per stock from now" sent from the authorised address: new rules version and reply within 10 minutes
- [ ] Same message from another address: ignored
- [ ] Dashboard numbers match Alpaca
- [ ] Repository pushed to GitHub
- [ ] Graders can open the repository
