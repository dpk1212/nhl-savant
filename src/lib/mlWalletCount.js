/**
 * Moneyline wallet count. From 2026-12-27 (Dale's call).
 *
 * STAKES OFF from 2027-01-01 (Dale's call): ML_WALLET_COUNT_STAKES_DEFAULT is
 * false, so the rule keeps stamping what it would do and no stake
 * moves. Five sizing rules shipped Dec 27 – 29 on replays of the same
 * five weeks of games, and on the cards since, together, they were
 * −16.5u through Dec 31 (research/skill/373b_rules.py). Too few days
 * to judge any one of them, so all five record only and come back one
 * at a time on live results. This one, Dec 27 – 31:
 *   −3.2u (the floor added 5-5, −0.2u on 12u; the cap took off 5.5u
 *   that went 4-1, +2.9u).
 * Turn it back on with ML_WALLET_COUNT_STAKES_DEFAULT = true or env
 * ML_WALLET_COUNT_STAKES=1.
 *
 * The size of a staked moneyline follows how many trusted wallets are on
 * the side. The count is the one the card already carries as
 * v8_trustedListFor (trustedList.js, trustedSideCount): wallets on this
 * morning's moneyline list, with 10 or more bets in the sport and up in
 * units there, on this side of the live moneyline positions. A wallet on
 * both sides counts on its larger ticket.
 *
 * NBA, NFL, CFB, and NHL moneylines only.
 *
 *   Two or more for   at least 3u, under the dog cap (oddsCap.js).
 *   One or none for   at most 2u.
 *
 * It does not open a side, rescue a 0, or take a stake to 0. It runs
 * after the skill rule and before the confirmation, on the stake the
 * V12+ disable leaves. The confirmation still reads the ladder stake
 * from before this rule, so what it cancels does not change. Manual
 * stake, an operator kill, and the T-15 freeze win. Spreads and totals
 * are not read. CBB, tennis, CS2, soccer, and every other sport are
 * read, stamped, and left. A morning the list did not build moves
 * nothing.
 *
 * Shipped with the skill rule's stakes turned off
 * (mlSkillRung.js, ML_SKILL_STAKES_DEFAULT = false).
 *
 * Where it came from (research steps 319i to 319q). Staked v13
 * moneylines and all other staked cards, Nov 20 – Dec 26, as staked:
 *
 *   Two or more for, every market   134-80, +76.2u on 522u (32% of the
 *                                   stake, 61% of the profit)
 *   One or none for                 333-236, +48.0u on 1,108u
 *   These four sports, moneylines:
 *     two or more for               67-31, +58.1u on 263u
 *     one or none, staked over 2u   22-19, −12.7u on 138u
 *
 * Replayed on the book as it ran (skill rule off, cap 2u, floor 3u under
 * the dog cap): +15.6u over the era on 33u less staked, +8.9u from
 * Dec 13, worst day −14.0u against −16.7u. By period: +6.7u Nov 20 –
 * Dec 12, +1.4u Dec 13 – 18, +2.3u Dec 19 – 24, +5.2u Dec 25 – 26.
 *
 * What is not proven. Two or more against one is about 1.5 luck swings
 * on moneylines, under the usual bar. The four sports were chosen on the
 * same data (the cap acts on 41 cards). The floor's gain is from before
 * Dec 13. In CBB and tennis a large one-wallet moneyline held up, which
 * is why they are left. Dale's call as a risk rule: the top sizes are
 * for plays more than one trusted wallet is on.
 *
 * Rollback: ML_WALLET_COUNT_STAKES_DEFAULT = false, or env
 * ML_WALLET_COUNT_STAKES=0. The count keeps stamping and no stake moves.
 */

import { oddsCap } from './oddsCap.js';
import {
  isTrustedListLive,
  normTrustedMarket,
  normTrustedSport,
  trustedListReady,
  trustedSideCount,
} from './trustedList.js';

export const ML_WALLET_COUNT_FROM = '2026-12-27';
export const ML_WALLET_COUNT_MARKET = 'ML';
/** Sports the rule sizes. Every other sport is read, stamped, and left. */
export const ML_WALLET_COUNT_SPORTS = Object.freeze(['NBA', 'NFL', 'CFB', 'NHL']);
/** This many trusted wallets on the side is "two or more". */
export const ML_WALLET_COUNT_MIN = 2;
/** At most this on a moneyline with fewer. */
export const ML_WALLET_COUNT_CAP_UNITS = 2;
/** At least this on a staked moneyline with two or more, under the dog cap. */
export const ML_WALLET_COUNT_FLOOR_UNITS = 3;
export const ML_WALLET_COUNT_STAKES_DEFAULT = false;
export const ML_WALLET_COUNT_REASON = 'ml_wallet_count';

