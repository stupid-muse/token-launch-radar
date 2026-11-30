// Token Launch Radar: the value model.
//
// One sealed DefiLlama snapshot in, one ranked board out. Every number on the board is derived
// from the snapshot's own figures at run time; no protocol name is special-cased anywhere.
//
// THE MODEL (also stated in the dashboard's model panel):
//
//   Peer multiple. Protocols whose token already trades carry a market cap and a TVL, so each
//   one prices the market's own exchange rate between the two: ratio = mcap_usd / tvl_usd.
//   Ratios are winsorised at the global median of all of them: a token that does not exist
//   yet is never priced richer than the middle of the tokens that do, so the frothy top half
//   of the ratio set (a prediction market at 400x its TVL, an exchange token at 69x) cannot
//   bend a category. A category's multiple is the 25th percentile (the conservative
//   quartile) of its tokenised peers' ratios when it has at least 4 of them; with 1 to 3
//   peers it is the geometric mean of the category median and the global 25th percentile;
//   with none it is the global 25th percentile.
//
//   Gross value. gross = tvl_usd x category multiple: what a token would be worth if this
//   protocol were priced like the conservative end of its own category today.
//
//   Launch odds. A 0..1 score for how launch-ready the protocol's record looks, from three
//   parts of that record alone: maturity (days listed with no token, over a 3-year span;
//   an unlisted date scores 0.33), growth (7-day TVL change clamped to -60%..+120% and
//   rescaled; unreported scores 0.5), and reach (chain count, capped at 10). The weights are
//   0.30 base + 0.35 maturity + 0.20 growth + 0.15 reach, clamped to 0.10..0.90.
//
//   Implied value. implied = gross x odds, in whole dollars. The board ranks on this
//   discounted figure, never on the gross: a radar that ranks on undiscounted peer value
//   ranks every farm by its rosiest case.
//
// The board holds every watchlist protocol (the floor) plus every other pre-token protocol
// below the floor that is a launch candidate in its own right: not an exchange, not a
// versioned pool of another protocol, and not a wrapped, staked or bridged product (the
// categories Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking and Restaked BTC,
// and names carrying those words are left out, as the watchlist rule already left them out).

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

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

// ------------------------------------------------------------------ constants

/** The model's version label, shown on the dashboard. */
export const MODEL_VERSION = 'peer-odds-1';

/** Peers a category needs before its own quartile is trusted on its own. */
export const PEER_MIN_FULL = 4;
/** The conservative quartile of a peer set prices the multiple. */
export const PEER_QUANTILE = 0.25;
/** Ratios are winsorised at this quantile of the global ratio set: the global median. */
export const RATIO_CAP_QUANTILE = 0.5;
/** Days of tokenless history that count as fully mature. */
export const MATURITY_DAYS = 1095;
/** Maturity score for a protocol whose listing date the snapshot does not carry. */
export const UNKNOWN_AGE_SCORE = 0.33;
/** Growth score for a protocol whose 7-day change the snapshot does not carry. */
export const UNKNOWN_GROWTH_SCORE = 0.5;
/** The 7-day change is clamped to this band before it is rescaled to 0..1. */
export const GROWTH_FLOOR = -60;
export const GROWTH_CAP = 120;
/** Chain count at which the reach score tops out. */
export const REACH_CHAINS = 10;
/** Launch-odds weights: a base, then maturity, growth and reach. */
export const ODDS_BASE = 0.3;
export const ODDS_MATURITY = 0.35;
export const ODDS_GROWTH = 0.2;
export const ODDS_REACH = 0.15;
export const ODDS_MIN = 0.1;
export const ODDS_MAX = 0.9;
/** How many live-token protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** Categories that are products of another protocol, not launches of their own. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORDS = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

// ------------------------------------------------------------------ snapshot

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
  if (typeof o.source !== 'string' || o.source.length === 0) throw new SnapshotError('snapshot.json has no source');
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
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

// ------------------------------------------------------------------ helpers

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** Whole days from `listedAt` to the snapshot's `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The quantile of an ascending-sorted array, by the floor(q x n) rank, clamped to the last index. */
function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  return sortedAsc[Math.min(sortedAsc.length - 1, Math.floor(q * sortedAsc.length))]!;
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a pre-token protocol is a launch candidate in its own right, not a product of another protocol. */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || WRAPPED_WORDS.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

