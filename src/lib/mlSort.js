/**
 * Moneyline pile sort. From 2026-12-29 (Dale's call).
 *
 * STAKES OFF from 2027-01-01 (Dale's call): ML_SORT_STAKES_DEFAULT is
 * false, so the rule keeps stamping what it would do and no stake
 * moves. Five sizing rules shipped Dec 27 – 29 on replays of the same
 * five weeks of games, and on the cards since, together, they were
 * −16.5u through Dec 31 (research/skill/373b_rules.py). Too few days
 * to judge any one of them, so all five record only and come back one
 * at a time on live results. This one, Dec 29 – 31:
 *   +0.9u (one boost that won; two cancels, 1-1).
 * Turn it back on with ML_SORT_STAKES_DEFAULT = true or env
 * ML_SORT_STAKES=1.
 *
 * The moneylines the steps before this one leave at 1u to 3u are most of
 * the moneyline stake and returned less than half of what the plays over
 * 3u did. This step sorts the single-wallet part of that pile by whether
 * a star is on the side (mlStar.js: a level of 2 or more in the sport,
 * trusted or not, read from the morning list).
 *
 *   THE PILE   A moneyline staked 1u through 3u after the star sort, at
 *              most one trusted wallet on the side (v8_trustedListFor),
 *              and not a heavy favorite (-201 or heavier).
 *   BOOST      A star on the side that is not the one trusted wallet,
 *              and no star against: 1u more, to at most 4u, under the
 *              dog cap (oddsCap.js). It never lowers a stake. A star
 *              rescue at 3u is one of these, so it becomes 4u.
 *   CANCEL     No star on the side, and the stake is exactly 1u, or the
 *              sport is CS2: 0. The card keeps grading.
 *   LEFT       Everything else: two or more trusted wallets, the one
 *              trusted wallet being the star itself, a no-star card at
 *              1.5u to 3u outside CS2, heavy favorites, and every card
 *              under 1u or over 3u.
 *
 * Every sport a moneyline card is written in. A star on both sides of a
 * game counts on neither. It runs after the star sort because it reads
 * the stake that step leaves, the rescue included. Manual stake, an
 * operator kill, and the T-15 freeze win. Spreads and totals are not
 * read. A morning the list carries no levels moves nothing.
 *
 * Where it came from (research steps 341 to 343). Staked moneyline cards
 * Nov 20 – Dec 27 under today's rules with the press, the star sort, and
 * the two-plus boost: 282-160, +223.4u on 1,102u (20.3%). The 1u to 3u
 * pile is 355 of the 442 cards and 69% of the stake: 214-141, +110.1u
 * on 764u (14.4%). Over 3u: 62-19, +111.0u on 335u (33.1%).
 *
 *   The pile by what is behind the card, today's units:
 *     single wallet + a second-wallet star   40-21, +64.5u on 151u
 *     two-plus, no agreement                 25-19, +22.4u on 112u
 *     single wallet, itself the star         27-25, +10.0u on 129u
 *     single wallet, no star                 50-46, +17.0u on 166u
 *       of those, at 1u or CS2               13-24, -16.7u on 44.5u
 *       the rest                             37-22, +33.7u on 121u
 *     heavy favorite                         69-28, -9.8u on 196u
 *
 *   This function on those cards (research/skill/343b_parity.mjs):
 *     Boost    43 cards, 28-15, +11.0u on 42u more staked
 *       Nov 20 – Dec 12 +12.4u | Dec 13 – 18 -2.0u | Dec 19 – 24 +0.8u |
 *       Dec 25 – 27 -0.2u
 *     Cancel   37 cards, 13-24, +16.7u on 44.5u less staked
 *       Nov 20 – Dec 12 +11.4u | Dec 13 – 18 +3.0u | Dec 19 – 24 +1.4u |
 *       Dec 25 – 27 +1.0u
 *     Both     80 cards, +27.7u on 2.5u less staked. Moneyline return
 *              20.3% to 22.8%. Better on 18 days, worse on 8. The book's
 *              worst day -14.4u to -13.4u.
 *
 * What is not proven. The groups were read on the same cards the rule
 * was then replayed on. The boost is a Nov 20 – Dec 12 result: its cards
 * are 3-5 since Dec 13, 35 of the 43 are 3u rescues (26-9), and the 2u
 * ones are 2-5. Most of those stars have levels built on tickets stored
 * at 50 cents; with those tickets repriced at the book's fair price the
 * boost is 22 cards, 12-10, +0.8u on 21u (step 342), and the cancel is
 * 41 cards, 17-24, +12.5u on 48.5u less. The cancel of single-wallet CS2
 * held on the earlier book (Oct 6 – Nov 19: 2-10, -17.1u on 23u). The
 * cancel of 1u cards did not show there either way (23-24, +0.1u on
 * 47u). Cancelling the whole no-star group would have cost 17.0u.
 *
 * Rollback: ML_SORT_STAKES_DEFAULT = false, or env ML_SORT_STAKES=0. The
 * rule keeps stamping and no stake moves. One half alone:
 * ML_SORT_BOOST=0 or ML_SORT_CANCEL=0 (or the two _DEFAULT constants).
 */

