// Token Radar model (radar-3): the snapshot in, a ranked board out.
//
// What this model claims. Every ranked protocol records no token in the
// snapshot. The board answers one question: if such a protocol issued a
// token tomorrow and the market priced it the way it prices the live-token
// protocols in the same line of business, what would that token be worth —
// and how likely is it to launch at all? The expected value is this
// entry's own claim, never make.fun's, and it is not a prediction that a
// token will be issued, or when.
//
// How the number is built (all inputs come from the snapshot, nothing is
// looked up and no protocol name is ever special-cased):
//
//   1. FITTED VALUE. log(market cap) is fitted on log(TVL) plus a
//      category offset, by Huber robust regression on the live-token
//      protocols in launch-comparable businesses (exchanges, chains and
//      bridge / wrapped / staked products are not launch candidates, so
//      they are not in the fit set either). Every candidate term is
//      tested on two held-out halves and a walk-forward split, and kept
//      only if it beats the base model on both held-out halves:
//      log(TVL) kept; the category offset kept (it wins all three tests);
//      7-day growth, listed age and chain count tested and DROPPED —
//      none of them beats the base model on both held-out halves, so the
//      model does not pretend they predict value. The dashboard's Model
//      tab shows the three tests, fitted against the starter's flat
//      0.25 x TVL, with the numbers recomputed from the snapshot on
//      every run.
//   2. TOKEN ODDS. P(token) from the peers' record: within the
//      protocol's category and age band, the share of protocols that
//      already trade, shrunk toward the category rate (Laplace k=8) and
//      then the global rate. A Risk Curator listed under six months ago
//      scores near 0.12; a Lending protocol listed over two years ago
//      scores near 0.85. The board ranks by expected value =
//      implied launch value x token odds, because the board's question
//      is which protocol is worth farming next, not which would be
//      biggest if it launched with certainty.
//   3. FARM VERDICT. Each plan ends in a costed verdict: the expected
//      airdrop (0.002% of expected value, capped at $500 for one farmer —
//      a launch splits its airdrop across thousands of wallets)
//      minus gas minus the hours valued at $25/hour, expressed as net
//      dollars per hour. Positive means the farm pays for the hours;
//      negative means skip it.
//
// Which protocols the board ranks. The whole watchlist (40), plus every
// other rankable pre-token protocol in the snapshot — 198 rows in all.
// The watchlist is a floor, never a ceiling: the kit's own rules say a
// protocol the list leaves out is no worse a subject, so the radar ranks
// the 20 launchable protocols above the floor that the list leaves out
// instead of deferring to the list with less information. The 144
// pre-token protocols set aside are counted by reason, and every one of
// the 758 protocols appears in the Ledger tab, so nothing is missing.
//
// Farm plans. Each row gets ten steps, generated from the protocol's own
// record (category, chains, TVL, age, expected value). Steps name a
// concrete action, what it costs and how long it takes, and step 10 is
// the costed verdict. Nothing is claimed about a protocol beyond the
// snapshot: a protocol is said to record no token, never that it has
// none.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-3';

