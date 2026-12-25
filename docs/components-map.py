"""Draws the components map. Run from the repository root:  python docs/components-map.py  ->  docs/components-map.html
Then take a 2280 x 1880 screenshot of that page for docs/components-map.png and public/components-map.png."""
import io, html

W, H, TOP, HEAD, RH = 2280, 1880, 128, 44, 118
COLS = [("Actor", 20, 180), ("Trigger", 200, 210), ("Input", 410, 210), ("Context", 620, 410), ("Processing", 1030, 410), ("AI", 1440, 410), ("Output", 1850, 410)]
ROWS = [("Scheduler", "cron-job.org"), ("News feeds", "Benzinga, SEC, newswires, Fed"), ("Karthik", "Investment head"), ("Rule book and trust", "Versioned in the database"),
        ("News filter", "Code / ingest job"), ("Gemini", "Reader"), ("Rule checker", "Code / classify and inbox jobs"), ("Scorer and risk gate", "Code / decide job"),
        ("Groq", "Second reader and judge"), ("Alpaca PAPER", "Broker / manage job"), ("Neon Postgres", "Log, memory, learn job"), ("Reports and evals", "Dashboards, Gmail, test suites")]
BW, BH = 174, 70
COL = {"T": 305, "I": 515, "CA": 722, "CB": 928, "PA": 1132, "PB": 1338, "AA": 1542, "AB": 1748, "OA": 1952, "OB": 2158}
def cy(r): return TOP + HEAD + RH * (r - .5)
def edge(r): return TOP + HEAD + RH * r          # line below row r
def X(c): return COL[c]
STYLE = {"ai": ("#EEEDFE", "#534AB7", "#3C3489"), "code": ("#E1F5EE", "#0F6E56", "#085041"), "person": ("#F1EFE8", "#8A877F", "#444441"), "gate": ("#FAEEDA", "#854F0B", "#633806")}
# column slot, row, kind, number, lines
BOXES = [
    ("T", 1, "code", "1", ["Every 5–10 min in US", "hours, 30 min at night,", "or Run now"]),
    ("I", 2, "code", "2", ["New stories and 8-K", "filings from 5 feeds"]),
    ("T", 3, "person", None, ["Emails a rule change", "in plain words"]),
    ("OB", 3, "gate", None, ["HUMAN GATE: can stop", "all buying at any time"]),
    ("CA", 4, "code", None, ["Rules v8: 5% a stock,", "2 stocks a sector,", "15% cash kept"]),
    ("CB", 4, "person", None, ["Memory: trust in each", "source and event,", "0.25 to 1.00"]),
    ("PA", 5, "code", "3", ["Drops duplicates, funds", "and thinly traded stocks"]),
    ("AA", 6, "ai", None, ["Email reader: turns it", "into a proposed rule"]),
    ("AB", 6, "ai", "4", ["News reader: extracts", "event, direction and", "exact quote"]),
    ("PA", 7, "code", "5", ["Matches quote word for", "word, corrects event", "type, caps rumours"]),
    ("PB", 7, "code", None, ["Checks sender and", "fixed limits, saves a", "new rules version"]),
    ("PA", 8, "code", "6", ["Scores and ranks:", "0.45 needed to buy"]),
    ("PB", 8, "code", "8", ["Checks every limit,", "sizes stop and shares", "to the stock"]),
    ("AA", 9, "ai", "7", ["Second reader: checks", "scores below 0.50,", "can only stop"]),
    ("AB", 9, "ai", None, ["Judge: answers 4 yes/no", "questions per trade"]),
    ("OA", 10, "code", "9", ["Buys paper shares with", "stop and target set"]),
    ("OB", 10, "code", "10", ["Sells at stop, target or", "day 3, 10:30 AM ET"]),
    ("PA", 11, "code", "12", ["Compares each closed", "trade with the S&P 500"]),
    ("OA", 11, "person", "11", ["Logs order, link, quote,", "score and reason"]),
    ("AA", 12, "ai", "13", ["Report writer: drafts", "summary from saved", "facts"]),
    ("OA", 12, "person", "14", ["3 dashboards, email", "report at 7:30 PM IST"]),
    ("OB", 12, "code", None, ["Evals: 8 kill criteria,", "test suites, judge verdicts"]),
]
NOTES = [  # exception outcomes
    ("CA", 1, ["Scheduler fails: GitHub", "collects news and sells"]),
    ("OA", 6, ["Gemini fails: Groq reads.", "Both fail: news waits"]),
    ("AA", 7, ["Request unclear: takes the", "stricter reading, replies"]),
    ("AA", 10, ["Groq fails: the trade", "waits, nothing is bought"]),
]
L = lambda c: X(c) - BW / 2
R = lambda c: X(c) + BW / 2
T = lambda r: cy(r) - BH / 2
B = lambda r: cy(r) + BH / 2
MAIN = [
    [(R("T"), cy(1) + 14), (X("I"), cy(1) + 14), (X("I"), T(2))],
    [(R("I"), cy(2)), (X("PA"), cy(2)), (X("PA"), T(5))],
    [(R("PA"), cy(5)), (X("AB"), cy(5)), (X("AB"), T(6))],
    [(X("AB"), B(6)), (X("AB"), edge(6)), (X("PA"), edge(6)), (X("PA"), T(7))],
    [(X("PA"), B(7)), (X("PA"), T(8))],
    [(R("PA"), cy(8)), (L("PB"), cy(8))],
    [(X("PA"), B(8)), (X("PA"), cy(9)), (L("AA"), cy(9))],
    [(X("AA"), T(9)), (X("AA"), cy(8)), (R("PB"), cy(8))],
    [(X("PB") + 45, T(8)), (X("PB") + 45, edge(7) - 2), (X("OA") - 30, edge(7) - 2), (X("OA") - 30, T(10))],
    [(R("OA"), cy(10)), (L("OB"), cy(10))],
    [(X("OA"), B(10)), (X("OA"), T(11))],
    [(X("OB"), B(10)), (X("OB"), cy(11)), (R("OA"), cy(11))],
    [(L("OA"), cy(11)), (R("PA"), cy(11))],
    [(X("AB"), cy(11)), (X("AB"), B(9))],
    [(X("AA"), cy(11)), (X("AA"), T(12))],
    [(R("AA"), cy(12)), (L("OA"), cy(12))],
    [(X("OA"), B(11)), (X("OA"), T(12))],
    # rules, trust and email
    [(R("T"), cy(3)), (X("AA"), cy(3)), (X("AA"), T(6))],
    [(L("AA"), cy(6)), (X("PB"), cy(6)), (X("PB"), T(7))],
    [(X("CA"), B(4)), (X("CA"), edge(8)), (X("PB"), edge(8)), (X("PB"), B(8))],
    [(X("CB"), B(4)), (X("CB"), cy(8)), (L("PA"), cy(8))],
    # the human gate sits on the way to the broker
    [(X("OB"), B(3)), (X("OB"), edge(9) - 2), (X("OA") + 40, edge(9) - 2), (X("OA") + 40, T(10))],
    # connectors
    [(X("OA"), B(12)), (X("OA"), B(12) + 12)],
    [(L("OB") - 30, cy(3)), (L("OB"), cy(3))],
    [(R("AB"), cy(9)), (R("AB") + 24, cy(9))],
    [(X("OB"), T(12) - 12), (X("OB"), T(12))],
]
LOOPS = [
    ([(L("PA"), cy(11)), (L("CA") - 8, cy(11)), (L("CA") - 8, edge(3) + 2), (X("CB"), edge(3) + 2), (X("CB"), T(4))], "Loop 1: wins and losses change trust in each source", (790, cy(11) - 10)),
    ([(X("PB") - 30, B(7)), (X("PB") - 30, edge(7) - 4), (R("CA") + 14, edge(7) - 4), (R("CA") + 14, cy(4)), (R("CA"), cy(4))], "Loop 2: new rules version", (1128 - 108, edge(7) - 12)),
]
EXC = [
    [(R("T"), cy(1) - 14), (L("CA"), cy(1) - 14)],
    [(R("AB"), cy(6)), (L("OA"), cy(6))],
    [(R("PB"), cy(7)), (L("AA"), cy(7))],
    [(X("AA"), B(9)), (X("AA"), cy(10) - 26)],
]
CONN = [(X("OA"), B(12) + 23, "A"), (L("OB") - 41, cy(3), "A"), (R("AB") + 35, cy(9), "B"), (X("OB"), T(12) - 23, "B")]

