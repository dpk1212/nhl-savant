/**
 * Moneyline star sort. From 2026-12-28 (Dale's call).
 *
 * STAKES OFF from 2027-01-01 (Dale's call): ML_STAR_STAKES_DEFAULT is
 * false, so the rule keeps stamping what it would do and no stake
 * moves. Five sizing rules shipped Dec 27 – 29 on replays of the same
 * five weeks of games, and on the cards since, together, they were
 * −16.5u through Dec 31 (research/skill/373b_rules.py). Too few days
 * to judge any one of them, so all five record only and come back one
 * at a time on live results. This one, Dec 28 – 31:
 *   −4.6u (rescues 2-2, −1.7u on 11.5u; two-plus boost 1-3, −1.9u;
 *   single-wallet boost 1-2, −0.8u; one cancel that won).
 * Turn it back on with ML_STAR_STAKES_DEFAULT = true or env
 * ML_STAR_STAKES=1.
 *
 * The moneylines with at most one trusted wallet on the side are sorted
 * by how good the wallet behind them is in that sport. A wallet's level
 * in a sport is how far its graded moneyline results there sit above the
 * prices it paid, in luck swings, on 30 or more bets dated before the
 * morning (trustedList.js, star level). A star is a level of 2 or more.
 *
 *   STRONG, at 0     A card on the board at 0u with a star on the side,
 *                    trusted or not, and no star against: 3u under the
 *                    dog cap (oddsCap.js). Price -425 through +200, and
 *                    nothing staked against it: not the other side of
 *                    the moneyline, not the spread on the other team.
 *   STRONG, staked   The one trusted wallet on the side is a star and no
 *                    star is against: 1u more, to at most 3u, under the
 *                    dog cap. It never lowers a stake.
 *   ORDINARY         Everything else with a stake. Left as it is, so the
 *                    2u cap of mlWalletCount.js still holds it.
 *   WEAK             The one trusted wallet on the side is below its own
 *                    prices in the sport (level under 0 on 30 or more
 *                    bets): 0.
 *
 *   TWO-PLUS STAR    A staked card with two or more trusted wallets on
 *                    the side and a star on the side, trusted or not:
 *                    1u more, to at most 5u, under the dog cap. It
 *                    stacks on the agreement press and never lowers a
 *                    stake. A star against does not hold it, a weak
 *                    wallet among the trusted does not cancel it, and a
 *                    two-plus card at 0 is not rescued.
 *
 * Every sport a moneyline card is written in. The trusted count is the
 * one the card carries as v8_trustedListFor (trustedSideCount). A star
 * on both sides of a game counts on neither. A moneyline with two or
 * more trusted wallets on the side and no star is not read: the wallet
 * count and the agreement press size those.
 *
 * It runs after the agreement press, because the rescue acts on cards
 * the steps before it took to 0. Only the pile sort (mlSort.js) runs
 * after it, on the stake this step leaves. The rescue only
 * reads a card that is on the board (lock stage LOCKED, not superseded):
 * it does not open a side the board never showed. A new card is written
 * with the boost or the cancel, and the rescue comes from the reconcile
 * on the next scan, the same as the board score. Manual stake, an
 * operator kill, and the T-15 freeze win. Spreads and totals are not
 * read. A morning the list carries no levels moves nothing.
 *
 * Where it came from (research steps 326 to 326f). Graded moneyline
 * cards Nov 20 – Dec 27 under today's rules, levels walked forward.
 * Through Dec 19 a star on a side is read from the card's wallet stamps
 * and from its own tickets first seen 15 minutes or more before the
 * start; from Dec 20 the levels are frozen at Dec 19.
 *
 *   Rescue set, flat 1u               70-44, +20.7u on 114u
 *   Rescue set, 3u under the dog cap  +48.3u on 302u (16.0%)
 *     Nov 20 – Dec 12 +35.8u | Dec 13 – 18 +5.1u | Dec 19 – 24 +3.1u |
 *     Dec 25 – 27 +4.3u. Worst rescue day -13.0u. Days up 19, down 10.
 *   Every other 0u card of that kind  388-322, -38.9u flat
 *   One trusted wallet, staked:
 *     a star                          17-8, +22.3u on 60u
 *     ordinary                        75-46, +17.9u on 256u
 *     below its own prices            3-4, -7.6u on 17u
 *   The whole rule on the book        +56.7u on 298u more staked, the
 *                                     book's worst day unchanged at
 *                                     -14.0u
 *
 * This function on those cards gives the replay's answer on all 1,709
 * (research/skill/326h_parity.mjs). As wired, with the two guards the
 * replay did not have (the card has to be on the board, and no spread
 * stake on the other team), it moves 3 fewer: 111 rescues, 68-43,
 * +46.3u on 296u, and the whole rule is +54.7u on 292u more staked.
 *
 * With the level taken at the wallet's average price, which is what the
 * morning list stores, the rescue is 69-45, +44.5u at 3u, and the weak
 * set is 2-2, -3.3u.
 *
 * What is not proven. The levels and the bar of 2 were read on the same
 * cards the rule was then replayed on. The 3u size is Dale's call: the
 * return per unit held from 1u to 3u but the worst rescue day went from
 * -5.0u to -13.0u. Rescued favorites (-425 to -121) were flat: 31-16,
 * -1.0u at 3u. Where the star is the one trusted wallet the rescue was
 * 35-27, +10.2u at 3u and -5.7u in Nov 20 – Dec 12; where no trusted
 * wallet is on the side it was 35-17, +38.0u. The boost moves 18 cards
 * (11-7, +0.9u) and the cancel 7 cards (4 at the average price): those
 * two rest on the class records above, not on their own replay. 62 of
 * the 114 rescue cards are CBB.
 *
 * The two-plus star boost (research step 327, same cards and levels).
 * Staked moneylines with two or more trusted wallets, today's units:
 *
 *   a star on the side                26-8, +39.7u on 92u
 *   no star on the side               58-27, +61.6u on 238u
 *   The boost on top of the press     29 cards, 23-6, +9.1u on 28u more
 *     Nov 20 – Dec 12 +4.6u | Dec 13 – 18 +3.0u | Dec 19 – 24 +1.6u |
 *     Dec 25 – 27 -0.1u. Worst day -1.0u. 11 star wallets behind it, all
 *     at or above .500 on those cards.
 *
 * Not proven: it is 29 cards read on the days the bar was set on, the
 * gap to the no-star cards is about one luck swing on every graded
 * two-plus side, and NBA is 12-6. Two stars on one side is too rare to
 * read (4 staked cards, 3-1), and two trusted wallets at a level of 1 or
 * more were no better than one (21-14), so the count of stars is not
 * used: one is enough. A weak trusted wallet on a two-plus card did not
 * hurt it (13-2).
 *
 * Rollback: ML_STAR_STAKES_DEFAULT = false, or env ML_STAR_STAKES=0. The
 * class keeps stamping and no stake moves. The two-plus boost alone:
 * ML_STAR_TWO_PLUS_DEFAULT = false, or env ML_STAR_TWO_PLUS=0.
 */

