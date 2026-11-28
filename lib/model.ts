// PreToken Radar: the valuation model, the board builder and the farm-plan generator.
//
// The radar ranks protocols that record no token yet by what a token would be worth if the protocol's
// record stayed as it is. Every number comes out of the sealed snapshot itself; no protocol name is
// special-cased anywhere in this file.
//
// The model, in one paragraph. Protocols that already trade give the market's own answer to "what is a
// dollar of TVL worth as token value": the ratio of market cap to TVL. Take the median of that ratio
// inside each category (Dexs, Lending, Yield, ...) over the snapshot's tokenized protocols, and a
// category with too few trading members falls back to the median over the whole snapshot. A pre-token
// protocol's base value is its TVL times its category's multiple. Three bounded adjustments follow,
// each computed from the row's own figures: a momentum factor from the seven-day TVL change (clamped,
// so one wild week cannot dominate), a track-record factor that grows logarithmically with the days
// the protocol has run with no token (capped at five years), and a small reach factor for each extra
// chain it runs on (capped at ten).
//
// Version 2 ranks every pre-token protocol in the snapshot, in three lanes: the watchlist, the
// farmable rows that pass the extra-row eligibility rule, and the set-aside rows that fail it. Which
// of the model's pieces actually run is not assumed: a held-out validation on the snapshot's own
// trading protocols (see validateModel) adopts each factor only if it lowers the test error, and a
// factor it drops is forced to 1 in production. Each row also carries a launch base rate from its
// peers and a farm verdict with an out-of-pocket cost estimate.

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

/** One category's multiple: the median market-cap/TVL of its trading members, and where it came from. */
export interface CategoryMultiple {
  category: string;
  multiple: number;
  sample: number;
  source: 'category' | 'global';
}

/** A trading protocol the detail view names as a comparable for a pre-token row. */
export interface Comparable {
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  ratio: number;
}

/** The model's constants, stated in the dashboard so a reader can re-derive every row. */
export interface ModelSpec {
  min_category_sample: number;
  multiple_min: number;
  multiple_max: number;
  momentum_clamp_low: number;
  momentum_clamp_high: number;
  momentum_divisor: number;
  age_premium: number;
  age_cap_days: number;
  chain_step: number;
  chain_cap: number;
  extra_rows: number;
}