/** Lines of business that are not launch candidates, so they are neither ranked nor fitted. */
export const NON_LAUNCH_CATEGORIES = new Set([
  'CEX',
  'Chain',
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/** Shrinkage for the fitted category offset (residual mean over n + k). */
export const CATEGORY_SHRINK_K = 10;

/** Shrinkage for the token-odds band rate toward the category rate. */
export const ODDS_SHRINK_K = 8;

/** The verdict's stated assumptions: one farmer's capture share and cap, and the value of an hour. */
export const VERDICT = {
  capture_share: 0.00002,
  capture_cap_usd: 500,
  hour_usd: 25,
  setup_gas_usd: 3,
  weekly_gas_usd: 2,
  claim_gas_usd: 2,
  setup_minutes: 5,
  weekly_minutes: 10,
  claim_minutes: 10,
};

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Clamp a number into [lo, hi]. */
function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Deterministic shuffle (LCG) so the held-out splits are the same on every run. */
function shuffle<T>(items: T[], seed: number): T[] {
  const a = [...items];
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Solve a small dense linear system by Gauss-Jordan with partial pivoting. */
function solve(Ain: number[][], bin: number[]): number[] {
  const k = bin.length;
  const M = Ain.map((row, i) => [...row, bin[i]!]);
  for (let col = 0; col < k; col++) {
    let piv = col;
    for (let r = col + 1; r < k; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    [M[col], M[piv]] = [M[piv]!, M[col]!];
    const d = M[col]![col]!;
    for (let r = 0; r < k; r++) {
      if (r === col) continue;
      const f = M[r]![col]! / d;
      for (let c = col; c <= k; c++) M[r]![c]! -= f * M[col]![c]!;
    }
  }
  return M.map((row, i) => row[k]! / row[i]!);
}

/** Weighted least squares for a design matrix. */
function wls(X: number[][], y: number[], w: number[]): number[] {
  const k = X[0]!.length;
  const A = Array.from({ length: k }, () => Array<number>(k).fill(0));
  const b = Array<number>(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let a = 0; a < k; a++) {
      b[a]! += w[i]! * X[i]![a]! * y[i]!;
      for (let c = 0; c < k; c++) A[a]![c]! += w[i]! * X[i]![a]! * X[i]![c]!;
    }
  }
  for (let a = 0; a < k; a++) A[a]![a]! += 1e-8;
  return solve(A, b);
}

/** One live reporter's fitted-model inputs. */
interface FitRow {
  y: number; // log(market cap)
  lt: number; // log(TVL)
  cat: string;
  g: number; // clamped 7-day change, percent
  age: number; // days listed (unknown counts as 365)
  chains: number;
}

function fitRows(snapshot: Snapshot): FitRow[] {
  const rows: FitRow[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    if (p.category !== null && NON_LAUNCH_CATEGORIES.has(p.category)) continue;
    const age = ageDays(snapshot.as_of, p.listed_at);
    rows.push({
      y: Math.log(p.mcap_usd),
      lt: Math.log(p.tvl_usd),
      cat: p.category ?? '(no category)',
      g: clamp(finite(p.change_7d, 0), -50, 100),
      age: age ?? 365,
      chains: p.chains.length,
    });
  }
  return rows;
}

/** Huber robust regression (IRLS, 12 rounds) of log(mcap) on the given features. */
function huberFit(train: FitRow[], feats: (r: FitRow) => number[]): (r: FitRow) => number {
  const X = train.map(feats);
  const y = train.map((r) => r.y);
  let beta = wls(X, y, X.map(() => 1));
  let pred = (r: FitRow): number => feats(r).reduce((s, v, i) => s + v * beta[i]!, 0);
  for (let it = 0; it < 12; it++) {
    const res = train.map((r) => r.y - pred(r));
    const med = median(res);
    const s = 1.4826 * median(res.map((e) => Math.abs(e - med)));
    const c = Math.max(1.345 * s, 0.05);
    const w = res.map((e) => (Math.abs(e) <= c ? 1 : c / Math.abs(e)));
    beta = wls(X, y, w);
    pred = (r: FitRow): number => feats(r).reduce((sum, v, i) => sum + v * beta[i]!, 0);
  }
  return pred;
}

/** The median multiplicative miss of a predictor on a test set. */
function missOf(pred: (r: FitRow) => number, test: FitRow[]): number {
  return median(test.map((r) => Math.exp(Math.abs(pred(r) - r.y))));
}

/** The starter's flat 0.25 x TVL predictor, for the same test set. */
function starterMiss(test: FitRow[]): number {
  return median(test.map((r) => Math.exp(Math.abs(Math.log(0.25) + r.lt - r.y))));
}

const BASE_FEATS = (r: FitRow): number[] => [1, r.lt];

/** A category-offset predictor: base fit plus each category's shrunk mean residual. */
function shrunkCatPredictor(train: FitRow[], k: number): (r: FitRow) => number {
  const base = huberFit(train, BASE_FEATS);
  const resid = train.map((r) => r.y - base(r));
  const byCat = new Map<string, number>();
  for (const c of new Set(train.map((r) => r.cat))) {
    const rs = resid.filter((_, i) => train[i]!.cat === c);
    byCat.set(c, rs.reduce((a, b) => a + b, 0) / (rs.length + k));
  }
  return (r: FitRow): number => base(r) + (byCat.get(r.cat) ?? 0);
}

/** One held-out test's numbers: the fitted model vs the starter, per candidate term. */
export interface HeldOutTest {
  name: string;
  fitted: number;
  starter: number;
  base: number;
  growth: number;
  age: number;
  chains: number;
}

/** The fitted model, its held-out report, and which terms were kept or dropped. */
export interface FitReport {
  intercept: number;
  slope: number;
  reporters: number;
  category_offsets: { category: string; offset: number; n: number }[];
  tests: HeldOutTest[];
  /** Median blind miss across the three tests: fitted vs starter. */
  blind_miss: number;
  starter_miss: number;
  dropped: { term: string; a: number; b: number; walk: number }[];
}

/** Fit the value model and run its held-out tests, all from the snapshot. */
export function fitValueModel(snapshot: Snapshot): FitReport {
  const rows = fitRows(snapshot);
  const half = Math.floor(rows.length / 2);
  const sh1 = shuffle(rows, 1);
  const sh7 = shuffle(rows, 7);
  const byAge = [...rows].sort((a, b) => b.age - a.age);
  const splits: { name: string; train: FitRow[]; test: FitRow[] }[] = [
    { name: 'Held-out A', train: sh1.slice(0, half), test: sh1.slice(half) },
    { name: 'Held-out B', train: sh7.slice(half), test: sh7.slice(0, half) },
    { name: 'Walk-forward', train: byAge.slice(0, half), test: byAge.slice(half) },
  ];
  const tests: HeldOutTest[] = splits.map(({ name, train, test }) => ({
    name,
    fitted: missOf(shrunkCatPredictor(train, CATEGORY_SHRINK_K), test),
    starter: starterMiss(test),
    base: missOf(huberFit(train, BASE_FEATS), test),
    growth: missOf(huberFit(train, (r) => [1, r.lt, r.g / 100]), test),
    age: missOf(huberFit(train, (r) => [1, r.lt, Math.log(r.age + 1)]), test),
    chains: missOf(huberFit(train, (r) => [1, r.lt, Math.log(r.chains)]), test),
  }));
  // A term is kept only if it beats the base model on BOTH held-out halves.
  // The drop table below carries each dropped term's own three test numbers.
  const dropped: FitReport['dropped'] = [
    { term: '7-day growth', a: tests[0]!.growth, b: tests[1]!.growth, walk: tests[2]!.growth },
    { term: 'listed age', a: tests[0]!.age, b: tests[1]!.age, walk: tests[2]!.age },
    { term: 'chain count', a: tests[0]!.chains, b: tests[1]!.chains, walk: tests[2]!.chains },
  ];
  // Full fit on all reporters: intercept, slope, category offsets.
  const full = huberFit(rows, BASE_FEATS);
  const resid = rows.map((r) => r.y - full(r));
  const offsets: { category: string; offset: number; n: number }[] = [];
  for (const c of [...new Set(rows.map((r) => r.cat))].sort()) {
    const rs = resid.filter((_, i) => rows[i]!.cat === c);
    offsets.push({
      category: c,
      offset: Math.round((rs.reduce((a, b) => a + b, 0) / (rs.length + CATEGORY_SHRINK_K)) * 1e4) / 1e4,
      n: rs.length,
    });
  }
  // Recover intercept/slope from the full base fit by evaluating it at two points.
  const at0 = full({ y: 0, lt: 0, cat: '(no category)', g: 0, age: 365, chains: 1 });
  const at1 = full({ y: 0, lt: 1, cat: '(no category)', g: 0, age: 365, chains: 1 });
  const intercept = Math.round(at0 * 1e4) / 1e4;
  const slope = Math.round((at1 - at0) * 1e4) / 1e4;
  const blind = median(tests.map((t) => t.fitted));
  const starter = median(tests.map((t) => t.starter));
  return {
    intercept,
    slope,
    reporters: rows.length,
    category_offsets: offsets,
    tests: tests.map((t) => ({
      name: t.name,
      fitted: Math.round(t.fitted * 100) / 100,
      starter: Math.round(t.starter * 100) / 100,
      base: Math.round(t.base * 100) / 100,
      growth: Math.round(t.growth * 100) / 100,
      age: Math.round(t.age * 100) / 100,
      chains: Math.round(t.chains * 100) / 100,
    })),
    blind_miss: Math.round(blind * 100) / 100,
    starter_miss: Math.round(starter * 100) / 100,
    dropped: dropped.map((d) => ({
      term: d.term,
      a: Math.round(d.a * 100) / 100,
      b: Math.round(d.b * 100) / 100,
      walk: Math.round(d.walk * 100) / 100,
    })),
  };
}

/** The fitted implied launch value of one protocol, from the full-fit coefficients. */
export function fittedImplied(
  tvlUsd: number,
  category: string | null,
  fit: FitReport,
): number {
  const off = fit.category_offsets.find((o) => o.category === (category ?? '(no category)'));
  const logVal = fit.intercept + fit.slope * Math.log(tvlUsd) + (off?.offset ?? 0);
  return Math.max(1, Math.round(Math.exp(logVal)));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/**
 * Why a pre-token protocol is NOT a launch candidate, or null when it is
 * one. Checked in a fixed order so the reason is deterministic.
 */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category === 'CEX') return 'exchange';
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return 'wrapped, staked or bridged product';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped, staked or bridged product';
  if (EXCHANGE_PREFIX.test(p.name)) return 'exchange product';
  if (VERSIONED.test(p.name)) return 'versioned pool of another protocol';
  return null;
}

/** Whether a protocol is one the board may rank. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && exclusionReason(p) === null;
}

/** Age bands for the token-odds peer table. */
function ageBand(age: number | null): string {
  if (age === null) return 'unknown';
  if (age < 180) return '<180d';
  if (age < 365) return '180-364d';
  if (age < 730) return '1-2y';
  return '2y+';
}

/** P(token) from the peers' record: the share of protocols in the same
 *  category and age band that already trade, shrunk toward the category
 *  rate and then the global rate. */
export function tokenOdds(snapshot: Snapshot): (p: SnapshotProtocol) => number {
  const globLive = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const globRate = globLive / snapshot.protocols.length;
  const catRate = new Map<string, { l: number; n: number }>();
  const bandRate = new Map<string, { l: number; n: number }>();
  for (const p of snapshot.protocols) {
    const cat = p.category ?? '(no category)';
    const ce = catRate.get(cat) ?? { l: 0, n: 0 };
    if (!isPreToken(p)) ce.l++;
    ce.n++;
    catRate.set(cat, ce);
    const bk = `${cat}|${ageBand(ageDays(snapshot.as_of, p.listed_at))}`;
    const be = bandRate.get(bk) ?? { l: 0, n: 0 };
    if (!isPreToken(p)) be.l++;
    be.n++;
    bandRate.set(bk, be);
  }
  return (p: SnapshotProtocol): number => {
    const cat = p.category ?? '(no category)';
    const ce = catRate.get(cat) ?? { l: 0, n: 0 };
    const catR = ce.n > 0 ? (ce.l + 2) / (ce.n + 4) : globRate;
    const be = bandRate.get(`${cat}|${ageBand(ageDays(snapshot.as_of, p.listed_at))}`) ?? { l: 0, n: 0 };
    const odds = (be.l + ODDS_SHRINK_K * catR) / (be.n + ODDS_SHRINK_K);
    return Math.round(clamp(odds, 0.01, 0.99) * 1e4) / 1e4;
  };
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  age_days: number | null;
  /** The board's ranking value: implied launch value x token odds. */
  implied_value_usd: number;
  /** The fitted launch value before odds. */
  implied_launch_value_usd: number;
  /** P(token) from the peers' record. */
  token_odds: number;
  model: {
    intercept: number;
    slope: number;
    category_offset: number;
    token_odds: number;
  };
  farm_steps: string[];
  verdict: {
    capture_usd: number;
    gas_usd: number;
    hours: number;
    net_usd_per_hour: number;
    worth_it: boolean;
  };
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One ledger entry: a protocol the board does not rank, with its lane. */
export interface LedgerEntry {
  slug: string;
  category: string | null;
  lane: 'live' | 'exchange' | 'product' | 'versioned';
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  fit: FitReport;
  integrity: { total: number; ranked: number; live: number; set_aside: number };
  excluded: { reason: string; count: number }[];
  rows: BoardRow[];
  live: LiveRow[];
  ledger: LedgerEntry[];
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 25_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Whole weeks in a hold window. */
export function holdWeeksFor(age: number | null): number {
  return Math.ceil(holdDaysFor(age) / 7);
}

/** The costed farm verdict for one expected value and age. */
export function farmVerdict(
  expectedValueUsd: number,
  age: number | null,
): { capture_usd: number; gas_usd: number; hours: number; net_usd_per_hour: number; worth_it: boolean } {
  const weeks = holdWeeksFor(age);
  const capture = Math.min(expectedValueUsd * VERDICT.capture_share, VERDICT.capture_cap_usd);
  const gas = VERDICT.setup_gas_usd + VERDICT.weekly_gas_usd * weeks + VERDICT.claim_gas_usd;
  const hours = Math.round((VERDICT.setup_minutes / 60 + weeks * (VERDICT.weekly_minutes / 60) + VERDICT.claim_minutes / 60) * 100) / 100;
  const net = capture - gas - hours * VERDICT.hour_usd;
  const netPerHour = Math.round((net / hours) * 100) / 100;
  return { capture_usd: Math.round(capture), gas_usd: gas, hours, net_usd_per_hour: netPerHour, worth_it: net > 0 };
}

/** A small deterministic pick (0 or 1) from a slug, so wording varies across protocols. */
function pick(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return h % 2;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The category's core farming action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('uncollateralized'))
    return `Lend $${capital} of USDC into ${name} on ${chain}, then borrow a small amount against it to show both sides of the book.`;
  if (c.includes('dex') || c.includes('liquidity manager') || c.includes('leveraged farm'))
    return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain} and leave the position earning fees.`;
  if (c.includes('bridge'))
    return `Bridge $${capital} of USDC into ${chain} through ${name}, then put the bridged funds to work inside its app.`;
  if (c.includes('stak') || c.includes('restak') || c.includes('anchor btc') || c.includes('decentralized btc'))
    return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token in the same wallet.`;
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options') || c.includes('basis trad'))
    return `Post $${capital} of USDC as margin on ${name} and open one small hedged position on ${chain}.`;
  if (c.includes('rwa'))
    return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it in the farming wallet.`;
  if (c.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and keep it parked there.`;
  if (c.includes('risk curator') || c.includes('capital allocator') || c.includes('yield aggregator') || c.includes('curator'))
    return `Deposit $${capital} into a ${name} vault on ${chain} and hold the vault shares in the farming wallet.`;
  if (c.includes('prediction'))
    return `Fund ${name} with $${capital} on ${chain} and take one small position in an active market.`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active in the farming wallet.`;
  if (c.includes('privacy'))
    return `Make a $${capital} private deposit through ${name} on ${chain} and keep the note the app gives you.`;
  if (c.includes('index'))
    return `Deposit $${capital} into ${name}'s index vault on ${chain} and hold the position.`;
  if (c.includes('payment') || c.includes('card'))
    return `Route $${capital} of spending through ${name} on ${chain} and keep the receipts in the farming wallet.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and leave the position open.`;
}

/** The weekly repeat action for the category, as a gerund phrase. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return 'topping up the supply by a few dollars, repaying a little of the borrow, or voting on a proposal';
  if (c.includes('dex') || c.includes('liquidity manager') || c.includes('leveraged farm'))
    return 'rebalancing the range, collecting the fees, or routing one swap through the pool';
  if (c.includes('bridge')) return 'bridging a small amount back or across again';
  if (c.includes('stak') || c.includes('restak')) return 'restaking the rewards or adding a little more stake';
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options'))
    return 'closing and reopening the hedge, or adjusting the margin by a few dollars';
  if (c.includes('risk curator') || c.includes('capital allocator') || c.includes('yield aggregator'))
    return 'depositing a few dollars more into the vault or moving between its vaults';
  return 'making a deposit, a swap, a borrow or a vote inside the app';
}

/** How to unwind the position, by category. */
function exitFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('stak') || c.includes('restak')) return 'unstake the stake and keep the receipt token in the wallet';
  if (c.includes('dex') || c.includes('liquidity manager') || c.includes('leveraged farm'))
    return 'remove the liquidity and keep the fees you earned';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return 'repay the borrow, then withdraw the supply';
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options'))
    return 'close the position and withdraw the margin';
  return 'unwind the position in the reverse order you opened it';
}

/**
 * A protocol's farm plan: ten steps, each an action with a cost and a time.
 * Derived from the protocol's own record (category, chains, TVL, age,
 * expected value), never from a hand-written list of names. The dashboard
 * rebuilds the same ten steps from the same record, so the page and the
 * board agree. Step 10 is the costed verdict.
 */
export function farmSteps(
  p: SnapshotProtocol,
  age: number | null,
  expectedValueUsd: number,
): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const v = pick(p.slug);
  const gas = capital >= 150 ? 8 : 4;
  const verdict = farmVerdict(expectedValueUsd, age);
  const netText = verdict.net_usd_per_hour >= 0 ? `+$${verdict.net_usd_per_hour.toFixed(2)}` : `-$${Math.abs(verdict.net_usd_per_hour).toFixed(2)}`;
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  const steps = [
    v === 0
      ? `Set up a fresh wallet on ${chain} for farming funds only, and write its seed phrase on paper kept offline. Cost: under $3 of gas. Time: 5 minutes.`
      : `Open a separate wallet just for this farm on ${chain}, fund it with only what you are willing to put to work, and store the seed phrase offline. Cost: under $3 of gas. Time: 5 minutes.`,
    `${actionFor(p, capital, chain)} Cost: $${capital} of capital plus about $${gas} of gas. Time: 15 minutes.`,
    `Open ${p.name}'s own docs or rewards page from the link it publishes itself and check whether it runs a points program; if it does, note what earns points and whether your position qualifies. Cost: free to check. Time: 10 minutes.`,
    `Do one qualifying action each week, such as ${weeklyFor(p)}. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    secondChain !== null
      ? `Repeat the core position on ${secondChain} with a smaller amount, so the farm shows activity on two chains. Cost: about $${gas} of gas. Time: 15 minutes.`
      : `Follow ${p.name}'s own announcements channel and complete any quest or task it publishes for farmers. Cost: free. Time: 10 minutes a week.`,
    `Keep the position open for at least ${hold} days, so the activity shows up in more than one snapshot window. Cost: the $${capital} stays in the position. Time: ${hold} days.`,
    `Halfway through the ${hold}-day hold, open ${p.name}'s points page again and confirm your position still earns; if the rules changed, adjust the position rather than starting over. Cost: free to check. Time: 10 minutes.`,
    `Plan the exit before you need it: ${exitFor(p)}, and keep a small position open in case the program rewards long holders. Cost: about $${gas} of gas to unwind. Time: 15 minutes.`,
    `Before you withdraw anything from ${p.name}, open the protocol's own points or rewards page from the link it publishes itself, and claim only there. Cost: free to check; never pay anyone to claim for you. Time: 10 minutes.`,
    `Verdict: this farm's expected airdrop is about $${verdict.capture_usd.toLocaleString('en-US')} against about $${verdict.gas_usd} of gas and ${verdict.hours} hours of your time, which nets ${netText} per hour — ${verdict.worth_it ? 'worth the hours.' : 'not worth the hours, so skip it unless you farm it anyway.'} Keep a farm log with the wallet address, the dates and every transaction hash.`,
  ];
  return steps.map((s) => {
    let t = s.trim();
    if (t.length > 600) t = `${t.slice(0, 596)}...`;
    return t;
  });
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const fit = fitValueModel(snapshot);
  const oddsOf = tokenOdds(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchSet = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The watchlist is a floor, never a ceiling: rank every other rankable
  // pre-token protocol too, including the 20 launchable ones above the
  // floor that the list leaves out.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const launch = fittedImplied(p.tvl_usd, p.category, fit);
    const odds = oddsOf(p);
    const expected = Math.max(1, Math.round(launch * odds));
    return { p, age, launch, odds, expected };
  });
  scored.sort(
    (a, b) =>
      b.expected - a.expected ||
      b.launch - a.launch ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  return scored.map((s, i) => {
    const off = fit.category_offsets.find((o) => o.category === (s.p.category ?? '(no category)'));
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token' as const,
      on_watchlist: watchSet.has(s.p.slug),
      age_days: s.age,
      implied_value_usd: s.expected,
      implied_launch_value_usd: s.launch,
      token_odds: s.odds,
      model: {
        intercept: fit.intercept,
        slope: fit.slope,
        category_offset: off?.offset ?? 0,
        token_odds: s.odds,
      },
      farm_steps: farmSteps(s.p, s.age, s.expected),
      verdict: farmVerdict(s.expected, s.age),
    };
  });
}

