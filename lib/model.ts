// Token Radar model (radar-2): the snapshot in, a ranked board out.
//
// What this model claims. Every ranked protocol records no token in the
// snapshot. The board answers one question: if such a protocol issued a token
// tomorrow and the market priced it the way it prices the live-token
// protocols in the same line of business, what would that token be worth?
// The implied value is this entry's own claim, never make.fun's, and it is
// not a prediction that a token will be issued, or when.
//
// How the number is built (all inputs come from the snapshot, nothing is
// looked up and no protocol name is ever special-cased):
//
//   category multiple = the median FDV/TVL ratio of the live-token
//     protocols in the same category (mcap_usd / tvl_usd), when at least
//     three of them report both figures; otherwise the median over every
//     live-token protocol that reports both. Clamped to [0.05, 1.20].
//     The multiple is recomputed from the snapshot on every run, so the
//     model follows the market in the file instead of a frozen guess.
//   base              = tvl_usd x category multiple
//   growth multiplier = 1 + clamp(change_7d, -50, +100) / 100 x 0.6
//     (a protocol growing 10% in a week scores 1.06; one shrinking 10%
//     scores 0.94; an unreported change counts as 0%)
//   age multiplier    = 0.80 + 0.20 x min(age_days, 1095) / 1095
//     (age_days from listed_at to the snapshot's as_of; unknown age
//     counts as 365 days. A longer track record with no token yet is a
//     steadier business, so it earns up to +20%; nothing here says a
//     token is more likely, only that the value at stake is older.)
//   breadth multiplier = 1 + 0.02 x min(chains - 1, 8)
//     (a protocol live on more chains reaches more users; capped at 1.16)
//   implied_value_usd = round(base x growth x age x breadth), at least $1
//
// Which protocols the board ranks. The whole watchlist (40), plus every
// other pre-token protocol below the floor that could plausibly launch:
// it must record no token, must not be an exchange (category CEX), must
// not be a wrapped, staked or bridged product of a token that already
// trades (category Bridge, Canonical Bridge, Liquid Staking, Liquid
// Restaking or Restaked BTC; a name carrying a whole word wrapped, staked
// or staking; a name beginning with an exchange's name; a name ending in
// a version marker), because those are not launches waiting to happen.
// Above the floor the radar defers to the watchlist: a protocol the list
// leaves out up there was left out by the house rule for a reason the
// snapshot does not expose (DefiLlama's parent-protocol record is not one
// of its ten fields), so the radar does not second-guess the list with
// less information. The 164 pre-token protocols set aside this way are
// counted, by reason, in the dashboard's Excluded panel; the 416
// protocols whose token already trades are shown separately, at their
// market values, never mixed into the ranked board.
//
// Farm plans. Each row gets six steps, generated from the protocol's own
// record (category, first chain, TVL tier, age). Steps name a concrete
// action, what it costs and how long it takes. Nothing is claimed about
// a protocol beyond the snapshot: a protocol is said to record no token,
// never that it has none.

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

/** The model's constants, stated in the dashboard's Model panel. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  age_floor: number;
  age_range: number;
  age_days_cap: number;
  unknown_age_days: number;
  breadth_per_chain: number;
  breadth_max_chains: number;
  multiple_floor: number;
  multiple_cap: number;
  min_live_for_category: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  age_floor: 0.8,
  age_range: 0.2,
  age_days_cap: 1095,
  unknown_age_days: 365,
  breadth_per_chain: 0.02,
  breadth_max_chains: 8,
  multiple_floor: 0.05,
  multiple_cap: 1.2,
  min_live_for_category: 3,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the dashboard's Live tab carries, by market cap. */
export const LIVE_ROWS = 24;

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

/**
 * The category multiples, derived from the snapshot's own live-token
 * protocols: for each category with enough live reporters, the median of
 * mcap_usd / tvl_usd; otherwise the global median over all live reporters.
 * Returned with the global fallback so the dashboard can show its working.
 */
export function categoryMultiples(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { byCategory: Map<string, number>; global: number } {
  const live = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const global = clamp(
    median(live.map((p) => p.mcap_usd! / p.tvl_usd)),
    model.multiple_floor,
    model.multiple_cap,
  );
  const byCategory = new Map<string, number>();
  const grouped = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? '(no category)';
    const list = grouped.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    grouped.set(key, list);
  }
  for (const [key, ratios] of grouped) {
    if (ratios.length >= model.min_live_for_category) {
      byCategory.set(key, clamp(median(ratios), model.multiple_floor, model.multiple_cap));
    }
  }
  return { byCategory, global };
}