export const MODEL: ModelSpec = {
  min_category_sample: 4,
  multiple_min: 0.02,
  multiple_max: 3,
  momentum_clamp_low: -30,
  momentum_clamp_high: 60,
  momentum_divisor: 200,
  age_premium: 0.3,
  age_cap_days: 1825,
  chain_step: 0.02,
  chain_cap: 10,
  extra_rows: 180,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'pretoken-radar-2';

/** How many live-token protocols the dashboard's reference strip carries, by market cap. */
export const LIVE_ROWS = 24;

/** One row's full model breakdown, as the detail view shows it. */
export interface ModelBreakdown {
  multiple: number;
  multiple_source: 'category' | 'global';
  multiple_sample: number;
  base_value_usd: number;
  momentum_factor: number;
  change_7d_used: number;
  age_factor: number;
  age_days: number | null;
  chain_factor: number;
  chain_count: number;
}

/** Which lane of the board a row sits in: the watchlist, the farmable extras, or the set-aside rows. */
export type Lane = 'watchlist' | 'farmable' | 'set-aside';

/** Which peer set a row's launch base rate was computed from. */
export type LaunchBasis = 'category-age' | 'category' | 'global';

/** A row's farm verdict: whether to farm it, watch it, or set it aside, and what farming would cost. */
export interface FarmVerdict {
  call: 'FARM' | 'WATCH' | 'SET ASIDE';
  cost_usd: number;
  capital_usd: number;
  days: number;
  why: string;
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
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  lane: Lane;
  implied_value_usd: number;
  model: ModelBreakdown;
  comparables: Comparable[];
  launch_odds_pct: number;
  launch_peers: number;
  launch_tokenized: number;
  launch_basis: LaunchBasis;
  verdict: FarmVerdict;
  farm_steps: string[];
}

/** The dashboard's view of one row: the board row's fields, as data.js carries them. */
export type RadarRow = BoardRow;

/** A live-token protocol: it already trades, so the dashboard shows the market's value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The board's lane counts: how many protocols were scanned, ranked, and priced. */
export interface LaneCounts {
  scanned: number;
  ranked: number;
  watchlist: number;
  farmable: number;
  set_aside: number;
  priced: number;
}

/** One cumulative model variant's held-out scores. */
export interface ValidationVariant {
  name: string;
  median_log_error: number;
  mdape_pct: number;
  within_2x_pct: number;
}

/** The held-out validation: which model factors earned their place, and how the adopted model scores. */
export interface Validation {
  pool: number;
  train_n: number;
  test_n: number;
  variants: ValidationVariant[];
  kept_factors: string[];
  dropped_factors: string[];
  test_median_log_error: number;
  test_mdape_pct: number;
  test_within_2x_pct: number;
}

/** Everything the dashboard needs: the board, the live reference set, and the model behind them. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  spec: ModelSpec;
  global_multiple: number;
  multiples: CategoryMultiple[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  lanes: LaneCounts;
  validation: Validation;
  rows: RadarRow[];
  live: LiveRow[];
  priced: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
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

/** Whether a protocol already trades: the snapshot records a token for it. */
export function isTokenized(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

/** Whether a protocol records no token at all: no market cap, no CoinGecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** The backtest pool: trading protocols with a real market cap and TVL to take a ratio of. */
function backtestPool(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

/**
 * Fit the multiples on one given set of trading rows: for every category, the median market-cap/TVL
 * of its members in the set, with the set's own whole median standing in for any category with fewer
 * than the minimum sample. Multiples are clamped to a sane band so one thin, wild category cannot
 * price a row at an absurd figure. The production model fits this on the full backtest pool; the
 * held-out validation fits it on the training half only.
 */
function fitMultiples(rows: SnapshotProtocol[]): { table: CategoryMultiple[]; global: number; byCategory: Map<string, CategoryMultiple> } {
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const p of rows) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    allRatios.push(ratio);
    const key = p.category ?? '(none)';
    const list = ratiosByCategory.get(key) ?? [];
    list.push(ratio);
    ratiosByCategory.set(key, list);
  }
  const global = clamp(median(allRatios), MODEL.multiple_min, MODEL.multiple_max);
  const table: CategoryMultiple[] = [];
  const byCategory = new Map<string, CategoryMultiple>();
  for (const category of [...ratiosByCategory.keys()].sort()) {
    const ratios = ratiosByCategory.get(category)!;
    const useOwn = ratios.length >= MODEL.min_category_sample;
    const entry: CategoryMultiple = {
      category,
      multiple: round4(useOwn ? clamp(median(ratios), MODEL.multiple_min, MODEL.multiple_max) : global),
      sample: ratios.length,
      source: useOwn ? 'category' : 'global',
    };
    table.push(entry);
    byCategory.set(category, entry);
  }
  return { table, global: round4(global), byCategory };
}

/** The production multiples table: the fit over the snapshot's full backtest pool. */
export function categoryMultiples(snapshot: Snapshot): { table: CategoryMultiple[]; global: number; byCategory: Map<string, CategoryMultiple> } {
  return fitMultiples(backtestPool(snapshot));
}

/** The multiple one protocol is priced with, and the sample behind it. */
function multipleFor(
  p: SnapshotProtocol,
  multiples: { global: number; byCategory: Map<string, CategoryMultiple> },
  useCategory = true,
): { multiple: number; source: 'category' | 'global'; sample: number } {
  const entry = p.category === null ? undefined : multiples.byCategory.get(p.category);
  if (useCategory && entry !== undefined && entry.source === 'category') return { multiple: entry.multiple, source: 'category', sample: entry.sample };
  return { multiple: multiples.global, source: 'global', sample: entry?.sample ?? 0 };
}

/** The strongest trading members of a protocol's category, by market cap: the detail view's comparables. */
function comparablesFor(p: SnapshotProtocol, snapshot: Snapshot): Comparable[] {
  if (p.category === null) return [];
  return snapshot.protocols
    .filter((q) => q.category === p.category && q.mcap_usd !== null && q.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1))
    .slice(0, 3)
    .map((q) => ({ name: q.name, mcap_usd: q.mcap_usd!, tvl_usd: q.tvl_usd, ratio: round4(q.mcap_usd! / q.tvl_usd) }));
}

/** The momentum factor: the seven-day TVL change, clamped, scaled to a bounded multiplier. */
function momentumFactor(change7d: number | null): { factor: number; used: number } {
  const raw = change7d ?? 0;
  const used = clamp(raw, MODEL.momentum_clamp_low, MODEL.momentum_clamp_high);
  return { factor: 1 + used / MODEL.momentum_divisor, used };
}

