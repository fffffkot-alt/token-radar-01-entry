// Token Radar: a comparables model for pre-token protocols.
//
// The board ranks protocols that record no token by an implied value: what a
// token would be worth if the protocol issued one today and the market priced
// it the way it prices the tokens of similar protocols that already trade.
// Nothing here is a prediction that a token comes, or when; the snapshot
// carries no such signal, and the model never claims one.
//
//   ratio(cat)   = shrunk median mcap/TVL of live-token protocols in the
//                  same category, pulled toward the all-category median
//                  (shrinkage k = 10 live protocols; capped to [0.02, 0.50])
//   base         = tvl_usd x ratio(cat)
//   growth       = 1 + clamp(change_7d, -50, 100) / 100 x 0.40
//   seasoned     = 0.75 + 0.25 x min(age_days, 1095) / 1095
//                  (age unknown: 0.85; a long no-token run is a proven
//                  product, not a discount)
//   breadth      = 1 + 0.04 x min(chains - 1, 10)
//   implied      = round(base x growth x seasoned x breadth)
//
// No protocol name is ever special-cased. The same function scores every
// row, so a curator, a DEX and a stablecoin issuer are all priced by the
// same rule and differ only through their own snapshot figures.
//
// The board covers the snapshot's whole watchlist (the floor) and every
// other rankable pre-token protocol: pre-token, and not a centralised
// exchange, a bridge, a liquid-staking or restaking wrapper, a versioned
// pool, or a product whose name says wrapped, staked or staking, or that
// starts with an exchange's name. Those are products of tokens that
// already trade, so they are not launches to find.

/** One protocol record, exactly the ten fields the sealed snapshot carries. */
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

/** The sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's tunable constants, stated on the dashboard. */
export interface ModelConstants {
  shrink_k: number;
  ratio_floor: number;
  ratio_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  season_floor: number;
  season_days: number;
  unknown_age_factor: number;
  chain_step: number;
  chain_max: number;
}

export const MODEL: ModelConstants = {
  shrink_k: 10,
  ratio_floor: 0.02,
  ratio_cap: 0.5,
  growth_weight: 0.4,
  growth_floor: -50,
  growth_cap: 100,
  season_floor: 0.75,
  season_days: 1095,
  unknown_age_factor: 0.85,
  chain_step: 0.04,
  chain_max: 10,
};

export const MODEL_VERSION = 'radar-comps-1';

/** How many live-token protocols the dashboard's "already trades" view shows. */
export const LIVE_ROWS = 24;

/** One board row: the ranked claim plus everything the dashboard shows. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  token_status: 'pre-token';
  implied_value_usd: number;
  model: {
    comparable_ratio: number;
    comparable_n: number;
    growth_multiplier: number;
    season_multiplier: number;
    breadth_multiplier: number;
  };
  farm_steps: string[];
}

/** A live-token protocol: the market's own value, shown apart, never ranked. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The dashboard's compact row: the board plus the farm plan. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  comparable_ratio: number;
  comparable_n: number;
  growth_multiplier: number;
  season_multiplier: number;
  breadth_multiplier: number;
  farm_steps: string[];
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  watchlist: string[];
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when unknown. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether the record carries no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_START = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;
/** Categories that are a product of a token that already trades, not a launch. */
const PRODUCT_CATEGORIES = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/**
 * Whether a pre-token protocol is a launch the radar can rank: it records no
 * token and is not a centralised exchange, a bridge, a staking wrapper, a
 * versioned pool of another protocol, or a wrapped/staked product.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED_NAME.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_START.test(p.name)) return false;
  return true;
}

/** The median of a sorted list of numbers. */
function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  return n % 2 === 1 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2;
}

/**
 * The comparables table: for each category, the median mcap/TVL of the
 * live-token protocols in it, shrunk toward the all-category median. A
 * category with one live protocol barely moves the ratio; a category with
 * none falls back to the market-wide median.
 */
export interface Comparables {
  overall: number;
  byCategory: Map<string, { ratio: number; n: number }>;
}

export function buildComparables(snapshot: Snapshot, model: ModelConstants): Comparables {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.tvl_usd > 0 && (p.mcap_usd ?? 0) > 0);
  const all = live.map((p) => p.mcap_usd! / p.tvl_usd).sort((a, b) => a - b);
  const overall = median(all);
  const byCategory = new Map<string, { ratio: number; n: number }>();
  const cats = new Set(live.map((p) => p.category ?? 'Uncategorised'));
  for (const cat of cats) {
    const ratios = live
      .filter((p) => (p.category ?? 'Uncategorised') === cat)
      .map((p) => p.mcap_usd! / p.tvl_usd)
      .sort((a, b) => a - b);
    const n = ratios.length;
    const shrunk = (n * median(ratios) + model.shrink_k * overall) / (n + model.shrink_k);
    byCategory.set(cat, { ratio: clamp(shrunk, model.ratio_floor, model.ratio_cap), n });
  }
  return { overall, byCategory };
}

