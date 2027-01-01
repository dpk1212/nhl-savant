/**
 * Spread and total star sort. From 2026-12-29 (Dale's call).
 *
 * STAKES OFF from 2027-01-01 (Dale's call): ST_SORT_STAKES_DEFAULT is
 * false, so the rule keeps stamping what it would do and no stake
 * moves. Five sizing rules shipped Dec 27 – 29 on replays of the same
 * five weeks of games, and on the cards since, together, they were
 * −16.5u through Dec 31 (research/skill/373b_rules.py). Too few days
 * to judge any one of them, so all five record only and come back one
 * at a time on live results. This one, Dec 29 – 31:
 *   −9.1u (spread boosts 0-2, −2.0u; total boost 0-1, −1.0u; total
 *   cancels took off 6u that went 3-0, +6.1u).
 * Turn it back on with ST_SORT_STAKES_DEFAULT = true or env
 * ST_SORT_STAKES=1.
 *
 * The moneyline star (mlStar.js: a wallet's level of 2 or more on the
 * sport's moneylines, trusted or not, read from the morning list) also
 * sorts the spreads and totals we stake. This step runs last on every
 * spread and total and reads the stake the steps before it leave.
 *
 *   BOOST    A staked spread or total with a star on the side and no
 *            star against: 1u more, to at most 4u, under the dog cap
 *            (oddsCap.js). On a spread, the moneyline on the same team
 *            plus the spread stay at or under the 6u team cap
 *            (boardScore.js). It never lowers a stake.
 *   CANCEL   A staked spread or total that did not come from the trusted
 *            list path (stake tier LIST-SPREAD or LIST-TOTAL) and has no
 *            star on the side: 0. The card keeps grading. Today that is
 *            a board score rescue.
 *   LEFT     Everything else: a list-path stake with no star, a card
 *            with a star on both sides, a card at 0.
 *
 * The star is on the card's own market: a wallet holding this spread (or
 * this total, every line of the full game) whose moneyline level in the
 * sport is 2 or more. A wallet holding both sides counts on neither. A
 * star never rescues a card at 0: on the sides we do not stake the same
 * star lost (67-79). Manual stake, an operator kill, and the T-15 freeze
 * win. A morning the list carries no levels moves nothing.
 *
 * Where it came from (research step 344). Staked spreads and totals as
 * they ran, Nov 20 – Dec 27: 121-103, +18.0u on 487.5u.
 *
 *     a moneyline star on the side        24-6,  +29.5u on 62u
 *       spreads 11-3, totals 13-3; NBA 7-1, CBB 6-2, CFB 3-1, NFL 5-1,
 *       NHL 3-1
 *     list path, no star: spreads         40-31, +14.3u on 181u
 *     list path, no star: totals          27-25, -1.7u on 133u
 *     other paths, no star                30-41, -24.1u on 111.5u
 *       of those, board score rescues     24-35, -18.6u on 84u
 *
 *   This function on those cards (research/skill/345b_parity.mjs):
 *     Boost    28 cards, 22-6, +14.7u on 28u more staked
 *       Nov 20 – Dec 12 +10.4u | Dec 13 – 18 +3.3u | Dec 19 – 24 0.0u |
 *       Dec 25 – 27 +1.1u
 *     Cancel   71 cards, 30-41, +24.1u on 111.5u less staked
 *       Nov 20 – Dec 12 +6.7u | Dec 13 – 18 +3.3u | Dec 19 – 24 +4.2u |
 *       Dec 25 – 27 +10.0u
 *     Both     +38.8u on 83.5u less staked: +18.0u on 487.5u becomes
 *              +56.8u on 404u. Better on 20 days, worse on 10.
 *
 * What is not proven. The piles were read on the same cards the rule was
 * then replayed on: 30 star cards and 71 cancel cards over 38 days. Of
 * the 71, 12 came from paths that last staked a spread or a total on
 * Nov 21; the 59 board score rescues (from Dec 1) are 24-35, +18.6u on
 * 84u less, and were level through Dec 12 (12-12, +1.2u), so the cancel
 * that still fires is a Dec 13 – 27 result (12-23). The
 * earlier book (Oct 6 – Nov 19) had two star cards, so it says nothing.
 * The levels in the replay were rebuilt from the wallets' own tickets,
 * not read from each morning's list. A star built on spread bets or on
 * total bets did not carry (next bets 59-66 and, since Nov 20, 37-43),
 * and two or more trusted wallets did not sort either market. The
 * replay did not apply the 6u team cap, so a live boost can be smaller.
 *
 * Rollback: ST_SORT_STAKES_DEFAULT = false, or env ST_SORT_STAKES=0. The
 * rule keeps stamping and no stake moves. One half alone:
 * ST_SORT_BOOST=0 or ST_SORT_CANCEL=0 (or the two _DEFAULT constants).
 */

