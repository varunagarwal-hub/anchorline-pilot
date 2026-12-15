/** Starting trust (Beta alpha, beta). alpha+beta stays <= 10 so live results move it quickly. Reasons in docs/SOURCES.md. */
export const SOURCE_PRIORS: Record<string, [number, number]> = {
  "source:sec_8k": [2, 2], "source:alpaca_benzinga": [4, 5], "source:globenewswire": [2, 3], "source:prnewswire": [2, 3], "source:businesswire": [2, 3], "source:finnhub": [2, 3], "source:fed": [2, 2],
  "event:analyst_upgrade": [4, 5],
};
/** ASSUMPTION: the client brief gives no split, so these contributions are illustrative. They total exactly $100,000. */
export const FAMILIES: [string, string, number][] = [
  ["iyer", "Iyer Family", 9500], ["krishnan", "Krishnan Family", 12000], ["subramaniam", "Subramaniam Family", 8000], ["venkatesh", "Venkatesh Family", 7500], ["ramaswamy", "Ramaswamy Family", 6000],
  ["natarajan", "Natarajan Family", 10000], ["gounder", "Gounder Family", 11000], ["chettiar", "Chettiar Family", 5500], ["naidu", "Naidu Family", 4500], ["pillai", "Pillai Family", 5000], ["menon", "Menon Family", 6500], ["reddy", "Reddy Family", 4000], ["sundaram", "Sundaram Family", 5500], ["balan", "Balan Family", 5000],
];
export const STARTING_CAPITAL = 100_000;
export const NAV_START = 100;
export const TOTAL_UNITS = STARTING_CAPITAL / NAV_START;