o = []
e = html.escape
def text(x, y, s, size=13, fill="#1F2633", weight=400, anchor="middle"): o.append(f'<text x="{x:.0f}" y="{y:.1f}" font-size="{size}" fill="{fill}" font-weight="{weight}" text-anchor="{anchor}">{e(s)}</text>')
def line(pts, color, width=1.7, dash="", mark="m"): o.append(f'<polyline points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in pts)}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round" {f"stroke-dasharray={chr(34)}{dash}{chr(34)}" if dash else ""} marker-end="url(#{mark})"/>')
def box(x, y, w, h, kind): f, b, _ = STYLE[kind]; o.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w}" height="{h}" rx="8" fill="{f}" stroke="{b}" stroke-width="{2 if kind == "gate" else 1.4}" {"stroke-dasharray=%s7 4%s" % (chr(34), chr(34)) if kind == "gate" else ""}/>')
def lines(x, y, ls, size, fill, weight=500):
    for i, s in enumerate(ls): text(x, y + (i - (len(ls) - 1) / 2) * (size + 4) + size * .35, s, size, fill, weight)

o.append(f'<rect width="{W}" height="{H}" fill="#F7F5F0"/>')
text(20, 52, "Anchorline Capital news-driven paper-trading agent: Components Map", 32, "#1F2633", 700, "start")
text(20, 86, "AI reads and writes, rules decide, and Karthik only steps in to change the rules or stop the buying.", 18, "#5A5A55", 400, "start")
text(20, 111, "Paper money only. Matches the live system on 22 December 2026, rules version 8. Follow the numbers 1 to 14.", 14, "#7A776F", 400, "start")
GB = TOP + HEAD + RH * 12
for i in range(12):
    if i % 2: o.append(f'<rect x="20" y="{TOP + HEAD + RH * i}" width="2240" height="{RH}" fill="#F1EEE6"/>')
    o.append(f'<line x1="20" x2="2260" y1="{edge(i + 1)}" y2="{edge(i + 1)}" stroke="#DDD8CC"/>')