/** The track-record factor: a log-scaled premium for days run with no token, capped at five years. */
function ageFactor(age: number | null): number {
  if (age === null) return 1;
  return 1 + MODEL.age_premium * (Math.log1p(age) / Math.log1p(MODEL.age_cap_days));
}

/** The reach factor: a small premium per extra chain, capped. */
function chainFactor(chainCount: number): number {
  return 1 + MODEL.chain_step * Math.min(Math.max(chainCount - 1, 0), MODEL.chain_cap);
}

/** Which of the model's pieces run: the held-out validation adopts or drops each one. */
export interface FactorFlags {
  category: boolean;
  momentum: boolean;
  age: boolean;
  chain: boolean;
}

/** Every factor on: the flags a caller gets when it does not steer the model itself. */
const ALL_FACTORS: FactorFlags = { category: true, momentum: true, age: true, chain: true };

/** One protocol's implied value and the breakdown that produced it. A factor the validation dropped
 *  is forced to 1, so the breakdown shows exactly the model that priced the row. */
export function impliedValue(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  multiples: { global: number; byCategory: Map<string, CategoryMultiple> },
  flags: FactorFlags = ALL_FACTORS,
): { implied: number; breakdown: ModelBreakdown } {
  const age = ageDays(snapshot.as_of, p.listed_at);
  const m = multipleFor(p, multiples, flags.category);
  const base = p.tvl_usd * m.multiple;
  const momentum = momentumFactor(p.change_7d);
  const momentumF = flags.momentum ? momentum.factor : 1;
  const ageF = flags.age ? ageFactor(age) : 1;
  const chainF = flags.chain ? chainFactor(p.chains.length) : 1;
  const implied = clamp(Math.max(1, Math.round(base * momentumF * ageF * chainF)), 1, 100_000_000_000_000);
  return {
    implied,
    breakdown: {
      multiple: m.multiple,
      multiple_source: m.source,
      multiple_sample: m.sample,
      base_value_usd: Math.round(base),
      momentum_factor: round4(momentumF),
      change_7d_used: momentum.used,
      age_factor: round4(ageF),
      age_days: age,
      chain_factor: round4(chainF),
      chain_count: p.chains.length,
    },
  };
}

// ---------------------------------------------------------------------------
// Held-out validation: the snapshot's own trading protocols grade the model
// ---------------------------------------------------------------------------

/** One variant's raw test scores, before rounding for display. */
interface RawVariantMetrics {
  median_log_error: number;
  mdape_pct: number;
  within_2x_pct: number;
}

/** A trading row's predicted value under one cumulative variant, clamped as production clamps it. */
function predictValue(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  fit: { global: number; byCategory: Map<string, CategoryMultiple> },
  flags: FactorFlags,
): number {
  const m = multipleFor(p, fit, flags.category);
  let value = p.tvl_usd * clamp(m.multiple, MODEL.multiple_min, MODEL.multiple_max);
  if (flags.momentum) value *= momentumFactor(p.change_7d).factor;
  if (flags.age) value *= ageFactor(ageDays(snapshot.as_of, p.listed_at));
  if (flags.chain) value *= chainFactor(p.chains.length);
  return clamp(value, 1, 100_000_000_000_000);
}