/** ML_WALLET_COUNT_FROM, or env ML_WALLET_COUNT_FROM (YYYY-MM-DD) for a dry run on an earlier slate. */
export function mlWalletCountFrom() {
  const raw = globalThis.process?.env?.ML_WALLET_COUNT_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : ML_WALLET_COUNT_FROM;
}

/** False leaves the count stamping and moves no stake. */
export function mlWalletCountStakes() {
  const raw = globalThis.process?.env?.ML_WALLET_COUNT_STAKES ?? null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
  }
  return ML_WALLET_COUNT_STAKES_DEFAULT;
}

export function isMlWalletCountLive(pickDate, market) {
  return typeof pickDate === 'string' && pickDate >= mlWalletCountFrom()
    && isTrustedListLive(pickDate)
    && normTrustedMarket(market) === ML_WALLET_COUNT_MARKET;
}

/** The floor for a price: 3u, or what the dog cap allows when that is less. */
export function mlWalletCountFloor(odds = null) {
  const american = odds == null || odds === '' ? NaN : Number(odds);
  return oddsCap(ML_WALLET_COUNT_FLOOR_UNITS, american);
}

/**
 * `units` is the stake as the skill rule left it.
 *
 * @returns {{
 *   action: 'FLOOR'|'CAP'|'PASS'|'EXEMPT', applied: boolean, reason: string,
 *   units: number, unitsPre: number, unitsRule: number, shadow: boolean,
 *   for: string[], against: string[], count: number,
 * }}
 */
export function applyMlWalletCount({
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
    units: pre,
    unitsPre: pre,
    unitsRule: pre,
    shadow: false,
    for: [],
    against: [],
    count: 0,
  };
  const sp = normTrustedSport(sport);
  const mySide = String(side || '').toLowerCase();
  if (!isMlWalletCountLive(pickDate, market) || !sp || (mySide !== 'home' && mySide !== 'away')) {
    return { ...base, action: 'EXEMPT', reason: 'not_live' };
  }
  if (!trustedListReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_list' };
  const tally = trustedSideCount({
    market: ML_WALLET_COUNT_MARKET, side: mySide, positions, sport: sp, list,
  });
  const read = {
    ...base, for: tally.for, against: tally.against, count: tally.for.length,
  };
  const twoPlus = read.count >= ML_WALLET_COUNT_MIN;
  const label = twoPlus ? 'two_plus' : 'under_two';
  if (!ML_WALLET_COUNT_SPORTS.includes(sp)) return { ...read, action: 'PASS', reason: `${label}_sport_left` };
  const floor = twoPlus ? mlWalletCountFloor(odds) : 0;
  const want = twoPlus
    ? (pre > 0 ? Math.max(pre, floor) : pre)
    : Math.min(pre, ML_WALLET_COUNT_CAP_UNITS);
  const rule = { ...read, unitsRule: want };
  if (manual === true) return { ...rule, action: 'PASS', reason: `${label}_manual_stake` };
  if (killed === true) return { ...rule, action: 'PASS', reason: `${label}_operator_kill` };
  if (!(pre > 0)) return { ...rule, action: 'PASS', reason: `${label}_no_stake` };
  if (want === pre) {
    return { ...rule, action: 'PASS', reason: twoPlus ? 'two_plus_at_floor' : 'under_two_at_cap' };
  }
  if (!mlWalletCountStakes()) return { ...rule, action: 'PASS', reason: `${label}_stamp_only`, shadow: true };
  return {
    ...rule,
    applied: true,
    units: want,
    action: twoPlus ? 'FLOOR' : 'CAP',
    reason: label,
  };
}

export const ML_WALLET_COUNT_STAMP_FIELDS = Object.freeze([
  'v8_mlWalletCountAction',
  'v8_mlWalletCountReason',
  'v8_mlWalletCountFor',
  'v8_mlWalletCountUnits',
  'v8_unitsPreMlWalletCount',
]);

/** The count and what the rule did, on every moneyline side from the first live date. */
export function mlWalletCountStamp(policy) {
  if (!policy || policy.action === 'EXEMPT') return {};
  return {
    v8_mlWalletCountAction: policy.action,
    v8_mlWalletCountReason: policy.reason ?? null,
    v8_mlWalletCountFor: Number.isFinite(Number(policy.count)) ? Number(policy.count) : 0,
    v8_mlWalletCountUnits: policy.units,
    v8_unitsPreMlWalletCount: policy.unitsPre,
  };
}