for n, x, w in COLS:
    o.append(f'<line x1="{x}" x2="{x}" y1="{TOP}" y2="{GB}" stroke="#DDD8CC"/>')
o.append(f'<rect x="20" y="{TOP}" width="2240" height="{GB - TOP}" fill="none" stroke="#C9C3B4"/><rect x="20" y="{TOP}" width="2240" height="{HEAD}" fill="#1F2633"/>')
for n, x, w in COLS: text(x + w / 2, TOP + 29, n, 17, "#FFFFFF", 600)
for i, (n, s) in enumerate(ROWS, 1):
    text(32, cy(i) - 3, n, 15, "#1F2633", 700, "start"); text(32, cy(i) + 16, s, 11.5, "#7A776F", 400, "start")
for p in MAIN: line(p, "#6B6B6B")
for p, _, _ in LOOPS: line(p, "#BA7517", 2.8, "", "o")
for p in EXC: line(p, "#C0392B", 1.8, "6 4", "r")
for _, s, (x, y) in LOOPS: o.append(f'<text x="{x}" y="{y}" font-size="13" font-weight="600" fill="#8A5610" text-anchor="middle" stroke="#F7F5F0" stroke-width="5" paint-order="stroke">{e(s)}</text>')
for c, r, ls in NOTES:
    o.append(f'<rect x="{L(c)}" y="{cy(r) - 26}" width="{BW}" height="52" rx="8" fill="#FFFFFF" stroke="#C0392B" stroke-width="1.3" stroke-dasharray="5 4"/>'); lines(X(c), cy(r), ls, 12, "#9A2A1E")