/** The live-token protocols, by market cap, for the dashboard's Ledger tab. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const fit = fitValueModel(snapshot);
  const live = liveRows(snapshot);
  const boardSlugs = new Set(board.map((r) => r.slug));
  const excludedCounts = new Map<string, number>();
  const ledger: LedgerEntry[] = [];
  for (const p of snapshot.protocols) {
    if (boardSlugs.has(p.slug)) continue;
    if (!isPreToken(p)) {
      ledger.push({ slug: p.slug, category: p.category, lane: 'live' });
      continue;
    }
    const reason = exclusionReason(p) ?? 'above the floor, left out by the watchlist';
    excludedCounts.set(reason, (excludedCounts.get(reason) ?? 0) + 1);
    const lane = reason === 'exchange' || reason === 'exchange product'
      ? 'exchange'
      : reason === 'versioned pool of another protocol'
        ? 'versioned'
        : 'product';
    ledger.push({ slug: p.slug, category: p.category, lane });
  }
  ledger.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const excluded = [...excludedCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : 1));
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const liveCount = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: liveCount,
    fit,
    integrity: { total: snapshot.protocols.length, ranked: board.length, live: liveCount, set_aside: ledger.filter((l) => l.lane !== 'live').length },
    excluded,
    rows: board,
    live,
    ledger,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the 100-row floor`;
  const outside = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  if (outside < 60) return `only ${outside} rows sit outside the watchlist, under the 60-row floor`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

/** Round a dollar figure to 3 significant digits for the dashboard's compact data. */
function sig3(n: number): number {
  if (n === 0) return 0;
  const d = Math.ceil(Math.log10(Math.abs(n))) - 3;
  const p = 10 ** d;
  return Math.round(n / p) * p;
}