/** How one variant scores on the test half: median log error, median absolute % error, % within 2×. */
function scoreVariant(
  test: SnapshotProtocol[],
  snapshot: Snapshot,
  fit: { global: number; byCategory: Map<string, CategoryMultiple> },
  flags: FactorFlags,
): RawVariantMetrics {
  const logErrors: number[] = [];
  const pctErrors: number[] = [];
  let within = 0;
  for (const p of test) {
    const actual = p.mcap_usd!;
    const predicted = predictValue(p, snapshot, fit, flags);
    logErrors.push(Math.abs(Math.log10(predicted / actual)));
    pctErrors.push((Math.abs(predicted - actual) / actual) * 100);
    const ratio = predicted / actual;
    if (ratio >= 0.5 && ratio <= 2) within += 1;
  }
  return {
    median_log_error: median(logErrors),
    mdape_pct: median(pctErrors),
    within_2x_pct: (within / test.length) * 100,
  };
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Held-out validation that steers the model. The backtest pool (trading protocols with market cap
 * and TVL both above zero) is sorted by slug and split into alternating halves: the multiples are
 * fit on the training half only, and five cumulative variants are scored on the test half, from the
 * global multiple alone up to the full model. Selection walks the variants in order and adopts a
 * factor only when its variant lowers the test median log error against the variant before it; the
 * adopted variant's test scores become the headline. Production then refits the multiples on the
 * full pool and forces every dropped factor to 1.
 */
export function validateModel(snapshot: Snapshot): Validation & { flags: FactorFlags } {
  const pool = [...backtestPool(snapshot)].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const train = pool.filter((_, i) => i % 2 === 0);
  const test = pool.filter((_, i) => i % 2 === 1);
  const fit = fitMultiples(train);

  const steps: { name: string; factor: string | null; flags: FactorFlags }[] = [
    { name: 'global multiple', factor: null, flags: { category: false, momentum: false, age: false, chain: false } },
    { name: '+ category', factor: 'category multiples', flags: { category: true, momentum: false, age: false, chain: false } },
    { name: '+ momentum', factor: 'momentum', flags: { category: true, momentum: true, age: false, chain: false } },
    { name: '+ age', factor: 'age', flags: { category: true, momentum: true, age: true, chain: false } },
    { name: '+ chain reach', factor: 'chain reach', flags: { category: true, momentum: true, age: true, chain: true } },
  ];
  const raw = steps.map((s) => scoreVariant(test, snapshot, fit, s.flags));
  const variants: ValidationVariant[] = steps.map((s, i) => ({
    name: s.name,
    median_log_error: round4(raw[i]!.median_log_error),
    mdape_pct: round2(raw[i]!.mdape_pct),
    within_2x_pct: round2(raw[i]!.within_2x_pct),
  }));

  const kept: string[] = [];
  const dropped: string[] = [];
  const flags: FactorFlags = { category: false, momentum: false, age: false, chain: false };
  let adopted = 0;
  for (let i = 1; i < steps.length; i++) {
    const step = steps[i]!;
    if (raw[i]!.median_log_error < raw[i - 1]!.median_log_error) {
      kept.push(step.factor!);
      adopted = i;
      if (step.factor === 'category multiples') flags.category = true;
      if (step.factor === 'momentum') flags.momentum = true;
      if (step.factor === 'age') flags.age = true;
      if (step.factor === 'chain reach') flags.chain = true;
    } else {
      dropped.push(step.factor!);
    }
  }
  const headline = variants[adopted]!;
  return {
    pool: pool.length,
    train_n: train.length,
    test_n: test.length,
    variants,
    kept_factors: kept,
    dropped_factors: dropped,
    test_median_log_error: headline.median_log_error,
    test_mdape_pct: headline.mdape_pct,
    test_within_2x_pct: headline.within_2x_pct,
    flags,
  };
}

// ---------------------------------------------------------------------------
// Board selection
// ---------------------------------------------------------------------------

/** Categories whose products are a wrapped, staked or bridged form of another protocol's token: the
 *  house's watchlist rule keeps them off, and the radar's extra rows follow the same line. */
const EXCLUDED_EXTRA_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A whole word that marks a wrapped or staking product of a token that already trades. */
const WRAPPED_OR_STAKED = /\b(wrapped|staked|staking)\b/i;

/** A name ending in a version marker: a later pool of a protocol, not a protocol of its own. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A name that begins with an exchange's name: the exchange's own product, not an independent protocol. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** Whether a below-floor pre-token protocol may stand as one of the radar's early rows. */
function isEligibleExtra(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_EXTRA_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_OR_STAKED.test(p.name) || VERSIONED.test(p.name) || EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** A row's lane: the watchlist first, then the eligibility rule splits farmable from set-aside. */
function laneFor(p: SnapshotProtocol, watchlist: Set<string>): Lane {
  if (watchlist.has(p.slug)) return 'watchlist';
  return isEligibleExtra(p) ? 'farmable' : 'set-aside';
}

/** Why a pre-token protocol is set aside, naming the exact rule it fails, in words for the verdict. */
function setAsideReason(p: SnapshotProtocol): string {
  if ((p.category !== null && p.category === 'CEX') || EXCHANGE_PREFIX.test(p.name)) {
    return 'it is an exchange house product, issued by an exchange rather than an independent protocol';
  }
  if (p.category !== null && EXCLUDED_EXTRA_CATEGORIES.has(p.category)) {
    return `its category (${p.category}) is a wrapped, staked or bridged product family: a form of another protocol's token, not a protocol of its own`;
  }
  if (VERSIONED.test(p.name)) {
    return 'its name marks it as a version pool of a parent protocol, not a protocol of its own';
  }
  if (WRAPPED_OR_STAKED.test(p.name)) {
    return 'its name marks it as a wrapped or staked form of a token that already trades';
  }
  return 'it fails the eligibility rule for independent pre-token protocols';
}

/**
 * A row's launch base rate: among its peers, the share that already record a token. The peer set is
 * the protocols in its category at least as old as it; a thin peer set falls back to the whole
 * category, and a thin category to the whole snapshot's known-age protocols. This is a descriptive
 * base rate read off the snapshot, not a forecast for this protocol.
 */
function launchOdds(
  p: SnapshotProtocol,
  age: number | null,
  snapshot: Snapshot,
  ages: Map<string, number | null>,
): { pct: number; peers: number; tokenized: number; basis: LaunchBasis } {
  const share = (rows: SnapshotProtocol[]): { peers: number; tokenized: number; pct: number } => {
    const tokenized = rows.filter((q) => isTokenized(q)).length;
    return { peers: rows.length, tokenized, pct: rows.length === 0 ? 0 : (tokenized / rows.length) * 100 };
  };
  if (p.category !== null) {
    const inCategory = snapshot.protocols.filter((q) => q.category === p.category);
    if (inCategory.length >= 10) {
      if (age !== null) {
        const peers = inCategory.filter((q) => {
          const qAge = ages.get(q.slug) ?? null;
          return qAge !== null && qAge >= age;
        });
        if (peers.length >= 10) {
          const s = share(peers);
          return { pct: clamp(Math.round(s.pct), 1, 99), peers: s.peers, tokenized: s.tokenized, basis: 'category-age' };
        }
      }
      const s = share(inCategory);
      return { pct: clamp(Math.round(s.pct), 1, 99), peers: s.peers, tokenized: s.tokenized, basis: 'category' };
    }
  }
  const knownAge = snapshot.protocols.filter((q) => (ages.get(q.slug) ?? null) !== null);
  const s = share(knownAge);
  return { pct: clamp(Math.round(s.pct), 1, 99), peers: s.peers, tokenized: s.tokenized, basis: 'global' };
}

/** The gas midpoint of a chain's stated range: $9 on Ethereum, $2 elsewhere. */
function gasMidpoint(chain: string): number {
  return chain === 'Ethereum' ? 9 : 2;
}

/** A small fee allowance over a farm plan, scaled to the playbook family and the position's size. */
function feeAllowance(family: Family, cap: number): number {
  switch (family) {
    case 'dex':
      return Math.round(cap * 4 * 0.002); // about 0.2% of the plan's swap volume
    case 'perps':
      return Math.round(cap * 6 * 0.0004); // about 0.04% of the plan's notional volume
    case 'bridge':
      return Math.round(cap * 2 * 0.001); // about 0.1% of a round trip's bridged amount
    default:
      return 2;
  }
}

/**
 * A row's farm verdict. Set-aside rows are not farmed and cost nothing. A farmable or watchlist row
 * whose TVL is falling fast is a watch, not a farm. Any other row is a farm, priced out of pocket:
 * the setup actions plus one weekly action over the hold window, at the primary chain's gas
 * midpoint, plus the family's fee allowance. The working capital itself is not a cost.
 */
function verdictFor(p: SnapshotProtocol, lane: Lane, age: number | null): FarmVerdict {
  if (lane === 'set-aside') {
    return { call: 'SET ASIDE', cost_usd: 0, capital_usd: 0, days: 0, why: `Set aside: ${setAsideReason(p)}.` };
  }
  const family = familyOf(p.category);
  const cap = capitalFor(p);
  const days = holdDaysFor(age);
  const weeks = Math.ceil(days / 7);
  const cost = Math.round((weeks + 2) * gasMidpoint(chainAt(p, 0)) + feeAllowance(family, cap));
  if (p.change_7d !== null && p.change_7d < -30) {
    return {
      call: 'WATCH',
      cost_usd: cost,
      capital_usd: cap,
      days,
      why: `Its TVL is falling fast: change_7d is ${p.change_7d}% (below -30%), so watch it rather than farm it until the slide stops; the plan and its $${cost} out-of-pocket estimate stand if it stabilises.`,
    };
  }
  return {
    call: 'FARM',
    cost_usd: cost,
    capital_usd: cap,
    days,
    why: `Farmable in the ${lane} lane with no fast TVL fall: work the plan for ${days} days on $${cap} of working capital, about $${cost} out of pocket in gas and fees.`,
  };
}

/** The three steps a set-aside row carries instead of a farm plan. */
function setAsideSteps(p: SnapshotProtocol): string[] {
  const family = p.category ?? 'uncategorised';
  return [
    `Confirm the set-aside on ${p.name}'s own page: ${setAsideReason(p)}. Open the protocol's official site from its DefiLlama listing and check what the product actually is before spending anything. Cost: $0, reading only. Time: 10 minutes.`,
    `Take no farm position here. Any token exposure in the ${family} family belongs to the parent token that already trades, bought on its own merits if at all; a wrapped, staked, bridged or versioned product does not launch a second token of its own. Cost: $0 to skip. Time: 5 minutes.`,
    `Re-check monthly: farm this only if ${p.name} announces a standalone token on its official channels, or its category changes to an independent protocol family. Until one of those triggers fires, leave it aside. Cost: $0 per re-check. Time: 10 minutes a month.`,
  ];
}

/** Every pre-token protocol in the snapshot, ranked by implied value, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const validation = validateModel(snapshot);
  const multiples = categoryMultiples(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const ages = new Map(snapshot.protocols.map((p) => [p.slug, ageDays(snapshot.as_of, p.listed_at)]));

  const scored = snapshot.protocols
    .filter((p) => isPreToken(p))
    .map((p) => {
      const { implied, breakdown } = impliedValue(p, snapshot, multiples, validation.flags);
      return { p, implied, breakdown, lane: laneFor(p, watchlist) };
    });
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
  return scored.map((s, i) => {
    const odds = launchOdds(s.p, s.breakdown.age_days, snapshot, ages);
    const verdict = verdictFor(s.p, s.lane, s.breakdown.age_days);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.breakdown.age_days,
      watchlist: watchlist.has(s.p.slug),
      lane: s.lane,
      implied_value_usd: s.implied,
      model: s.breakdown,
      comparables: comparablesFor(s.p, snapshot),
      launch_odds_pct: odds.pct,
      launch_peers: odds.peers,
      launch_tokenized: odds.tokenized,
      launch_basis: odds.basis,
      verdict,
      farm_steps: s.lane === 'set-aside' ? setAsideSteps(s.p) : farmSteps(s.p, s.breakdown.age_days),
    };
  });
}

// ---------------------------------------------------------------------------
// Farm plans
// ---------------------------------------------------------------------------

/** The playbook family a category farms under. */
type Family = 'dex' | 'lending' | 'yield' | 'perps' | 'bridge' | 'staking' | 'rwa' | 'generic';

function familyOf(category: string | null): Family {
  const c = (category ?? '').toLowerCase();
  if (c.includes('dex')) return 'dex';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('option') || c.includes('synthetic')) return 'perps';
  if (c.includes('staking') || c.includes('restak')) return 'staking';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('yield') || c.includes('farm') || c.includes('curator') || c.includes('allocator') || c.includes('basis') || c.includes('index')) return 'yield';
  return 'generic';
}