import { oddsCap } from './oddsCap.js';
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
import { V13_ML_STAKE_TIER } from './v13MlPath.js';

export const ML_STAR_FROM = '2026-12-28';
export const ML_STAR_MARKET = 'ML';
/** A level of this or more is a star. */
export const ML_STAR_BAR = 2;
/** A lone trusted wallet with a level under this is weak. */
export const ML_STAR_WEAK_BELOW = 0;
/** The rule reads a side with this many trusted wallets or fewer. */
export const ML_STAR_MAX_TRUSTED = 1;
/** A rescued card, under the dog cap. */
export const ML_STAR_RESCUE_UNITS = 3;
/** Added to a staked strong card. */
export const ML_STAR_BOOST_UNITS = 1;
/** The boost stops here, under the dog cap. */
export const ML_STAR_BOOST_MAX = 3;
/** Added to a staked two-plus card with a star on the side. */
export const ML_STAR_TWO_PLUS_UNITS = 1;
/** The two-plus boost stops here, under the dog cap. */
export const ML_STAR_TWO_PLUS_MAX = 5;
export const ML_STAR_TWO_PLUS_DEFAULT = true;
/** The rescue reads prices from here... */
export const ML_STAR_MIN_ODDS = -425;
/** ...through here. */
export const ML_STAR_MAX_ODDS = 200;
export const ML_STAR_STAKES_DEFAULT = false;
export const ML_STAR_REASON = 'ml_star';
export const ML_STAR_RESCUED_BY = 'ml-star';
export const ML_STAR_MUTED_BY = 'ml-weak-record';
/** A rescue dropped at the write because the other side took a stake this scan. */
export const ML_STAR_HOLD_MUTED_BY = 'ml-other-side';
/** A rescued card shows as every other staked moneyline does. */
export const ML_STAR_STAKE_TIER = V13_ML_STAKE_TIER;