// ------------------------------------------------------------------ peer multiples

/** One category's peer evidence: how many tokenised peers, and the multiple they price. */
export interface PeerMultiple {
  category: string;
  peers: number;
  multiple: number;
  basis: 'category quartile' | 'blended median' | 'global quartile';
}

/** The peer model over a whole snapshot: global figures plus one multiple per category. */
export interface PeerModel {
  peer_count: number;
  global_p25: number;
  ratio_cap: number;
  byCategory: Map<string, PeerMultiple>;
}

const categoryKey = (p: SnapshotProtocol): string => p.category ?? 'Uncategorised';

/** Build the peer model: every tokenised protocol's winsorised mcap/TVL ratio, grouped by category. */
export function buildPeerModel(snapshot: Snapshot): PeerModel {
  const tokenised = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const rawRatios = tokenised.map((p) => p.mcap_usd! / p.tvl_usd).sort((a, b) => a - b);
  const ratioCap = quantile(rawRatios, RATIO_CAP_QUANTILE);
  const winsorised = rawRatios.map((r) => Math.min(r, ratioCap));
  const globalP25 = quantile(winsorised, PEER_QUANTILE);

  const groups = new Map<string, number[]>();
  for (const p of tokenised) {
    const key = categoryKey(p);
    const ratio = Math.min(p.mcap_usd! / p.tvl_usd, ratioCap);
    const arr = groups.get(key);
    if (arr === undefined) groups.set(key, [ratio]);
    else arr.push(ratio);
  }
  const byCategory = new Map<string, PeerMultiple>();
  for (const [category, ratios] of groups) {
    ratios.sort((a, b) => a - b);
    if (ratios.length >= PEER_MIN_FULL) {
      byCategory.set(category, { category, peers: ratios.length, multiple: round4(quantile(ratios, PEER_QUANTILE)), basis: 'category quartile' });
    } else {
      const median = quantile(ratios, 0.5);
      byCategory.set(category, { category, peers: ratios.length, multiple: round4(Math.sqrt(median * globalP25)), basis: 'blended median' });
    }
  }
  return { peer_count: tokenised.length, global_p25: round4(globalP25), ratio_cap: round4(ratioCap), byCategory };
}

/** The multiple for a category, falling back to the global quartile when the category has no tokenised peers. */
export function multipleFor(peers: PeerModel, category: string | null): PeerMultiple {
  const found = peers.byCategory.get(category ?? 'Uncategorised');
  if (found !== undefined) return found;
  return { category: category ?? 'Uncategorised', peers: 0, multiple: peers.global_p25, basis: 'global quartile' };
}

// ------------------------------------------------------------------ launch odds

/** The three scores launch odds is built from, each 0..1. */
export interface OddsParts {
  maturity: number;
  growth: number;
  reach: number;
}

/** A protocol's launch odds and its parts, from its own record alone. */
export function launchOdds(p: SnapshotProtocol, asOf: string): { odds: number; parts: OddsParts; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const maturity = age === null ? UNKNOWN_AGE_SCORE : Math.min(age, MATURITY_DAYS) / MATURITY_DAYS;
  const growth = p.change_7d === null ? UNKNOWN_GROWTH_SCORE : (clamp(p.change_7d, GROWTH_FLOOR, GROWTH_CAP) - GROWTH_FLOOR) / (GROWTH_CAP - GROWTH_FLOOR);
  const reach = Math.min(p.chains.length, REACH_CHAINS) / REACH_CHAINS;
  const odds = round4(clamp(ODDS_BASE + ODDS_MATURITY * maturity + ODDS_GROWTH * growth + ODDS_REACH * reach, ODDS_MIN, ODDS_MAX));
  return { odds, parts: { maturity: round4(maturity), growth: round4(growth), reach: round4(reach) }, age };
}