import { BOARD_SCORE_TEAM_CAP_UNITS } from './boardScore.js';
import { ML_STAR_BAR } from './mlStar.js';
import { oddsCap } from './oddsCap.js';
import {
  isMlStarListLive,
  isTrustedListLive,
  mlStarLevel,
  mlStarReady,
  normTrustedMarket,
  normTrustedSport,
  trustedListReady,
  trustedWalletId,
} from './trustedList.js';
import { TRUSTED_SPREAD_STAKE_TIER } from './trustedSpreadPath.js';
import { TRUSTED_TOTAL_STAKE_TIER } from './trustedTotalPath.js';

export const ST_SORT_FROM = '2026-12-29';
export const ST_SORT_MARKETS = Object.freeze(['SPREAD', 'TOTAL']);
/** The two sides of each market the rule reads. */
export const ST_SORT_SIDES = Object.freeze({
  SPREAD: Object.freeze(['home', 'away']),
  TOTAL: Object.freeze(['over', 'under']),
});
/** The stake tier the trusted list path writes, by market. */
export const ST_SORT_LIST_TIERS = Object.freeze({
  SPREAD: TRUSTED_SPREAD_STAKE_TIER,
  TOTAL: TRUSTED_TOTAL_STAKE_TIER,
});
/** Added to a staked card with a star on the side. */
export const ST_SORT_BOOST_UNITS = 1;
/** The boost stops here, under the dog cap. */
export const ST_SORT_BOOST_MAX = 4;
export const ST_SORT_STAKES_DEFAULT = false;
export const ST_SORT_BOOST_DEFAULT = true;
export const ST_SORT_CANCEL_DEFAULT = true;
export const ST_SORT_REASON = 'st_sort';
export const ST_SORT_MUTED_BY = 'st-sort';

function envSwitch(name, fallback) {
  const raw = globalThis.process?.env?.[name] ?? null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
  }
  return fallback;
}

/** ST_SORT_FROM, or env ST_SORT_FROM (YYYY-MM-DD) for a dry run on an earlier slate. */
export function stSortFrom() {
  const raw = globalThis.process?.env?.ST_SORT_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : ST_SORT_FROM;
}

/** False leaves the rule stamping and moves no stake. */
export function stSortStakes() {
  return envSwitch('ST_SORT_STAKES', ST_SORT_STAKES_DEFAULT);
}

/** False leaves the boost stamping only. */
export function stSortBoostOn() {
  return envSwitch('ST_SORT_BOOST', ST_SORT_BOOST_DEFAULT);
}

/** False leaves the cancel stamping only. */
export function stSortCancelOn() {
  return envSwitch('ST_SORT_CANCEL', ST_SORT_CANCEL_DEFAULT);
}

export function isStSortLive(pickDate, market) {
  return typeof pickDate === 'string' && pickDate >= stSortFrom()
    && isTrustedListLive(pickDate)
    && isMlStarListLive(pickDate)
    && ST_SORT_MARKETS.includes(normTrustedMarket(market));
}

