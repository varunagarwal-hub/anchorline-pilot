# News sources

Trust is a Beta distribution: alpha counts wins, beta counts losses. The starting numbers are our opinion before any trade. They stay small (alpha + beta is at most 10), so a handful of real results soon outweighs them.

`weight = 0.25 + 1.5 × alpha / (alpha + beta)`, kept between 0.25 and 1.00.

| Source | Why we follow it | Weakness | Start (alpha, beta) | Weight |
|---|---|---|---|---|
| SEC 8-K filings | The company's own legal disclosure. False statements carry penalties | Slower, and written in legal language | 2, 2 | 1.00 |
| Benzinga, through Alpaca | Broad and fast, with tickers attached. Supplies most of our candidates | Mixes real events with recaps and opinion | 4, 5 | 0.92 |
| PR Newswire, Business Wire, GlobeNewswire | First place a company's announcement appears | Promotional: bad news is dressed as good | 2, 3 | 0.85 |
| Federal Reserve | Market-wide context | Names no single stock, so it never causes a trade | 2, 2 | 1.00 |
| Analyst upgrades (an event type) | Can move a price for a day | Often follows the price instead of leading it | 4, 5 | 0.92 |

## How trust updates

1. A trade closes. Its return is compared with SPY over exactly the same hours.
2. Better than SPY is a win: alpha + 1. Otherwise a loss: beta + 1.
3. The update applies to the source and to the event type, once per trade, even if the job runs twice.
4. The new weight multiplies the next score from that source.

Example: press releases start at 0.85. After three losses in a row the counts are (2, 6) and the weight is 0.63. A fresh earnings beat read with 0.90 confidence then scores 0.39 and is refused at the normal 0.45 bar.

## What we leave out

- Social media and forums: easy to manipulate.
- Anything that names no ticker. We never guess a ticker from a company name.
- Round-ups covering more than three stocks, and any story older than 18 hours.
- Bad news is read but never shorted. It is used only to sell something we hold.

A second independent source reporting the same event raises the score by 15%.