/** The comparables ratio for one protocol's category, with its sample size. */
export function comparableFor(p: SnapshotProtocol, comps: Comparables, model: ModelConstants): { ratio: number; n: number } {
  const hit = comps.byCategory.get(p.category ?? 'Uncategorised');
  if (hit !== undefined) return hit;
  return { ratio: clamp(comps.overall, model.ratio_floor, model.ratio_cap), n: 0 };
}

/** The four multipliers and the implied value one protocol gets. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  comps: Comparables,
  model: ModelConstants,
): { implied: number; ratio: number; n: number; growthMult: number; seasonMult: number; breadthMult: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const { ratio, n } = comparableFor(p, comps, model);
  const growthPct = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const seasonMult =
    age === null
      ? model.unknown_age_factor
      : model.season_floor + (1 - model.season_floor) * (Math.min(age, model.season_days) / model.season_days);
  const breadthMult = 1 + model.chain_step * Math.min(Math.max(p.chains.length - 1, 0), model.chain_max);
  const implied = Math.max(1, Math.round(p.tvl_usd * ratio * growthMult * seasonMult * breadthMult));
  return { implied, ratio, n, growthMult, seasonMult, breadthMult, age };
}

// ------------------------------------------------------------ farm plans

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 10_000_000) return 75;
  return 50;
}

/** How long to hold, from the protocol's age: younger runs get a longer window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

interface FarmCtx {
  name: string;
  chain: string;
  chain2: string | null;
  capital: number;
  hold: number;
}

/** One category family's two concrete moves: the first position, then the second. */
interface FamilyMoves {
  keys: string[];
  first: (c: FarmCtx) => string;
  second: (c: FarmCtx) => string;
}

const FAMILIES: FamilyMoves[] = [
  {
    keys: ['risk curator', 'capital allocator', 'allocator', 'curator'],
    first: (c) => `Deposit $${c.capital} of USDC into a ${c.name} vault on ${c.chain} and keep the vault shares in the farm wallet.`,
    second: (c) =>
      c.chain2
        ? `Open a second, smaller vault position of about $${Math.round(c.capital / 2)} on ${c.chain2} so the farm covers two of ${c.name}'s chains.`
        : `Add a second deposit of about $${Math.round(c.capital / 2)} to a different ${c.name} vault on ${c.chain} so the farm is not a single vault.`,
  },
  {
    keys: ['lend', 'cdp', 'collateral'],
    first: (c) => `Supply $${c.capital} of USDC as collateral to ${c.name} on ${c.chain} and keep the supply position open.`,
    second: (c) => `Borrow about $${Math.round(c.capital / 3)} against the supplied collateral on ${c.name}, then repay half of it a week later so the borrow is real activity, not a flash loan.`,
  },
  {
    keys: ['dex', 'liquidity manager', 'leveraged farm', 'yield aggregator', 'yield', 'farm'],
    first: (c) => `Provide $${c.capital} of liquidity to ${c.name}'s main pool on ${c.chain} and hold the LP receipt in the farm wallet.`,
    second: (c) =>
      c.chain2
        ? `Add about $${Math.round(c.capital / 2)} of liquidity to a ${c.name} pool on ${c.chain2} so the farm touches a second chain.`
        : `Stake the LP receipt from the first pool in ${c.name}'s own rewards or gauge contract on ${c.chain} instead of leaving it idle.`,
  },
  {
    keys: ['rwa', 'stablecoin wrapper', 'dual-token', 'cede'],
    first: (c) => `Mint or buy $${c.capital} of ${c.name}'s yield-bearing asset on ${c.chain} and hold it in the farm wallet.`,
    second: (c) => `Move about $${Math.round(c.capital / 2)} of the position into ${c.name}'s second asset or maturity on ${c.chain} so the farm is not one instrument.`,
  },
  {
    keys: ['derivative', 'perpetual', 'interest rate', 'basis trading'],
    first: (c) => `Deposit $${c.capital} of USDC as margin on ${c.name} on ${c.chain} and open one small hedged position, sized at most a quarter of the margin.`,
    second: (c) => `Close the hedge after a few days and open a fresh one in the opposite direction, keeping the margin deposited on ${c.name} throughout.`,
  },
  {
    keys: ['prediction'],
    first: (c) => `Fund the farm wallet with $${c.capital} and place one real position on a ${c.name} market on ${c.chain}, sized at most a quarter of the funds.`,
    second: (c) => `Take a second, smaller position on a different ${c.name} market a few days later, so the farm shows more than one market.`,
  },
  {
    keys: ['staking pool', 'restak', 'anchor btc', 'decentralized btc'],
    first: (c) => `Stake $${c.capital} of the chain's staking asset through ${c.name} on ${c.chain} and keep the receipt token in the farm wallet.`,
    second: (c) => `Restake or delegate about $${Math.round(c.capital / 2)} of the receipt through a second ${c.name} option on ${c.chain} so the stake is not a single validator.`,
  },
  {
    keys: ['chain'],
    first: (c) => `Bridge $${c.capital} of USDC onto ${c.name} and deposit it into one of the chain's native lending markets, keeping the position open.`,
    second: (c) => `Use a second native app on ${c.name} — a swap or a second lending market — with about $${Math.round(c.capital / 2)} so the farm is not one app.`,
  },
  {
    keys: ['payment', 'card issuer'],
    first: (c) => `Route $${c.capital} of real spending through ${c.name} on ${c.chain} over the next month instead of paying from an exchange.`,
    second: (c) => `Set one recurring payment — a subscription or a monthly transfer — to run through ${c.name} so the usage repeats without new effort.`,
  },
  {
    keys: ['insurance'],
    first: (c) => `Buy $${c.capital} of cover from ${c.name} on ${c.chain} for a position you already hold, and keep the policy for its full term.`,
    second: (c) => `Add a second, smaller policy of about $${Math.round(c.capital / 2)} covering a different asset on ${c.name} so the farm is not one policy.`,
  },
  {
    keys: ['index', 'governance', 'otc', 'uncollateralized'],
    first: (c) => `Deposit $${c.capital} of USDC into ${c.name} on ${c.chain} and keep the position open in the farm wallet.`,
    second: (c) => `Vote or take part in one ${c.name} governance action on ${c.chain} with the deposited position, if the protocol opens one to depositors.`,
  },
];