/** Working capital for one farm position, from the protocol's own TVL tier. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** A rough per-transaction gas figure for a chain: Ethereum mainnet is the dear one, the rest are not. */
function gasFor(chain: string): string {
  return chain === 'Ethereum' ? '$6-12' : '$1-3';
}

/** How long a position should be held, from the protocol's age: younger protocols get a longer window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

const chainAt = (p: SnapshotProtocol, i: number): string => p.chains[i] ?? p.chains[0] ?? 'its main chain';

/** The playbook's core action, in words a farmer can follow, with its amount, cost and time inside. */
function coreStep(family: Family, p: SnapshotProtocol, cap: number): string {
  const name = p.name;
  const chain = chainAt(p, 0);
  const gas = gasFor(chain);
  switch (family) {
    case 'dex':
      return `Swap at least $${cap * 4} of volume through ${name} on ${chain} across four separate sessions, trading the deepest pairs (the chain's main stablecoin against its main asset) so the volume reads as real use, not wash. Cost: about ${gas} in gas plus roughly 0.1-0.3% in swap fees per session. Time: 15 minutes per session, spread over two weeks.`;
    case 'lending':
      return `Supply $${cap} of USDC (or the main stablecoin on ${chain}) to ${name} on ${chain} and leave it supplied; a supplied balance that stays put is the position most lending snapshots reward. Cost: about ${gas} in gas for the approval and the supply. Time: 10 minutes to set up.`;
    case 'yield':
      return `Deposit $${cap} of USDC or the chain's main stablecoin into ${name}'s highest-TVL vault on ${chain} and keep the vault shares in the same wallet. Cost: about ${gas} in gas for the approval and deposit. Time: 10 minutes to set up.`;
    case 'perps':
      return `Deposit $${cap} of USDC as margin on ${name} and trade at least $${cap * 6} of notional volume over two weeks with small, mostly hedged positions (long and short legs near-equal), so the volume is real but the market risk stays small. Cost: about ${gas} in gas plus maker/taker fees of roughly 0.02-0.05% of volume. Time: 20 minutes per session, four sessions.`;
    case 'bridge':
      return `Bridge $${cap} of USDC from ${chain} to ${chainAt(p, 1)} through ${name}, then bridge a similar amount back on a different day; round trips on separate days count as genuine cross-chain use. Cost: about ${gas} in gas on each side plus the bridge's own fee, usually under 0.1%. Time: 15 minutes per crossing, most of it waiting for finality.`;
    case 'staking':
      return `Stake $${cap} worth of the chain's staking asset through ${name} on ${chain} and hold the receipt token in the same wallet; do not sell or re-pledge the receipt during the qualifying window. Cost: about ${gas} in gas. Time: 10 minutes to set up.`;
    case 'rwa':
      return `Mint or buy $${cap} of ${name}'s yield-bearing asset on ${chain} through its own app and hold it untouched; RWA positions are usually counted by balance and holding time, not by transaction count. Cost: about ${gas} in gas, plus any mint fee the app states up front. Time: 15 minutes to set up.`;
    default:
      return `Put $${cap} of USDC to work in ${name}'s core product on ${chain} — a deposit, a mint or a position, whichever its app leads with — and leave it in place. Cost: about ${gas} in gas for the approvals and the action. Time: 15 minutes to set up.`;
  }
}