import { oddsCap } from './oddsCap.js';
import { ML_STAR_BAR } from './mlStar.js';
import {
  isMlStarListLive,
  isTrustedListLive,
  mlStarLevel,
  mlStarReady,
  mlStarSideLevels,
  normTrustedMarket,
  normTrustedSport,
  trustedListReady,
  trustedSideCount,
} from './trustedList.js';

export const ML_SORT_FROM = '2026-12-29';
export const ML_SORT_MARKET = 'ML';
/** The pile starts here... */
export const ML_SORT_MIN_UNITS = 1;
/** ...and ends here. */
export const ML_SORT_MAX_UNITS = 3;
/** The rule reads a side with this many trusted wallets or fewer. */
export const ML_SORT_MAX_TRUSTED = 1;
/** A price this heavy or heavier is left alone. */
export const ML_SORT_HEAVY_ODDS = -201;
/** Added to a pile card with a second-wallet star. */
export const ML_SORT_BOOST_UNITS = 1;
/** The boost stops here, under the dog cap. */
export const ML_SORT_BOOST_MAX = 4;
/** A no-star pile card at this stake is cancelled. */
export const ML_SORT_CANCEL_UNITS = 1;
/** A no-star pile card in one of these sports is cancelled at any pile stake. */
export const ML_SORT_CANCEL_SPORTS = Object.freeze(['CS2']);
export const ML_SORT_STAKES_DEFAULT = false;
export const ML_SORT_BOOST_DEFAULT = true;
export const ML_SORT_CANCEL_DEFAULT = true;
export const ML_SORT_REASON = 'ml_sort';
export const ML_SORT_MUTED_BY = 'ml-sort';

function envSwitch(name, fallback) {
  const raw = globalThis.process?.env?.[name] ?? null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
  }
  return fallback;
}

/** ML_SORT_FROM, or env ML_SORT_FROM (YYYY-MM-DD) for a dry run on an earlier slate. */
export function mlSortFrom() {
  const raw = globalThis.process?.env?.ML_SORT_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : ML_SORT_FROM;
}

/** False leaves the rule stamping and moves no stake. */
export function mlSortStakes() {
  return envSwitch('ML_SORT_STAKES', ML_SORT_STAKES_DEFAULT);
}

/** False leaves the boost stamping only. */
export function mlSortBoostOn() {
  return envSwitch('ML_SORT_BOOST', ML_SORT_BOOST_DEFAULT);
}

/** False leaves the cancel stamping only. */
export function mlSortCancelOn() {
  return envSwitch('ML_SORT_CANCEL', ML_SORT_CANCEL_DEFAULT);
}

export function isMlSortLive(pickDate, market) {
  return typeof pickDate === 'string' && pickDate >= mlSortFrom()
    && isTrustedListLive(pickDate)
    && isMlStarListLive(pickDate)
    && normTrustedMarket(market) === ML_SORT_MARKET;
}

/** A boosted pile card: 1u more to at most 4u under the dog cap, never less than it has. */
export function mlSortBoostUnits(units, odds = null) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const american = odds == null || odds === '' ? NaN : Number(odds);
  return Math.max(pre, oddsCap(Math.min(ML_SORT_BOOST_MAX, pre + ML_SORT_BOOST_UNITS), american));
}

const near = (a, b) => Math.abs(a - b) < 1e-9;

/**
 * `units` is the stake as the star sort left it.
 *
 * @returns {{
 *   action: 'BOOST'|'CANCEL'|'PASS'|'EXEMPT', applied: boolean, reason: string,
 *   group: 'SECOND_STAR'|'LONE_STAR'|'NO_STAR'|null,
 *   units: number, unitsPre: number, unitsRule: number, shadow: boolean,
 *   trusted: number, stars: string[], second: string[], against: string[],
 * }}
 */