/** The family's two moves for a category, or the plain deposit fallback. */
function familyFor(category: string | null): FamilyMoves {
  const c = (category ?? '').toLowerCase();
  for (const f of FAMILIES) if (f.keys.some((k) => c.includes(k))) return f;
  return {
    keys: [],
    first: (x) => `Deposit $${x.capital} of USDC into ${x.name} on ${x.chain} and keep the position open in the farm wallet.`,
    second: (x) =>
      x.chain2
        ? `Repeat the deposit with about $${Math.round(x.capital / 2)} on ${x.chain2} so the farm covers two of ${x.name}'s chains.`
        : `Make a second, smaller deposit of about $${Math.round(x.capital / 2)} into a different ${x.name} pool on ${x.chain}.`,
  };
}

/** A farm step as one string: the action, then what it costs and how long it takes. */
function step(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and check the protocol's own page for its rewards.`;
  return s;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time,
 * derived from the protocol's own record (name, category, chains, TVL, age).
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const ctx: FarmCtx = {
    name: p.name,
    chain: p.chains.length > 0 ? p.chains[0]! : 'its main chain',
    chain2: p.chains.length > 1 ? p.chains[1]! : null,
    capital: capitalFor(p),
    hold: holdDaysFor(age),
  };
  const fam = familyFor(p.category);
  const gas = ctx.capital >= 150 ? 8 : 4;
  return [
    step(
      `Set up a fresh wallet for this farm only, fund it with $${ctx.capital + 25} of USDC plus about $5 of ${ctx.chain} gas, and write the seed phrase on paper and store it offline.`,
      'about $5 of gas to fund and set up',
      '10 minutes',
    ),
    step(fam.first(ctx), `$${ctx.capital} of capital and about $${gas} of gas`, '15 minutes to set up'),
    step(fam.second(ctx), `about $${Math.round(ctx.capital / 2)} of capital and about $${gas} of gas`, '15 minutes'),
    step(
      `Once a week, repeat one qualifying action on ${ctx.name} — a deposit, a swap, a borrow or a vote — and leave the position open between actions.`,
      'about $2 of gas a week',
      '10 minutes a week',
    ),
    step(
      `Hold the position for at least ${ctx.hold} days so the activity spans more than one snapshot, then open ${ctx.name}'s own points or rewards page from the link its app publishes and check what the position earned.`,
      `the $${ctx.capital} stays in the position; nothing to check`,
      `${ctx.hold} days`,
    ),
    step(
      `Write the wallet address, the dates and every transaction hash for ${ctx.name} in a farm log, and plan the exit in two steps so no snapshot catches the position half-withdrawn.`,
      'nothing but the log',
      '5 minutes',
    ),
  ];
}

// ------------------------------------------------------------ board

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const comps = buildComparables(snapshot, model);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol, whatever its TVL.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, comps, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    token_status: 'pre-token' as const,
    implied_value_usd: s.implied,
    model: {
      comparable_ratio: round4(s.ratio),
      comparable_n: s.n,
      growth_multiplier: round4(s.growthMult),
      season_multiplier: round4(s.seasonMult),
      breadth_multiplier: round4(s.breadthMult),
    },
    farm_steps: farmSteps(s.p, s.age),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's separate view. */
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

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    comparable_ratio: row.model.comparable_ratio,
    comparable_n: row.model.comparable_n,
    growth_multiplier: row.model.growth_multiplier,
    season_multiplier: row.model.season_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    watchlist: [...snapshot.watchlist],
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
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

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the gate's 100`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (typeof r.name !== 'string' || r.name.length === 0) return `${r.slug} has no name`;
    if (/\s/.test(r.slug)) return `${r.slug} has whitespace in its slug`;
  }
  return null;
}

/** The dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