/**
 * Every wallet with a moneyline star level in the sport on this side and
 * on the other side of one spread or total, from the live positions on
 * that market. A row with a market that is not this market is skipped.
 * A wallet holding both sides counts on neither.
 *
 * @returns {{
 *   for: { wallet: string, z: number, n: number }[],
 *   against: { wallet: string, z: number, n: number }[],
 *   both: string[],
 * }}
 */
export function stSortSideLevels({
  market, side, positions, sport = null, list = null,
} = {}) {
  const mkt = normTrustedMarket(market);
  const sides = ST_SORT_SIDES[mkt] || [];
  const mySide = String(side || '').toLowerCase();
  const out = { for: [], against: [], both: [] };
  if (!sides.includes(mySide)) return out;
  const held = new Map();
  for (const raw of positions || []) {
    const rowMarket = normTrustedMarket(raw?.marketType || raw?.market);
    if (rowMarket && rowMarket !== mkt) continue;
    const wallet = trustedWalletId(raw);
    const rowSide = String(raw?.side || '').toLowerCase();
    if (!wallet || !sides.includes(rowSide)) continue;
    const level = mlStarLevel(wallet, raw?.sport || sport, list);
    if (!level) continue;
    if (!held.has(wallet)) held.set(wallet, { sides: new Set(), level });
    const h = held.get(wallet);
    h.sides.add(rowSide);
    // A row without a sport reads the card's sport. The higher level is kept.
    if (level.z > h.level.z) h.level = level;
  }
  for (const [wallet, h] of held) {
    if (h.sides.size > 1) {
      out.both.push(wallet);
      continue;
    }
    const row = { wallet, z: h.level.z, n: h.level.n };
    if (h.sides.has(mySide)) out.for.push(row);
    else out.against.push(row);
  }
  const order = (a, b) => b.z - a.z || a.wallet.localeCompare(b.wallet);
  out.for.sort(order);
  out.against.sort(order);
  out.both.sort();
  return out;
}

/**
 * A boosted card: 1u more to at most 4u under the dog cap, never less
 * than it has. `sisterUnits` is the moneyline stake on the same team (a
 * spread only): the two stay at or under the team cap.
 */
export function stSortBoostUnits(units, odds = null, sisterUnits = null) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const american = odds == null || odds === '' ? NaN : Number(odds);
  let want = oddsCap(Math.min(ST_SORT_BOOST_MAX, pre + ST_SORT_BOOST_UNITS), american);
  const sister = Number(sisterUnits);
  if (sisterUnits != null && Number.isFinite(sister) && sister > 0) {
    want = Math.min(want, Math.max(0, BOARD_SCORE_TEAM_CAP_UNITS - sister));
  }
  return Math.max(pre, want);
}

/**
 * `units` is the stake as the steps before left it. `tier` is the stake
 * tier those steps wrote (v8_hcStakeTier) and `listStaked` is true when
 * the trusted list path staked the card this scan: either one makes it a
 * list-path stake. `sisterUnits` is the moneyline stake on the same team.
 *
 * @returns {{
 *   action: 'BOOST'|'CANCEL'|'PASS'|'EXEMPT', applied: boolean, reason: string,
 *   group: 'STAR'|'BOTH'|'NO_STAR'|null, listPath: boolean,
 *   units: number, unitsPre: number, unitsRule: number, shadow: boolean,
 *   stars: string[], against: string[],
 * }}
 */
