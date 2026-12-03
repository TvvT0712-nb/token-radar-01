[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/TvvT0712-nb/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/TvvT0712-nb/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar — model radar-3

Which pre-token protocol is worth farming next, and what do I do about it?

`main.ts` (Node 22, standard library only) reads the sealed DefiLlama
snapshot at `/input/snapshot.json` and writes a ranked board, a static
dashboard, three screenshots and a dossier to `/output`. The run is fully
deterministic: the same snapshot bytes always produce the same output bytes.
No network, no environment secrets, no clock reads.

## The model (radar-3)

Every ranked protocol records no token in the snapshot. The board answers:
if it issued a token tomorrow and the market priced it the way it prices
the live-token protocols in the same line of business, what would that
token be worth — and how likely is it to issue one at all? The implied
value and the odds are this entry's own claims, never make.fun's, and
neither is a prediction that a token will be issued, or when.

```
ln(market cap) = 8.4604 + 0.4343 × ln(TVL) + category offset
expected value = implied launch value × token odds
```

- **Fitted launch value** — a Huber robust regression (IRLS, 12 rounds)
  of ln(market cap) on ln(TVL), plus a category offset shrunk toward
  zero (k=10), fitted on the 93 live-token protocols in
  launch-comparable businesses (exchanges, chains and bridge / wrapped /
  staked products are not launch candidates, so they are not in the fit
  set). Every candidate term was tested on two held-out halves and a
  walk-forward split, and kept only if it beat the base model on both
  held-out halves. The category offset survived; 7-day growth, listed
  age and chain count did not, so the model drops them instead of
  pretending they predict value.
- **Held-out error** — median multiplicative miss on protocols the model
  never saw: held-out A ×2.80, held-out B ×3.61, walk-forward ×4.11.
  Blind miss **×3.61** against the starter's flat 0.25 × TVL at
  **×5.67**. The base model without the category offset scores ×2.93
  on held-out A, against ×2.80 with the offset — the offset is what
  carries it.
- **Token odds** — within the protocol's category and age band, the
  share of protocols that already trade, shrunk toward the category
  rate (k=8) and then the global rate (416 of 758 trade). Odds range
  0.12–0.86, median 0.44. A Risk Curator under six months old scores
  near 0.12; a Lending protocol over two years old scores near 0.85.
- **Farm verdict** — each plan ends in a verdict: the expected airdrop
  (0.002% of expected value, capped at $500 for one farmer) minus gas
  ($3 + $2 a week + $2 to unwind) minus the hours valued at $25/hour,
  as net dollars per hour. Positive means the farm pays for the hours;
  negative means skip it. **123 of 198 farms are worth the hours.**

## What is ranked, and what is set aside

- **Ranked: 198 rows** — the whole 40-protocol watchlist, plus every
  other rankable pre-token protocol in the snapshot. The watchlist is a
  floor, never a ceiling: the 20 launchable protocols above the floor
  that the list leaves out are ranked too. The top 10 spans 7
  categories.
- **Set aside: 144 pre-token protocols** — 42 exchanges, 91 wrapped /
  staked / bridged products of tokens that already trade, and 11
  versioned pools of another protocol. Ranking them as launches would
  mislead, so the dashboard counts them by reason instead of ranking
  them.
- **Live tokens: 416 protocols** whose token already trades. They are
  the yardstick the fitted model and the odds are computed from, and
  the Ledger tab lists every one of them. All **758** protocols are
  accounted for: 198 ranked + 416 live + 144 set aside, shown on the
  board's integrity strip without opening a tab.

## Farm plans

Each row carries ten steps, built from its own record: the category
picks the core action (lend, add liquidity, bridge, stake, hedge, mint,
deposit into a vault…), the TVL picks the capital tier ($50 / $100 /
$150 / $250), the age picks the holding window (30 / 45 / 60 days), and
step 10 is the costed verdict. Every step names what it costs and how
long it takes. The dashboard rebuilds the same ten steps from the same
record, so the page and the board agree. A protocol is said to record
no token, never that it has none. Claim only from links the protocol
itself publishes, and never pay anyone to claim for you.

## Files

- `main.ts` — entry point: snapshot in, board + dashboard + dossier out.
- `lib/model.ts` — the fitted model, the odds, the board builder, the
  farm plans and the verdicts.
- `vendor/makefun-board.ts` — the kit's dossier library, as shipped.
- `dashboard/index.html`, `dashboard/app.css`, `dashboard/app.js` — the
  static page (no network). `dashboard/data.js` is generated by `main.ts`
  at run time from the same board, so the dossier's text shows the board
  the screenshots show. Dashboard source totals 65,533 bytes, under the
  65,536-byte text cap.
- `screenshots/` — three real renders: the board, a protocol detail view,
  and a watchlist-only filtered view (1440×900 JPEGs).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path to snapshot.json>
```

## Security

The program reads exactly one input file, writes only under the output
directory, makes no network calls, evaluates no dynamic code, reads no
environment secret, and produces byte-identical output on repeated runs.