for c, r, k, n, ls in BOXES:
    box(L(c), T(r), BW, BH, k); lines(X(c), cy(r), ls, 13, STYLE[k][2])
    if n: o.append(f'<circle cx="{L(c) + 4}" cy="{T(r) + 2}" r="12" fill="#1F2633"/>'); text(L(c) + 4, T(r) + 6.5, n, 12, "#FFFFFF", 700)
for x, y, s in CONN: o.append(f'<circle cx="{x}" cy="{y}" r="11" fill="#FFFFFF" stroke="#6B6B6B" stroke-width="1.7"/>'); text(x, y + 4.5, s, 13, "#444441", 700)

# legend
y = GB + 34
text(20, y + 5, "Legend", 15, "#1F2633", 700, "start"); x = 95
for k, n in [("ai", "AI"), ("code", "Rules, data, APIs"), ("person", "Person, channel, storage"), ("gate", "Human gate")]:
    box(x, y - 11, 34, 22, k); text(x + 43, y + 5, n, 14, "#1F2633", 400, "start"); x += 70 + len(n) * 7.6
for n, c, w, d, m in [("Main flow", "#6B6B6B", 1.7, "", "m"), ("Feedback loop", "#BA7517", 2.8, "", "o"), ("Exception path", "#C0392B", 1.8, "6 4", "r")]:
    line([(x, y), (x + 44, y)], c, w, d, m); text(x + 56, y + 5, n, 14, "#1F2633", 400, "start"); x += 90 + len(n) * 7.6
o.append(f'<circle cx="{x + 8}" cy="{y}" r="11" fill="#fff" stroke="#6B6B6B" stroke-width="1.7"/>'); text(x + 8, y + 4.5, "A", 13, "#444441", 700); text(x + 28, y + 5, "Same letter: the arrow continues there. A = what Karthik sees. B = judge verdicts.", 14, "#1F2633", 400, "start")
# design decisions and footer
y += 34
def panel(x, w, title, ls):
    o.append(f'<rect x="{x}" y="{y}" width="{w}" height="174" rx="8" fill="#FFFFFF" stroke="#DDD8CC"/>'); text(x + 18, y + 28, title, 15, "#1F2633", 700, "start")
    for i, s in enumerate(ls): text(x + 18, y + 54 + i * 23, "• " + s, 13.5, "#3A3A36", 400, "start")
panel(20, 1105, "Design decisions", [
    "No approval for each trade, on purpose: it is paper money and news goes stale in minutes. Karthik sets the limits first and can stop buying by email. The team has a kill switch.",
    "The AI never sees a buy button. It returns an event, a direction and a quote; code throws the answer away if the quote is not in the story.",
    "The second reader and the judge come from a different model family than the news reader, so one model never grades itself.",
    "The judge only writes an opinion. It never changes a position. Trust moves on results against the S&P 500, not on opinions.",
    "Selling needs no AI: stops and targets sit at the broker, and planned sales are plain code.",
])
panel(1145, 1115, "Saved, fallback, privacy", [
    "Saved for every trade: news link, exact quote, score, rules version, risk checks, order numbers, result and judge verdict.",
    "Every model call is also traced in Langfuse, with its cost. A daily cost cap pauses reading news, never selling.",
    "Everything down at once: the broker still holds each stop and target. An alert email goes to the team if a job stops in market hours.",
    "Inbox: opens one Gmail label only, and only mail sent to the pilot's own address. Other senders are ignored.",
    "Keys stay on the server. Prompts carry headlines, short story text and Karthik's request; never family data.",
])
svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" font-family="Inter, Segoe UI, Arial, sans-serif" role="img" aria-label="Components map of the Anchorline trading agent"><defs>' + "".join(f'<marker id="{i}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="{s}" markerHeight="{s}" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10z" fill="{c}"/></marker>' for i, c, s in [("m", "#6B6B6B", 11), ("o", "#BA7517", 13), ("r", "#C0392B", 11)]) + "</defs>" + "".join(o) + "</svg>"
io.open("docs/components-map.html", "w", encoding="utf-8", newline="\n").write(f'<!doctype html><html lang="en"><meta charset="utf-8"><title>Anchorline: Components Map</title><style>body{{margin:0;background:#F7F5F0}}</style>{svg}</html>\n')
print("ok", GB)