// ------------------------------------------------------------------ farm steps

/** What the farming action is for a category, in the words the plan uses. */
const CATEGORY_ACTIONS: ReadonlyArray<readonly [string, string]> = [
  ['lending', 'Supply the main lending market and keep the position open'],
  ['cdp', 'Open a collateralised vault and mint the stablecoin against it'],
  ['risk curators', 'Deposit into the flagship curated vault and stay allocated'],
  ['capital allocator', 'Deposit into the flagship allocation vault and stay allocated'],
  ['yield', 'Deposit into the main vault and hold the receipt position'],
  ['dex', 'Trade through the main pools and provide a small liquidity position'],
  ['derivatives', 'Trade the main perpetual market in small size'],
  ['options', 'Write or buy a small position in the main options vault'],
  ['rwa', 'Deposit into the main real-world-asset vault and hold the position'],
  ['basis', 'Open the funded basis position the vault strategy runs'],
  ['restaking', 'Restake through the main restaking vault'],
  ['staking', 'Stake through the main pool and hold the staking position'],
  ['insurance', 'Underwrite a small slice of the main cover pool'],
  ['payments', 'Route a real payment volume through the network each week'],
  ['launchpad', 'Take part in one live launch allocation on the pad'],
  ['indexes', 'Buy and hold the flagship index basket'],
  ['farm', 'Deposit into the main incentivised farm and keep it staked'],
  ['liquidity', 'Provide liquidity to the main incentivised pool'],
  ['bridge', 'Bridge real volume across the main corridors each week'],
  ['synthetics', 'Mint or trade a small synthetic position'],
  ['prediction', 'Trade small size in the most liquid open markets'],
  ['privacy', 'Run real shielded transactions through the main pool'],
  ['nft', 'List and trade a small volume on the marketplace'],
  ['card', 'Activate the card and route ordinary spending through it'],
  ['ai', 'Run the agent or model task the network rewards each week'],
];

const DEFAULT_ACTION = 'Deposit into the main product and keep the position open';

/** The farming action for a category, by the first word-group that matches, else the default. */
function actionFor(category: string | null): string {
  const c = (category ?? '').toLowerCase();
  for (const [key, action] of CATEGORY_ACTIONS) if (c.includes(key)) return action;
  return DEFAULT_ACTION;
}

/** The gas class of a chain, for cost estimates: mainnet, an L2 or sidechain, or the middle band. */
function gasLine(chain: string): string {
  if (chain === 'Ethereum') return 'Ethereum mainnet gas runs about $6-$15 per transaction at ordinary congestion';
  if (/arbitrum|base|optimism|zksync|linea|scroll|mantle|blast|mode|taiko|polygon|avalanche|bsc|bnb|solana|fantom|gnosis|celo|moonbeam|aurora|metis|boba/i.test(chain)) {
    return `Gas on ${chain} runs about $0.10-$1.50 per transaction`;
  }
  return `Gas on ${chain} runs about $1-$4 per transaction`;
}

/** The capital range a farm of this TVL tier is sized at. */
function capitalFor(tvl: number): string {
  if (tvl >= 1_000_000_000) return '$250-$500';
  if (tvl >= 250_000_000) return '$150-$300';
  if (tvl >= 50_000_000) return '$100-$200';
  if (tvl >= 10_000_000) return '$50-$100';
  return '$25-$50';
}

/** The hold window a farm of this maturity runs. */
function holdWeeks(age: number | null): number {
  if (age === null) return 6;
  if (age < 180) return 8;
  if (age < 365) return 6;
  return 4;
}

