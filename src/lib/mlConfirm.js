/**
 * Moneyline confirmation. From 2026-12-22 (Dale's call, 2026-12-21).
 *
 * A staked moneyline is read against two counts, both from the live
 * moneyline positions on the game (trustedList.js, mlConfirmSideCount).
 * A wallet holding both sides counts on neither.
 *
 *   trusted lead   wallets trusted on this morning's moneyline list on
 *                  the side, minus those on the other side. Any sport:
 *                  the wallet does not need 10 bets or a profit there.
 *   skilled        wallets whose sport read clears the bar, the same
 *                  wallets mlSkillRung.js counts.
 *
 *   FOR       trusted lead of 2 or more · more skilled for than against
 *   AGAINST   trusted lead under 0 · a skilled wallet against, none for
 *
 *   CONFIRMED   a FOR and no AGAINST
 *   OPPOSED     an AGAINST and no FOR
 *   PLAIN       everything else
 *
 * The rule. A moneyline that is not CONFIRMED, and that the ladder staked
 * under 3.5u before the skill rule, goes to 0. The NBA is left. A
 * CONFIRMED moneyline stays, and so does one the ladder staked at 3.5u
 * or more.
 *
 * Last of every size step on a moneyline, after the skill rule. It never
 * opens a side or adds a unit. Manual stake, an operator kill, and the
 * T-15 freeze win. Spreads and totals are not read. A morning the list
 * did not build, or carries no sport read, moves nothing. The card it
 * takes to 0 keeps grading, so its record stays readable.
 *
 * Where it came from (research steps 306 to 308). Staked moneylines, the
 * counts taken before T-15, stakes as the book runs with the skill rule:
 *
 *                     not confirmed, under 3.5u     every other moneyline
 *   Jul 12 – Oct 5    125-120, −6.3u on 456u        115-48, +102.4u on 711u
 *   Oct 6 – Nov 19    102-74, +7.7u on 342u         122-69, +72.1u on 618u
 *   Nov 20 – Dec 20   151-106, −19.1u on 392u       174-91, +150.1u on 774u
 *
 * The cards it cancels are flat, not losers: 56% wins at prices that
 * need 57%. The gain is in return on units and in win rate, not in
 * profit every period. Across 31 other reads the kept group was ahead of
 * its price in 90 of 93 slices and the cancelled group in 29 of 90. The
 * split holds in 8 of 11 sports. The NBA is the exception (not
 * confirmed, under 3.5u: 45-21, +26.4u on 135u, green in all four
 * halves), so it is left. Tennis, CS2, and LoL have no sport read, so
 * only a trusted lead of 2 confirms there.
 *
 * Rollback: ML_CONFIRM_STAKES_DEFAULT = false, or env ML_CONFIRM_STAKES=0.
 * The counts keep stamping and no stake moves.
 */

import {
  ML_SKILL_MARKET,
  mlConfirmSideCount,
  mlSkillReady,
  normTrustedMarket,
  normTrustedSport,
  trustedListReady,
} from './trustedList.js';

export const ML_CONFIRM_FROM = '2026-12-22';
/** Trusted wallets ahead by this many is a FOR. */
export const ML_CONFIRM_LEAD = 2;
/** More skilled wallets for than against by this many is a FOR. */
export const ML_CONFIRM_SKILL_AHEAD = 1;
/** A ladder stake of this many units or more stays, confirmed or not. */
export const ML_CONFIRM_KEEP_UNITS = 3.5;
/** Sports the rule reads and stamps and never changes. */
export const ML_CONFIRM_LEFT_SPORTS = Object.freeze(['NBA']);
export const ML_CONFIRM_STAKES_DEFAULT = true;
export const ML_CONFIRM_MUTED_BY = 'ml-unconfirmed';
export const ML_CONFIRM_REASON = 'ml_confirm';

/** ML_CONFIRM_FROM, or env ML_CONFIRM_FROM (YYYY-MM-DD) for a dry run on an earlier slate. */
export function mlConfirmFrom() {
  const raw = globalThis.process?.env?.ML_CONFIRM_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : ML_CONFIRM_FROM;
}

/** False leaves the counts stamping and moves no stake. */
export function mlConfirmStakes() {
  const raw = globalThis.process?.env?.ML_CONFIRM_STAKES ?? null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
  }
  return ML_CONFIRM_STAKES_DEFAULT;
}

export function isMlConfirmLive(pickDate, market) {
  return typeof pickDate === 'string' && pickDate >= mlConfirmFrom()
    && normTrustedMarket(market) === ML_SKILL_MARKET;
}

/** CONFIRMED, OPPOSED, or PLAIN from the two counts. */
export function mlConfirmTier(count) {
  const skillFor = count?.skillFor?.length ?? 0;
  const skillAgainst = count?.skillAgainst?.length ?? 0;
  const lead = Number(count?.lead) || 0;
  const isFor = lead >= ML_CONFIRM_LEAD || skillFor - skillAgainst >= ML_CONFIRM_SKILL_AHEAD;
  const isAgainst = lead < 0 || (skillAgainst > 0 && skillFor === 0);
  if (isFor && !isAgainst) return 'CONFIRMED';
  if (isAgainst && !isFor) return 'OPPOSED';
  return 'PLAIN';
}