export function applyStSort({
  units = 0,
  pickDate = null,
  sport = null,
  market = null,
  side = null,
  positions = null,
  odds = null,
  tier = null,
  listStaked = false,
  sisterUnits = null,
  manual = false,
  killed = false,
  list = null,
} = {}) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const base = {
    applied: false,
    group: null,
    listPath: false,
    units: pre,
    unitsPre: pre,
    unitsRule: pre,
    shadow: false,
    stars: [],
    against: [],
  };
  const sp = normTrustedSport(sport);
  const mkt = normTrustedMarket(market);
  const mySide = String(side || '').toLowerCase();
  if (!isStSortLive(pickDate, mkt) || !sp || !(ST_SORT_SIDES[mkt] || []).includes(mySide)) {
    return { ...base, action: 'EXEMPT', reason: 'not_live' };
  }
  if (!trustedListReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_list' };
  if (!mlStarReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_levels' };

  const levels = stSortSideLevels({
    market: mkt, side: mySide, positions, sport: sp, list,
  });
  const stars = levels.for.filter((r) => r.z >= ML_STAR_BAR).map((r) => r.wallet);
  const against = levels.against.filter((r) => r.z >= ML_STAR_BAR).map((r) => r.wallet);
  const group = stars.length ? (against.length ? 'BOTH' : 'STAR') : 'NO_STAR';
  const listPath = listStaked === true || tier === ST_SORT_LIST_TIERS[mkt];
  const read = {
    ...base, group, listPath, stars, against,
  };
  if (!(pre > 0)) return { ...read, action: 'PASS', reason: 'no_stake' };

  if (group === 'STAR') {
    const american = odds == null || odds === '' ? NaN : Number(odds);
    const want = stSortBoostUnits(pre, american, mkt === 'SPREAD' ? sisterUnits : null);
    const rule = { ...read, unitsRule: want };
    if (manual === true) return { ...rule, action: 'PASS', reason: 'boost_manual_stake' };
    if (killed === true) return { ...rule, action: 'PASS', reason: 'boost_operator_kill' };
    if (want === pre) return { ...rule, action: 'PASS', reason: 'boost_at_cap' };
    if (!stSortStakes() || !stSortBoostOn()) return { ...rule, action: 'PASS', reason: 'boost_stamp_only', shadow: true };
    return { ...rule, applied: true, units: want, action: 'BOOST', reason: 'star' };
  }

  if (group === 'NO_STAR') {
    if (listPath) return { ...read, action: 'PASS', reason: 'list_path_left' };
    const rule = { ...read, unitsRule: 0 };
    if (manual === true) return { ...rule, action: 'PASS', reason: 'cancel_manual_stake' };
    if (killed === true) return { ...rule, action: 'PASS', reason: 'cancel_operator_kill' };
    if (!stSortStakes() || !stSortCancelOn()) return { ...rule, action: 'PASS', reason: 'cancel_stamp_only', shadow: true };
    return { ...rule, applied: true, units: 0, action: 'CANCEL', reason: 'no_star' };
  }

  return { ...read, action: 'PASS', reason: 'star_both_sides' };
}

/** True when the rule raised a card this scan. */
export function stSortBoosted(policy) {
  return policy?.applied === true && policy.action === 'BOOST';
}

/** True when the rule took a card to 0 this scan. */
export function stSortCancelled(policy) {
  return policy?.applied === true && policy.action === 'CANCEL';
}

export const ST_SORT_STAMP_FIELDS = Object.freeze([
  'v8_stSortAction',
  'v8_stSortReason',
  'v8_stSortGroup',
  'v8_stSortStars',
  'v8_stSortUnits',
  'v8_unitsPreStSort',
]);

/** The group and what the rule did, on every spread and total side from the first live date. */
export function stSortStamp(policy) {
  if (!policy || policy.action === 'EXEMPT') return {};
  return {
    v8_stSortAction: policy.action,
    v8_stSortReason: policy.reason ?? null,
    v8_stSortGroup: policy.group ?? null,
    v8_stSortStars: Array.isArray(policy.stars) ? policy.stars : [],
    v8_stSortUnits: policy.units,
    v8_unitsPreStSort: policy.unitsPre,
  };
}

/** True when the stamped read differs from this policy's: the action, the reason, or the group. */
export function stSortStampMoved(sd, policy) {
  if (!policy || policy.action === 'EXEMPT') return false;
  return (sd?.v8_stSortAction ?? null) !== policy.action
    || (sd?.v8_stSortReason ?? null) !== policy.reason
    || (sd?.v8_stSortGroup ?? null) !== (policy.group ?? null);
}