/** ML_STAR_FROM, or env ML_STAR_FROM (YYYY-MM-DD) for a dry run on an earlier slate. */
export function mlStarFrom() {
  const raw = globalThis.process?.env?.ML_STAR_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : ML_STAR_FROM;
}

/** False leaves the class stamping and moves no stake. */
export function mlStarStakes() {
  const raw = globalThis.process?.env?.ML_STAR_STAKES ?? null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
  }
  return ML_STAR_STAKES_DEFAULT;
}

/** False leaves two-plus cards out of the rule, as they were before the boost. */
export function mlStarTwoPlus() {
  const raw = globalThis.process?.env?.ML_STAR_TWO_PLUS ?? null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
  }
  return ML_STAR_TWO_PLUS_DEFAULT;
}

export function isMlStarLive(pickDate, market) {
  return typeof pickDate === 'string' && pickDate >= mlStarFrom()
    && isTrustedListLive(pickDate)
    && isMlStarListLive(pickDate)
    && normTrustedMarket(market) === ML_STAR_MARKET;
}

/** The rescue size for a price: 3u, or what the dog cap allows when that is less. */
export function mlStarRescueUnits(odds = null) {
  const american = odds == null || odds === '' ? NaN : Number(odds);
  return oddsCap(ML_STAR_RESCUE_UNITS, american);
}

/** A staked strong card: 1u more to at most 3u under the dog cap, never less than it has. */
export function mlStarBoostUnits(units, odds = null) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const american = odds == null || odds === '' ? NaN : Number(odds);
  return Math.max(pre, oddsCap(Math.min(ML_STAR_BOOST_MAX, pre + ML_STAR_BOOST_UNITS), american));
}

/** A staked two-plus card with a star on the side: 1u more to at most 5u under the dog cap, never less than it has. */
export function mlStarTwoPlusUnits(units, odds = null) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const american = odds == null || odds === '' ? NaN : Number(odds);
  return Math.max(pre, oddsCap(Math.min(ML_STAR_TWO_PLUS_MAX, pre + ML_STAR_TWO_PLUS_UNITS), american));
}

const round2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);

/**
 * `units` is the stake as every other moneyline step left it.
 * `opponentUnits` is the stake on the other side of the game.
 * `shipping` is true when the card is on the board: lock stage LOCKED
 * and not superseded. `created` is true on a card written for the first
 * time, which does not rescue.
 *
 * @returns {{
 *   action: 'RESCUE'|'BOOST'|'CANCEL'|'PASS'|'EXEMPT', applied: boolean, reason: string,
 *   cls: 'STRONG'|'ORDINARY'|'WEAK'|null,
 *   units: number, unitsPre: number, unitsRule: number, shadow: boolean,
 *   trusted: number, lone: number|null, best: number|null,
 *   for: string[], against: string[],
 * }}
 */