/**
 * `units` is the stake as the skill rule left it. `ladderUnits` is the
 * stake before the skill rule; it is `units` when not given.
 *
 * @returns {{
 *   action: 'CANCEL'|'PASS'|'EXEMPT', applied: boolean, reason: string,
 *   units: number, unitsPre: number, ladderUnits: number, shadow: boolean,
 *   tier: 'CONFIRMED'|'OPPOSED'|'PLAIN'|null,
 *   trustedFor: string[], trustedAgainst: string[], lead: number,
 *   skillFor: string[], skillAgainst: string[], skillNet: number,
 * }}
 */
export function applyMlConfirm({
  units = 0,
  ladderUnits = null,
  pickDate = null,
  sport = null,
  market = null,
  side = null,
  positions = null,
  manual = false,
  killed = false,
  list = null,
} = {}) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const ladder = ladderUnits != null && Number.isFinite(Number(ladderUnits))
    ? Math.max(0, Number(ladderUnits))
    : pre;
  const base = {
    applied: false,
    units: pre,
    unitsPre: pre,
    ladderUnits: ladder,
    shadow: false,
    tier: null,
    trustedFor: [],
    trustedAgainst: [],
    lead: 0,
    skillFor: [],
    skillAgainst: [],
    skillNet: 0,
  };
  const sp = normTrustedSport(sport);
  const mySide = String(side || '').toLowerCase();
  if (!isMlConfirmLive(pickDate, market) || !sp || (mySide !== 'home' && mySide !== 'away')) {
    return { ...base, action: 'EXEMPT', reason: 'not_live' };
  }
  if (!trustedListReady(list) || !mlSkillReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_list' };
  const count = mlConfirmSideCount({ side: mySide, positions, sport: sp, list });
  const tier = mlConfirmTier(count);
  const read = {
    ...base,
    tier,
    trustedFor: count.trustedFor,
    trustedAgainst: count.trustedAgainst,
    lead: count.lead,
    skillFor: count.skillFor,
    skillAgainst: count.skillAgainst,
    skillNet: count.skillNet,
  };
  if (tier === 'CONFIRMED') return { ...read, action: 'PASS', reason: 'confirmed' };
  const label = tier.toLowerCase();
  if (ML_CONFIRM_LEFT_SPORTS.includes(sp)) return { ...read, action: 'PASS', reason: `${label}_sport_left` };
  if (ladder >= ML_CONFIRM_KEEP_UNITS) return { ...read, action: 'PASS', reason: `${label}_ladder_stake` };
  if (manual === true) return { ...read, action: 'PASS', reason: `${label}_manual_stake` };
  if (killed === true) return { ...read, action: 'PASS', reason: `${label}_operator_kill` };
  if (!(pre > 0)) return { ...read, action: 'PASS', reason: `${label}_no_stake` };
  if (!mlConfirmStakes()) return { ...read, action: 'PASS', reason: `${label}_stamp_only`, shadow: true };
  return {
    ...read,
    applied: true,
    units: 0,
    action: 'CANCEL',
    reason: label,
  };
}

export function mlConfirmMuted(policy) {
  return policy?.action === 'CANCEL';
}

/**
 * True when the rule cancels this card, or would if it held a stake: it
 * read a card at 0 that is not confirmed, in a sport it acts in, under
 * the ladder stake it keeps, with its stakes on. The star + net rescue
 * reads this so it does not reopen a board-muted card the confirmation
 * would take straight back to 0 (mlStar.js).
 */
export function mlConfirmWouldCancel(policy) {
  if (policy?.action === 'CANCEL') return true;
  return policy?.action === 'PASS'
    && typeof policy.reason === 'string'
    && policy.reason.endsWith('_no_stake')
    && mlConfirmStakes();
}

export const ML_CONFIRM_STAMP_FIELDS = Object.freeze([
  'v8_mlConfirmAction',
  'v8_mlConfirmReason',
  'v8_mlConfirmTier',
  'v8_mlConfirmTrustedFor',
  'v8_mlConfirmTrustedAgainst',
  'v8_mlConfirmLead',
  'v8_mlConfirmSkillFor',
  'v8_mlConfirmSkillAgainst',
  'v8_mlConfirmLadderUnits',
  'v8_mlConfirmUnits',
  'v8_unitsPreMlConfirm',
]);

/** The counts and what the rule did, on every moneyline side from the first live date. */
export function mlConfirmStamp(policy) {
  if (!policy || policy.action === 'EXEMPT') return {};
  return {
    v8_mlConfirmAction: policy.action,
    v8_mlConfirmReason: policy.reason ?? null,
    v8_mlConfirmTier: policy.tier ?? null,
    v8_mlConfirmTrustedFor: Array.isArray(policy.trustedFor) ? policy.trustedFor : [],
    v8_mlConfirmTrustedAgainst: Array.isArray(policy.trustedAgainst) ? policy.trustedAgainst : [],
    v8_mlConfirmLead: Number.isFinite(Number(policy.lead)) ? Number(policy.lead) : 0,
    v8_mlConfirmSkillFor: Array.isArray(policy.skillFor) ? policy.skillFor : [],
    v8_mlConfirmSkillAgainst: Array.isArray(policy.skillAgainst) ? policy.skillAgainst : [],
    v8_mlConfirmLadderUnits: policy.ladderUnits,
    v8_mlConfirmUnits: policy.units,
    v8_unitsPreMlConfirm: policy.unitsPre,
  };
}