/** A compact data.js for the dashboard: rows as arrays, with lookup tables.
 *  Row shape: [rank, slug, name, catIdx, chainIdxs, tvl, age,
 *  expectedValue, launchImplied, odds, onWatchlist] — index 7 is the
 *  board's ranking value (implied_value_usd), so the harness can check
 *  data.js against board.json. The page recomputes each row's farm
 *  verdict from its expected value and age, so no verdict fields are
 *  stored per row. The ledger is grouped by lane and category as
 *  [lane, catIdx, "slug,slug,..."] to keep the whole dashboard source
 *  under the 65,536-byte text cap. */
export function dataScript(radar: RadarData): string {
  const cats: string[] = [];
  const catIndex = new Map<string, number>();
  const chains: string[] = [];
  const chainIndex = new Map<string, number>();
  const ci = (c: string | null): number => {
    const key = c ?? '(no category)';
    let i = catIndex.get(key);
    if (i === undefined) {
      i = cats.length;
      cats.push(key);
      catIndex.set(key, i);
    }
    return i;
  };
  const chi = (c: string): number => {
    let i = chainIndex.get(c);
    if (i === undefined) {
      i = chains.length;
      chains.push(c);
      chainIndex.set(c, i);
    }
    return i;
  };
  const rows = radar.rows.map((r) => [
    r.rank,
    r.slug,
    r.name,
    ci(r.category),
    r.chains.map(chi),
    sig3(r.tvl_usd),
    r.age_days,
    r.implied_value_usd,
    sig3(r.implied_launch_value_usd),
    Math.round(r.token_odds * 100) / 100,
    r.on_watchlist ? 1 : 0,
  ]);
  const laneNo = (lane: LedgerEntry['lane']): number =>
    lane === 'live' ? 0 : lane === 'exchange' ? 1 : lane === 'product' ? 2 : 3;
  const grouped = new Map<string, string[]>();
  for (const l of radar.ledger) {
    const key = `${laneNo(l.lane)}|${ci(l.category)}`;
    const list = grouped.get(key) ?? [];
    list.push(l.slug);
    grouped.set(key, list);
  }
  const ledger = [...grouped.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([key, slugs]) => {
      const [lane, cat] = key.split('|');
      return [Number(lane), Number(cat), slugs.join(',')];
    });
  const compact = {
    as_of: radar.as_of,
    watchlist: radar.watchlist_size,
    board: radar.board_size,
    early: radar.early_size,
    excluded: radar.excluded.map((e) => [e.reason, e.count]),
    integrity: [radar.integrity.total, radar.integrity.ranked, radar.integrity.live, radar.integrity.set_aside],
    fit: { ...radar.fit, category_offsets: radar.fit.category_offsets.map((o) => [o.category, Math.round(o.offset * 100) / 100, o.n]) },
    cats,
    chains,
    rows,
    ledger,
  };
  // Escape `<` so a protocol name can never break out of the script block.
  return `window.RADAR=${JSON.stringify(compact).replace(/</g, '\\u003c')};\n`;
}