/**
 * The board's plan for one protocol: six concrete steps, each with its cost and its clock,
 * generated from the protocol's category, its primary chain, its TVL tier and its age.
 */
export function farmSteps(p: SnapshotProtocol, asOf: string): string[] {
  const action = actionFor(p.category);
  const primary = p.chains[0] ?? 'Ethereum';
  const capital = capitalFor(p.tvl_usd);
  const weeks = holdWeeks(ageDays(asOf, p.listed_at));
  const second = p.chains.length > 1 ? p.chains[1]! : null;
  const steps: string[] = [
    `Set up one fresh wallet for ${p.name} only, fund it from your main wallet, and keep the seed phrase offline. Setup takes about 10 minutes and costs no gas beyond the funding transfer.`,
    `${action} on ${primary}: commit ${capital} of capital in one position. ${gasLine(primary)}. Allow about 20 minutes for the first deposit and its confirmation.`,
    second === null
      ? `Deepen the same position: add about 25% more capital after the first week if the position tracks as expected, so the account shows a real, growing balance rather than a one-off touch. Cost: the same gas band as step 2.`
      : `Repeat the core action on ${second}, the protocol's second chain, with about half the first position's size, so activity is visible on two networks. ${gasLine(second)}.`,
    `Keep a weekly cadence for ${weeks} weeks: one qualifying interaction a week (a rebalance, a reward claim, a vote, or a small repeat of the core action), about 10 minutes each, at the same gas band as step 2. Skipped weeks are what thin out a snapshot-based allocation.`,
    `Hold the position for the full ${weeks}-week window. Check the protocol's points or rewards page only inside its official app, and never pay a third party to check eligibility or to claim on your behalf.`,
    `Keep a one-line farm log (date, action, transaction hash) for every step. When a token or points conversion is announced, claim only from the protocol's official announcement link and be ready to withdraw or sell within the first week after the claim opens.`,
  ];
  return steps;
}

// ------------------------------------------------------------------ the board

/** One board row: the gate's four fields, then the model's working, all of it derived above. */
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
  peer_count: number;
  peer_basis: string;
  multiple: number;
  gross_usd: number;
  odds: number;
  odds_parts: OddsParts;
  implied_value_usd: number;
  farm_steps: string[];
}

/** One live-token row for the dashboard's Live view: the market's own figures, never rescored. */
export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

/** The board: the ranked rows, the live set aside, and the counts the dashboard reports. */
export interface Radar {
  rows: BoardRow[];
  live: LiveRow[];
  peers: PeerModel;
  early_count: number;
}

/**
 * Build the radar from a snapshot: score every watchlist protocol and every launch candidate
 * below the floor, rank on implied value, and set the largest tokenised protocols aside as
 * the live view.
 */
export function buildRadar(snapshot: Snapshot): Radar {
  const watchlist = new Set(snapshot.watchlist);
  const peers = buildPeerModel(snapshot);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p] as const));

  const picked: SnapshotProtocol[] = [];
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) picked.push(p);
  }
  let earlyCount = 0;
  for (const p of snapshot.protocols) {
    if (watchlist.has(p.slug)) continue;
    if (p.tvl_usd >= snapshot.floor_usd) continue;
    if (!isLaunchCandidate(p)) continue;
    picked.push(p);
    earlyCount += 1;
  }

  const scored = picked.map((p) => {
    const pm = multipleFor(peers, p.category);
    const { odds, parts, age } = launchOdds(p, snapshot.as_of);
    const gross = Math.round(p.tvl_usd * pm.multiple);
    const implied = Math.max(1, Math.round(gross * odds));
    return { p, pm, odds, parts, age, gross, implied };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const rows: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    watchlist: watchlist.has(s.p.slug),
    peer_count: s.pm.peers,
    peer_basis: s.pm.basis,
    multiple: s.pm.multiple,
    gross_usd: s.gross,
    odds: s.odds,
    odds_parts: s.parts,
    implied_value_usd: s.implied,
    farm_steps: farmSteps(s.p, snapshot.as_of),
  }));

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, symbol: p.symbol, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, ratio: round4(p.mcap_usd! / p.tvl_usd) }));

  return { rows, live, peers, early_count: earlyCount };
}