/** The playbook's second action: a second chain when the protocol runs on one, else a deeper first-chain step. */
function secondStep(family: Family, p: SnapshotProtocol, cap: number): string {
  const name = p.name;
  if (p.chains.length >= 2) {
    const chain = chainAt(p, 1);
    return `Repeat the core action on ${chain} with about half the amount ($${Math.round(cap / 2)}): ${name} runs on ${p.chains.length} chains, and activity on a second chain is the cheapest way to look like a real multi-chain user rather than a one-off. Cost: about ${gasFor(chain)} in gas plus the position itself. Time: 15 minutes.`;
  }
  const chain = chainAt(p, 0);
  const gas = gasFor(chain);
  switch (family) {
    case 'dex':
      return `Add $${Math.round(cap / 2)} of liquidity to ${name}'s busiest pool on ${chain} and leave it in range for the full holding window; liquidity that survives a few weeks is a stronger signal than swap volume alone. Cost: about ${gas} in gas. Time: 15 minutes to set up.`;
    case 'lending':
      return `Borrow about 40% of the supplied value on ${name} and re-supply it once — a single careful loop, never a leverage spiral — then repay before the holding window ends. Cost: about ${gas} in gas per leg, plus borrow interest of a few dollars over the window. Time: 15 minutes.`;
    case 'yield':
      return `Split a second $${Math.round(cap / 2)} into a different ${name} vault or strategy on ${chain} once the first deposit is a week old, so the wallet shows two distinct positions of different ages. Cost: about ${gas} in gas. Time: 10 minutes.`;
    case 'perps':
      return `Keep one small open position on ${name} overnight at least twice a week rather than opening and closing inside one session; open interest held across days is what perps points programs usually measure. Cost: funding payments of a few dollars a week on a $${cap} margin. Time: 5 minutes per check-in.`;
    case 'bridge':
      return `Add a second route: bridge $${Math.round(cap / 2)} to a third destination or back from ${chainAt(p, 1)} on a later week, building total bridged volume gradually instead of in one day. Cost: about ${gas} in gas per crossing plus the bridge fee. Time: 15 minutes per crossing.`;
    case 'staking':
      return `Claim and re-stake the rewards on ${name} once a week instead of letting them sit idle; a wallet that compounds is visibly an active staker. Cost: about ${gas} in gas per claim. Time: 5 minutes a week.`;
    case 'rwa':
      return `Add a second, smaller $${Math.round(cap / 2)} position in ${name} a few weeks after the first, so the wallet's holding history shows two separate entries rather than one test transaction. Cost: about ${gas} in gas. Time: 10 minutes.`;
    default:
      return `Make a second, distinct use of ${name} on ${chain} a week after the first — a different pool, market or product inside the same app — so the wallet's history is a pattern of use, not a single transaction. Cost: about ${gas} in gas. Time: 15 minutes.`;
  }
}