export function applyMlStar({
  units = 0,
  pickDate = null,
  sport = null,
  market = null,
  side = null,
  positions = null,
  odds = null,
  opponentUnits = 0,
  shipping = true,
  created = false,
  manual = false,
  killed = false,
  list = null,
} = {}) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const base = {
    applied: false,
    cls: null,
    units: pre,
    unitsPre: pre,
    unitsRule: pre,
    shadow: false,
    trusted: 0,
    lone: null,
    best: null,
    for: [],
    against: [],
  };
  const sp = normTrustedSport(sport);
  const mySide = String(side || '').toLowerCase();
  if (!isMlStarLive(pickDate, market) || !sp || (mySide !== 'home' && mySide !== 'away')) {
    return { ...base, action: 'EXEMPT', reason: 'not_live' };
  }
  if (!trustedListReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_list' };
  if (!mlStarReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_levels' };

  const tally = trustedSideCount({
    market: ML_STAR_MARKET, side: mySide, positions, sport: sp, list,
  });
  const levels = mlStarSideLevels({
    side: mySide, positions, sport: sp, list,
  });
  const starsFor = levels.for.filter((r) => r.z >= ML_STAR_BAR);
  const starsAgainst = levels.against.filter((r) => r.z >= ML_STAR_BAR);
  const trusted = tally.for.length;
  const loneLevel = trusted === 1 ? mlStarLevel(tally.for[0], sp, list) : null;
  const read = {
    ...base,
    trusted,
    lone: loneLevel ? round2(loneLevel.z) : null,
    best: levels.for.length ? round2(levels.for[0].z) : null,
    for: starsFor.map((r) => r.wallet),
    against: starsAgainst.map((r) => r.wallet),
  };
  if (trusted > ML_STAR_MAX_TRUSTED) {
    // Two or more trusted wallets. A staked card with a star on the side
    // is 1u up, to at most 5u, on top of whatever the agreement press
    // did. Nothing else about a two-plus card is read here.
    if (!(pre > 0) || !starsFor.length || !mlStarTwoPlus()) {
      return { ...read, action: 'PASS', reason: 'two_plus' };
    }
    const want = mlStarTwoPlusUnits(pre, odds);
    const rule = { ...read, cls: 'STRONG', unitsRule: want };
    if (manual === true) return { ...rule, action: 'PASS', reason: 'two_plus_manual_stake' };
    if (killed === true) return { ...rule, action: 'PASS', reason: 'two_plus_operator_kill' };
    if (want === pre) return { ...rule, action: 'PASS', reason: 'two_plus_at_max' };
    if (!mlStarStakes()) return { ...rule, action: 'PASS', reason: 'two_plus_stamp_only', shadow: true };
    return { ...rule, applied: true, units: want, action: 'BOOST', reason: 'two_plus_star' };
  }

  const staked = pre > 0;
  const loneStar = !!loneLevel && loneLevel.z >= ML_STAR_BAR;
  const loneWeak = !!loneLevel && loneLevel.z < ML_STAR_WEAK_BELOW;

  if (staked) {
    if (loneWeak) {
      const rule = { ...read, cls: 'WEAK', unitsRule: 0 };
      if (manual === true) return { ...rule, action: 'PASS', reason: 'weak_manual_stake' };
      if (killed === true) return { ...rule, action: 'PASS', reason: 'weak_operator_kill' };
      if (!mlStarStakes()) return { ...rule, action: 'PASS', reason: 'weak_stamp_only', shadow: true };
      return { ...rule, applied: true, units: 0, action: 'CANCEL', reason: 'weak' };
    }
    if (loneStar) {
      if (starsAgainst.length > 0) {
        return { ...read, cls: 'ORDINARY', action: 'PASS', reason: 'strong_star_against' };
      }
      const want = mlStarBoostUnits(pre, odds);
      const rule = { ...read, cls: 'STRONG', unitsRule: want };
      if (manual === true) return { ...rule, action: 'PASS', reason: 'strong_manual_stake' };
      if (killed === true) return { ...rule, action: 'PASS', reason: 'strong_operator_kill' };
      if (want === pre) return { ...rule, action: 'PASS', reason: 'strong_at_max' };
      if (!mlStarStakes()) return { ...rule, action: 'PASS', reason: 'strong_stamp_only', shadow: true };
      return { ...rule, applied: true, units: want, action: 'BOOST', reason: 'strong' };
    }
    return { ...read, cls: 'ORDINARY', action: 'PASS', reason: 'ordinary' };
  }

  // At 0. A star on the side, trusted or not, and none against.
  if (!starsFor.length) return { ...read, action: 'PASS', reason: 'no_star' };
  if (starsAgainst.length > 0) return { ...read, action: 'PASS', reason: 'star_against' };
  const american = odds == null || odds === '' ? NaN : Number(odds);
  if (!Number.isFinite(american)) return { ...read, cls: 'STRONG', action: 'PASS', reason: 'strong_no_price' };
  if (american < ML_STAR_MIN_ODDS || american > ML_STAR_MAX_ODDS) {
    return { ...read, cls: 'STRONG', action: 'PASS', reason: 'strong_price_out' };
  }
  const want = mlStarRescueUnits(american);
  const rule = { ...read, cls: 'STRONG', unitsRule: want };
  if (manual === true) return { ...rule, action: 'PASS', reason: 'strong_manual_stake' };
  if (killed === true) return { ...rule, action: 'PASS', reason: 'strong_operator_kill' };
  if (!(want > 0)) return { ...rule, action: 'PASS', reason: 'strong_price_out' };
  if (Number(opponentUnits) > 0) return { ...rule, unitsRule: 0, action: 'PASS', reason: 'strong_pick_against' };
  if (shipping !== true) return { ...rule, unitsRule: 0, action: 'PASS', reason: 'strong_off_board' };
  if (created === true) return { ...rule, action: 'PASS', reason: 'strong_new_card' };
  if (!mlStarStakes()) return { ...rule, action: 'PASS', reason: 'strong_stamp_only', shadow: true };
  return { ...rule, applied: true, units: want, action: 'RESCUE', reason: 'strong' };
}

/** True when the rule opened a 0u card this scan. */
export function mlStarRescued(policy) {
  return policy?.applied === true && policy.action === 'RESCUE' && policy.units > 0;
}

/** True when the rule raised a staked card this scan. */
export function mlStarBoosted(policy) {
  return policy?.applied === true && policy.action === 'BOOST';
}

/** True when the rule took a staked card to 0 this scan. */
export function mlStarCancelled(policy) {
  return policy?.applied === true && policy.action === 'CANCEL';
}

export const ML_STAR_STAMP_FIELDS = Object.freeze([
  'v8_mlStarAction',
  'v8_mlStarReason',
  'v8_mlStarClass',
  'v8_mlStarTrusted',
  'v8_mlStarLone',
  'v8_mlStarBest',
  'v8_mlStarFor',
  'v8_mlStarAgainst',
  'v8_mlStarUnits',
  'v8_unitsPreMlStar',
]);

/** The class and what the rule did, on every moneyline side from the first live date. */
export function mlStarStamp(policy) {
  if (!policy || policy.action === 'EXEMPT') return {};
  return {
    v8_mlStarAction: policy.action,
    v8_mlStarReason: policy.reason ?? null,
    v8_mlStarClass: policy.cls ?? null,
    v8_mlStarTrusted: Number.isFinite(Number(policy.trusted)) ? Number(policy.trusted) : 0,
    v8_mlStarLone: policy.lone ?? null,
    v8_mlStarBest: policy.best ?? null,
    v8_mlStarFor: Array.isArray(policy.for) ? policy.for : [],
    v8_mlStarAgainst: Array.isArray(policy.against) ? policy.against : [],
    v8_mlStarUnits: policy.units,
    v8_unitsPreMlStar: policy.unitsPre,
  };
}

/** True when the stamped read differs from this policy's: the action, the reason, or the class. */
export function mlStarStampMoved(sd, policy) {
  if (!policy || policy.action === 'EXEMPT') return false;
  return (sd?.v8_mlStarAction ?? null) !== policy.action
    || (sd?.v8_mlStarReason ?? null) !== policy.reason
    || (sd?.v8_mlStarClass ?? null) !== (policy.cls ?? null);
}