export function applyMlSort({
  units = 0,
  pickDate = null,
  sport = null,
  market = null,
  side = null,
  positions = null,
  odds = null,
  manual = false,
  killed = false,
  list = null,
} = {}) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const base = {
    applied: false,
    group: null,
    units: pre,
    unitsPre: pre,
    unitsRule: pre,
    shadow: false,
    trusted: 0,
    stars: [],
    second: [],
    against: [],
  };
  const sp = normTrustedSport(sport);
  const mySide = String(side || '').toLowerCase();
  if (!isMlSortLive(pickDate, market) || !sp || (mySide !== 'home' && mySide !== 'away')) {
    return { ...base, action: 'EXEMPT', reason: 'not_live' };
  }
  if (!trustedListReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_list' };
  if (!mlStarReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_levels' };

  const tally = trustedSideCount({
    market: ML_SORT_MARKET, side: mySide, positions, sport: sp, list,
  });
  const levels = mlStarSideLevels({
    side: mySide, positions, sport: sp, list,
  });
  const trusted = tally.for.length;
  const lone = trusted === 1 ? tally.for[0] : null;
  const loneLevel = lone ? mlStarLevel(lone, sp, list) : null;
  const loneStar = !!loneLevel && loneLevel.z >= ML_STAR_BAR;
  const starsFor = levels.for.filter((r) => r.z >= ML_STAR_BAR).map((r) => r.wallet);
  const starsAgainst = levels.against.filter((r) => r.z >= ML_STAR_BAR).map((r) => r.wallet);
  const second = starsFor.filter((w) => w !== lone);
  const group = second.length ? 'SECOND_STAR' : (loneStar || starsFor.length) ? 'LONE_STAR' : 'NO_STAR';
  const read = {
    ...base, trusted, stars: starsFor, second, against: starsAgainst,
  };
  if (trusted > ML_SORT_MAX_TRUSTED) return { ...read, action: 'PASS', reason: 'two_plus' };
  if (!(pre > 0)) return { ...read, group, action: 'PASS', reason: 'no_stake' };
  if (pre < ML_SORT_MIN_UNITS - 1e-9) return { ...read, group, action: 'PASS', reason: 'under_pile' };
  if (pre > ML_SORT_MAX_UNITS + 1e-9) return { ...read, group, action: 'PASS', reason: 'over_pile' };
  const american = odds == null || odds === '' ? NaN : Number(odds);
  if (!Number.isFinite(american)) return { ...read, group, action: 'PASS', reason: 'no_price' };
  if (american <= ML_SORT_HEAVY_ODDS) return { ...read, group, action: 'PASS', reason: 'heavy_favorite' };

  if (group === 'SECOND_STAR') {
    if (starsAgainst.length > 0) return { ...read, group, action: 'PASS', reason: 'boost_star_against' };
    const want = mlSortBoostUnits(pre, american);
    const rule = { ...read, group, unitsRule: want };
    if (manual === true) return { ...rule, action: 'PASS', reason: 'boost_manual_stake' };
    if (killed === true) return { ...rule, action: 'PASS', reason: 'boost_operator_kill' };
    if (want === pre) return { ...rule, action: 'PASS', reason: 'boost_at_cap' };
    if (!mlSortStakes() || !mlSortBoostOn()) return { ...rule, action: 'PASS', reason: 'boost_stamp_only', shadow: true };
    return { ...rule, applied: true, units: want, action: 'BOOST', reason: 'second_star' };
  }

  if (group === 'NO_STAR') {
    const oneUnit = near(pre, ML_SORT_CANCEL_UNITS);
    const cutSport = ML_SORT_CANCEL_SPORTS.includes(sp);
    if (!oneUnit && !cutSport) return { ...read, group, action: 'PASS', reason: 'no_star_left' };
    const why = oneUnit ? 'one_unit' : 'sport';
    const rule = { ...read, group, unitsRule: 0 };
    if (manual === true) return { ...rule, action: 'PASS', reason: 'cancel_manual_stake' };
    if (killed === true) return { ...rule, action: 'PASS', reason: 'cancel_operator_kill' };
    if (!mlSortStakes() || !mlSortCancelOn()) return { ...rule, action: 'PASS', reason: 'cancel_stamp_only', shadow: true };
    return { ...rule, applied: true, units: 0, action: 'CANCEL', reason: why };
  }

  return { ...read, group, action: 'PASS', reason: 'lone_star' };
}

/** True when the rule raised a pile card this scan. */
export function mlSortBoosted(policy) {
  return policy?.applied === true && policy.action === 'BOOST';
}

/** True when the rule took a pile card to 0 this scan. */
export function mlSortCancelled(policy) {
  return policy?.applied === true && policy.action === 'CANCEL';
}

export const ML_SORT_STAMP_FIELDS = Object.freeze([
  'v8_mlSortAction',
  'v8_mlSortReason',
  'v8_mlSortGroup',
  'v8_mlSortSecond',
  'v8_mlSortUnits',
  'v8_unitsPreMlSort',
]);

/** The group and what the rule did, on every moneyline side from the first live date. */
export function mlSortStamp(policy) {
  if (!policy || policy.action === 'EXEMPT') return {};
  return {
    v8_mlSortAction: policy.action,
    v8_mlSortReason: policy.reason ?? null,
    v8_mlSortGroup: policy.group ?? null,
    v8_mlSortSecond: Array.isArray(policy.second) ? policy.second : [],
    v8_mlSortUnits: policy.units,
    v8_unitsPreMlSort: policy.unitsPre,
  };
}

/** True when the stamped read differs from this policy's: the action, the reason, or the group. */
export function mlSortStampMoved(sd, policy) {
  if (!policy || policy.action === 'EXEMPT') return false;
  return (sd?.v8_mlSortAction ?? null) !== policy.action
    || (sd?.v8_mlSortReason ?? null) !== policy.reason
    || (sd?.v8_mlSortGroup ?? null) !== (policy.group ?? null);
}