// ------------------------------------------------------------------ board checks

/** The gate's conditions on a board file, checked here first so a bad board fails at build time. */
export function boardIssue(rows: ReadonlyArray<{ rank: number; slug: string; name: string; implied_value_usd: number; farm_steps: string[] }>, watchlist: readonly string[]): string | null {
  if (rows.length < 100 || rows.length > 4000) return `the board holds ${rows.length} rows, outside 100 to 4,000`;
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  let first: number | null = null;
  let allEqual = true;
  for (const [i, row] of rows.entries()) {
    if (row.rank !== i + 1) return `row ${i} carries rank ${row.rank}, not ${i + 1}`;
    if (typeof row.slug !== 'string' || row.slug.length === 0) return `row ${i} has no slug`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (typeof row.name !== 'string' || row.name.length === 0) return `row ${row.slug} has no name`;
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 1e14) return `row ${row.slug} has a bad implied value`;
    if (row.implied_value_usd > previous) return `row ${row.slug} breaks the non-increasing order`;
    if (first === null) first = row.implied_value_usd;
    else if (row.implied_value_usd !== first) allEqual = false;
    previous = row.implied_value_usd;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} has the wrong number of farm steps`;
    for (const step of row.farm_steps) {
      const len = typeof step === 'string' ? step.trim().length : 0;
      if (len < 20 || len > 600) return `row ${row.slug} has a farm step outside 20 to 600 characters`;
    }
  }
  if (allEqual) return 'every implied value on the board is the same';
  for (const slug of watchlist) if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  return null;
}

// ------------------------------------------------------------------ dashboard data

/** The object data.js hands the dashboard: the model, its constants, and both views' rows. */
export function radarData(snapshot: Snapshot, radar: Radar): Record<string, unknown> {
  const categoryMultiples = [...radar.peers.byCategory.values()]
    .sort((a, b) => (a.category < b.category ? -1 : 1))
    .map((pm) => ({ category: pm.category, peers: pm.peers, multiple: pm.multiple, basis: pm.basis }));
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    constants: {
      peer_min_full: PEER_MIN_FULL,
      peer_quantile: PEER_QUANTILE,
      ratio_cap_quantile: RATIO_CAP_QUANTILE,
      maturity_days: MATURITY_DAYS,
      unknown_age_score: UNKNOWN_AGE_SCORE,
      unknown_growth_score: UNKNOWN_GROWTH_SCORE,
      growth_floor: GROWTH_FLOOR,
      growth_cap: GROWTH_CAP,
      reach_chains: REACH_CHAINS,
      odds_weights: { base: ODDS_BASE, maturity: ODDS_MATURITY, growth: ODDS_GROWTH, reach: ODDS_REACH },
      odds_min: ODDS_MIN,
      odds_max: ODDS_MAX,
    },
    stats: {
      protocols: snapshot.protocols.length,
      watchlist_size: snapshot.watchlist.length,
      board_size: radar.rows.length,
      early_size: radar.early_count,
      live_size: radar.live.length,
      peer_count: radar.peers.peer_count,
      global_p25: radar.peers.global_p25,
      ratio_cap: radar.peers.ratio_cap,
    },
    category_multiples: categoryMultiples,
    rows: radar.rows,
    live: radar.live,
  };
}

/** data.js: the dashboard's whole data file, one deterministic script. */
export function dataScript(snapshot: Snapshot, radar: Radar): string {
  return `window.RadarData = ${JSON.stringify(radarData(snapshot, radar))};\n`;
}