/**
 * A protocol's farm plan: six steps, generated from its category playbook and parameterised with its
 * own chains, TVL tier and age. Every step names the action, an amount or volume, a cost and a time.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const family = familyOf(p.category);
  const cap = capitalFor(p);
  const hold = holdDaysFor(age);
  const chain = chainAt(p, 0);
  return [
    `Set up one fresh wallet for ${p.name} alone and fund it on ${chain} with the working capital plus a little extra for gas; keep the seed phrase offline and never farm from a wallet that holds other assets. Cost: about ${gasFor(chain)} in gas for the first funding transaction. Time: 10 minutes.`,
    coreStep(family, p, cap),
    secondStep(family, p, cap),
    `Return once a week and make one small qualifying action on ${p.name} — a deposit, a swap, a claim or a vote, whichever its app counts — so the wallet never looks abandoned between snapshots. Cost: about ${gasFor(chain)} in gas a week. Time: 10 minutes a week.`,
    `Hold every position for at least ${hold} days before unwinding: ${p.name} has run ${age === null ? 'for an unrecorded span' : `for about ${age} days`} with no token, and airdrop snapshots for protocols of this age typically span several weeks of balances. Cost: the capital stays in the positions, earning or risking whatever the positions themselves do. Time: ${hold} days.`,
    `Before withdrawing anything, open ${p.name}'s own points or rewards page from the link its official site publishes — never from a search result or a message — and write the wallet, the dates and every transaction hash into a farm log. Cost: nothing to check, and never pay a fee to 'claim' an unannounced token. Time: 10 minutes.`,
  ];
}

// ---------------------------------------------------------------------------
// Live reference set, assembly, validation, serialisation
// ---------------------------------------------------------------------------

/** The live-token protocols, by market cap, for the dashboard's already-trading reference strip. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => isTokenized(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

/** Every tokenized protocol in the snapshot, by market cap (no market cap last), then TVL, then slug. */
export function pricedRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => isTokenized(p))
    .sort((a, b) => {
      if (a.mcap_usd === null && b.mcap_usd !== null) return 1;
      if (a.mcap_usd !== null && b.mcap_usd === null) return -1;
      return (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1);
    })
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const multiples = categoryMultiples(snapshot);
  const live = liveRows(snapshot);
  const priced = pricedRows(snapshot);
  const { flags: _flags, ...validation } = validateModel(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const lanes: LaneCounts = {
    scanned: snapshot.protocols.length,
    ranked: board.length,
    watchlist: board.filter((r) => r.lane === 'watchlist').length,
    farmable: board.filter((r) => r.lane === 'farmable').length,
    set_aside: board.filter((r) => r.lane === 'set-aside').length,
    priced: priced.length,
  };
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    spec: MODEL,
    global_multiple: multiples.global,
    multiples: multiples.table,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    lanes,
    validation,
    rows: board,
    live,
    priced,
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
    const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((c): c is string => typeof c === 'string') : []);
    const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
    const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
    return {
      slug: p.slug,
      name: p.name,
      category: str(p.category),
      chains: strings(p.chains),
      tvl_usd: p.tvl_usd,
      change_7d: num(p.change_7d),
      mcap_usd: num(p.mcap_usd),
      listed_at: str(p.listed_at),
      gecko_id: str(p.gecko_id),
      symbol: str(p.symbol),
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null when it is: the gate's rows, checked locally. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const snapshotSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of board) {
    if (!snapshotSlugs.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
    if (seen.has(r.slug)) return `${r.slug} appears twice`;
    seen.add(r.slug);
    if (r.name.trim().length === 0) return `${r.slug} has an empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const trimmed = s.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `${r.slug} has a farm step of ${trimmed.length} trimmed characters`;
    }
  }
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `rank ${byRank[i]!.rank} outranks rank ${byRank[i - 1]!.rank} on implied value`;
  }
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return 'every row shares one implied value: a board that ranks nothing by value is not a ranking';
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