/** The four multipliers and the implied value one protocol gets under the model. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  multiples: { byCategory: Map<string, number>; global: number },
  model: ModelConstants = MODEL,
): {
  implied: number;
  base: number;
  categoryMultiple: number;
  growthPct: number;
  growthMult: number;
  ageMult: number;
  breadthMult: number;
  age: number | null;
} {
  const key = protocol.category ?? '(no category)';
  const categoryMultiple = multiples.byCategory.get(key) ?? multiples.global;
  const base = protocol.tvl_usd * categoryMultiple;
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = clamp(rawGrowth, model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const age = ageDays(asOf, protocol.listed_at);
  const ageForModel = age ?? model.unknown_age_days;
  const ageMult =
    model.age_floor +
    (Math.min(Math.max(ageForModel, 0), model.age_days_cap) / model.age_days_cap) * model.age_range;
  const breadthMult =
    1 + model.breadth_per_chain * Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max_chains);
  const implied = Math.max(1, Math.round(base * growthMult * ageMult * breadthMult));
  return { implied, base, categoryMultiple, growthPct, growthMult, ageMult, breadthMult, age };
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
  implied_value_usd: number;
  model: {
    category_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    age_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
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

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_multiple: number;
  excluded: { reason: string; count: number }[];
  rows: BoardRow[];
  live: LiveRow[];
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const multiples = categoryMultiples(snapshot, model);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchSet = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols below the watchlist
  // floor, by the same rule. Above the floor the radar defers to the
  // watchlist: a protocol the list leaves out up there was left out by
  // the house rule for a reason the snapshot does not expose (DefiLlama's
  // parent-protocol record is not one of its ten fields), so the radar
  // does not second-guess the list with less information. A chosen
  // protocol stays chosen; nothing is capped by TVL here.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && p.tvl_usd < snapshot.floor_usd && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, multiples, model);
    return { p, v };
  });
  scored.sort(
    (a, b) =>
      b.v.implied - a.v.implied ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  return scored.map((s, i) => ({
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
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      category_multiple: Math.round(s.v.categoryMultiple * 1e4) / 1e4,
      growth_pct: Math.round(s.v.growthPct * 1e4) / 1e4,
      growth_multiplier: Math.round(s.v.growthMult * 1e4) / 1e4,
      age_multiplier: Math.round(s.v.ageMult * 1e4) / 1e4,
      breadth_multiplier: Math.round(s.v.breadthMult * 1e4) / 1e4,
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live tab. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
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
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const multiples = categoryMultiples(snapshot, model);
  const live = liveRows(snapshot);
  const boardSlugs = new Set(board.map((r) => r.slug));
  const excludedCounts = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) && !boardSlugs.has(p.slug)) {
      const reason = exclusionReason(p) ?? 'above the floor, left out by the watchlist';
      excludedCounts.set(reason, (excludedCounts.get(reason) ?? 0) + 1);
    }
  }
  const excluded = [...excludedCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : 1));
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_multiple: Math.round(multiples.global * 1e4) / 1e4,
    excluded,
    rows: board,
    live,
  };
  return { board, radar };
}

// ---------------------------------------------------------------- farm plans

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 25_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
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

/** The weekly repeat action for the category. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return 'top up the supply by a few dollars, repay a little of the borrow, or vote on a proposal';
  if (c.includes('dex') || c.includes('liquidity manager') || c.includes('leveraged farm'))
    return 'rebalance the range, collect the fees, or route one swap through the pool';
  if (c.includes('bridge')) return 'bridge a small amount back or across again';
  if (c.includes('stak') || c.includes('restak')) return 'restake the rewards or add a little more stake';
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options'))
    return 'close and reopen the hedge, or adjust the margin by a few dollars';
  if (c.includes('risk curator') || c.includes('capital allocator') || c.includes('yield aggregator'))
    return 'deposit a few dollars more into the vault or move between its vaults';
  return 'make a deposit, a swap, a borrow or a vote inside the app';
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time.
 * Derived from the protocol's own record (category, chains, TVL, age),
 * never from a hand-written list of names. The dashboard rebuilds the
 * same six steps from the same record, so the page and the board agree.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const v = pick(p.slug);
  const gas = capital >= 150 ? 8 : 4;
  const steps = [
    v === 0
      ? `Set up a fresh wallet that holds only the funds you plan to farm with, and write its seed phrase on paper kept offline. Cost: under $3 of gas for the first transaction. Time: 5 minutes.`
      : `Open a separate wallet just for this farm, fund it with only what you are willing to put to work, and store the seed phrase offline. Cost: under $3 of gas for the first transaction. Time: 5 minutes.`,
    `${actionFor(p, capital, chain)} Cost: $${capital} of capital plus about $${gas} of gas. Time: 15 minutes to set up.`,
    `Do one qualifying action each week, such as to ${weeklyFor(p)}. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Keep the position open for at least ${hold} days, so the activity shows up in more than one snapshot window. Cost: the $${capital} stays in the position. Time: ${hold} days.`,
    `Before you withdraw anything, open the protocol's own points or rewards page from the link it publishes itself, and claim only there. Cost: free to check; never pay anyone to claim for you. Time: 10 minutes.`,
    v === 0
      ? `Keep a farm log with the wallet address, the dates and every transaction hash, so you can repeat the position or unwind it cleanly. Cost: nothing but the log. Time: 5 minutes.`
      : `Write down the wallet, the dates and every transaction hash in a farm log, so the position can be repeated or unwound without guessing. Cost: nothing but the log. Time: 5 minutes.`,
  ];
  return steps.map((s) => {
    let t = s.trim();
    if (t.length > 600) t = `${t.slice(0, 596)}...`;
    return t;
  });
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

/** A compact data.js for the dashboard: rows as arrays, with lookup tables. */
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
    r.tvl_usd,
    r.change_7d,
    r.age_days,
    r.implied_value_usd,
    r.model.category_multiple,
    r.model.growth_multiplier,
    r.model.age_multiplier,
    r.model.breadth_multiplier,
    r.on_watchlist ? 1 : 0,
  ]);
  const live = radar.live.map((r) => [r.slug, r.name, ci(r.category), r.chains.map(chi), r.tvl_usd, r.mcap_usd, r.change_7d]);
  const compact = {
    as_of: radar.as_of,
    floor: radar.floor_usd,
    model: radar.model_version,
    watchlist: radar.watchlist_size,
    board: radar.board_size,
    early: radar.early_size,
    live_n: radar.live_size,
    global_mult: radar.global_multiple,
    excluded: radar.excluded,
    cats,
    chains,
    rows,
    live,
  };
  return `window.RADAR=${JSON.stringify(compact)};\n`;
}
