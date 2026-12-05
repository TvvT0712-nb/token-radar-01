[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/TvvT0712-nb/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/TvvT0712-nb/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar — model radar-7

Which pre-token protocol is worth farming next, and what do I do about it?

`main.ts` (Node 22, standard library only) reads the sealed DefiLlama
snapshot at `/input/snapshot.json` and writes a ranked board, a static
dashboard, three screenshots and a dossier to `/output`. The run is fully
deterministic: the same snapshot bytes always produce the same output bytes.
No network, no environment secrets, no clock reads.

## The model (radar-7)

Every ranked protocol records no token in the snapshot. The board answers:
if it issued a token tomorrow and the market priced it the way it prices
the live-token protocols in the same line of business, what would that
token be worth — and how likely is it to issue one at all? The implied
value and the odds are this entry's own claims, never make.fun's, and
neither is a prediction that a token will be issued, or when.

```
ln(market cap) = 9.80 + 0.38 × ln(TVL) − 0.30 × ln(chains)
expected value = implied launch value × token odds
```

- **Fitted launch value** — a Huber robust regression (IRLS, 12 rounds)
  of ln(market cap) on ln(TVL) and ln(chain count), fitted on all 93
  live-token protocols in launch-comparable businesses (exchanges,
  chains and bridge / wrapped / staked products are not launch
  candidates, so they are not in the fit set). The value model never
  uses age. The 23 undated reporters are training data only,
  down-weighted to 0.25: they anchor the size curve at the high end
  without letting their legacy multiples (0.0–19×) dominate the fit —
  the down-weight fixes both held-out halves (A ×1.93, B ×2.80) while
  leave-one-out stays ahead of the base (×2.63 against ×3.09). No
  held-out test ever scores them — their multiples do not represent a
  new launch, so the tests run on the dated 70.
  Every candidate term was tested on leave-one-out, two held-out halves
  and a walk-forward split, and kept only if it beat the base model on
  leave-one-out AND walk-forward. Log chain count survived (LOO ×2.63
  vs ×3.09, WF ×2.28 vs ×2.41); the category offset, 7-day growth and
  listed age did not, so the model drops them instead of pretending
  they predict value. A permuted-growth control loses to the fitted
  model on every test, and real growth is worse than the control on
  leave-one-out — growth is noise, not signal.
- **Held-out error** — median multiplicative miss on protocols the model
  never saw: held-out A ×1.93, held-out B ×2.80, walk-forward ×2.28,
  leave-one-out ×2.63. Blind miss **×2.28** against the starter's flat
  0.25 × TVL at **×4.23**. The chain-count term beats the base on B,
  walk-forward and leave-one-out and on the median across 10 random
  halves (×2.43 vs ×2.82); it loses A by 0.05 (×1.93 vs ×1.88) and is
  kept on the stable tests — leave-one-out uses all 70 dated reporters,
  walk-forward is the forward test — not on a single 35-row half.
- **Token odds** — the age profile (share of dated protocols of each
  age that already trade: 0.264 under 180 days, 0.397 at 180–364 days,
  0.383 at 1–2 years, 0.547 at 2–3 years, 0.791 over 3 years) plus a
  category offset (k=20) and a family offset (k=4), both shrunk toward
  zero, then the hazard transform:
  a protocol with no token at age a has odds (F(max) − F(a)) / (1 −
  F(a)) of recording one by the oldest cohort's age. Validated
  held-out: Brier 0.185 leave-one-out and 0.212 walk-forward, against
  the base rate's 0.251 and 0.321. A permuted-category control scores
  0.219 / 0.230, so the category term is signal, not noise.
- **Farm verdict** — each plan ends in a verdict: the farm puts in
  min($10,000, 0.02% of the protocol's TVL) for 12 weeks; the modelled
  drop is expected value × 7% × deposit / TVL; gas is $1 to move funds
  in plus 17 transactions on the protocol's cheapest chain; hands-on
  time is 3.42 hours on two chains and 3.33 on one — exactly what the
  ten steps name. FARM when the net beats the same deposit in a 4%
  T-bill over the 12 weeks AND nets more than $25 an hour, MARGINAL
  when the net is positive but fails a hurdle, SKIP when the net is
  negative. **45 of 198 farms are FARM.**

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
deposit into a vault…), the deposit is min($10,000, 0.02% of TVL), the
hold is 84 days for every row, and step 10 is the costed verdict. Every
step names what it costs and how long it takes, and the verdict charges
exactly what the ten steps name (3.42 hours on two chains, 3.33 on
one). The dashboard rebuilds the same ten steps from the same record,
so the page and the board agree. A protocol is said to record no token,
never that it has none. Claim only from links the protocol itself
publishes, and never pay anyone to claim for you.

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
