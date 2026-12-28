/**
 * Moneyline skill. From 2026-12-19 (Dale's call).
 *
 * STAKES OFF from 2026-12-27 (Dale's call): ML_SKILL_STAKES_DEFAULT is
 * false, so the count below keeps stamping and no stake moves. On the
 * staked book its stake moves were worth +2.6u Dec 19 – 24 and −6.2u
 * Dec 25 – 26 (−3.6u in all, research/skill/319o_package.py), and the
 * added unit was part of what took one-wallet moneylines to 4u and 5u.
 * The moneyline wallet count (mlWalletCount.js) sizes in its place.
 * Turn it back on with ML_SKILL_STAKES_DEFAULT = true or env
 * ML_SKILL_STAKES=1.
 *
 * A wallet is skilled on a sport's moneylines when its sport read clears
 * the bar (trustedList.js): Pinnacle's fair line moved toward its earlier
 * moneylines in that sport after we first saw them, with the situation
 * taken out, on 8 or more taped bets, at 0.296 points or more after the
 * bets / (bets + 25) shrink. The wallet does not have to be trusted.
 *
 * On a staked moneyline the rule counts the skilled wallets on the side
 * and on the other side, from the live moneyline positions on the game.
 * A wallet on both sides counts on its larger ticket.
 *
 *   More for than against         1u more, to at most 5u.
 *   One or more against, none for at most 1u.
 *   Everything else               stays.
 *
 * It does not open a side, rescue a 0, or take a stake to 0. Last of
 * every size step on a moneyline, on the stake the V12+ disable leaves.
 * The 1u is added after the dog cap, as the spread agreement 1u is.
 * Manual stake, an operator kill, and the T-15 freeze win. Spreads and
 * totals are not read. A sport with no sharp-book tape has no skilled
 * wallet, so tennis, CS2, and LoL never move. A morning the list did not
 * build, or carries no sport read, moves nothing.
 *
 * Where it came from (research steps 294 to 296). Staked moneylines in
 * taped sports, the count taken before T-15:
 *   Nov 20 – Dec 19   more for 114-57, +86.7u on 350u; against with none
 *                     for 14-16, −13.5u on 64u; the rest 60-39, +6.6u.
 *   Oct 6 – Nov 19    (not used to find it) more for 98-45, +54.8u on
 *                     348u; against with none for 15-16, −3.4u on 80u.
 * Replayed on the book as it ran: +39.1u on the first window and +26.8u
 * on the second, nearly all of it from the added unit. Spreads did not
 * hold on the second window and are left out. The against side is about
 * 1.4 luck swings over both windows, which is why it is a cap and not 0.
 *
 * Switch: ML_SKILL_STAKES_DEFAULT, or env ML_SKILL_STAKES=0 / 1. Off,
 * the count keeps stamping and no stake moves.
 */

import {
  ML_SKILL_MARKET,
  mlSkillReady,
  mlSkillSideCount,
  normTrustedMarket,
  normTrustedSport,
} from './trustedList.js';

export const ML_SKILL_FROM = '2026-12-19';
/** More skilled wallets for than against by this many. */
export const ML_SKILL_AHEAD = 1;
export const ML_SKILL_ADD_UNITS = 1;
export const ML_SKILL_MAX_UNITS = 5;
export const ML_SKILL_CAP_UNITS = 1;
/** Off from 2026-12-27: the count stamps and no stake moves. */
export const ML_SKILL_STAKES_DEFAULT = false;
export const ML_SKILL_REASON = 'ml_skill';

/** ML_SKILL_FROM, or env ML_SKILL_FROM (YYYY-MM-DD) for a dry run on an earlier slate. */
export function mlSkillFrom() {
  const raw = globalThis.process?.env?.ML_SKILL_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : ML_SKILL_FROM;
}

/** False leaves the count stamping and moves no stake. */
export function mlSkillStakes() {
  const raw = globalThis.process?.env?.ML_SKILL_STAKES ?? null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
  }
  return ML_SKILL_STAKES_DEFAULT;
}

export function isMlSkillLive(pickDate, market) {
  return typeof pickDate === 'string' && pickDate >= mlSkillFrom()
    && normTrustedMarket(market) === ML_SKILL_MARKET;
}

/**
 * @returns {{
 *   action: 'ADD'|'CAP'|'PASS'|'EXEMPT', applied: boolean, reason: string,
 *   units: number, unitsPre: number, unitsRule: number, shadow: boolean,
 *   for: string[], against: string[], net: number,
 * }}
 */
export function applyMlSkillRung({
  units = 0,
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
  const base = {
    applied: false,
    units: pre,
    unitsPre: pre,
    unitsRule: pre,
    shadow: false,
    for: [],
    against: [],
    net: 0,
  };
  if (!isMlSkillLive(pickDate, market) || !normTrustedSport(sport)) {
    return { ...base, action: 'EXEMPT', reason: 'not_live' };
  }
  if (!mlSkillReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_list' };
  const count = mlSkillSideCount({ side, positions, sport, list });
  const read = { ...base, for: count.for, against: count.against, net: count.net };
  const ahead = count.net >= ML_SKILL_AHEAD;
  const unanswered = count.against.length > 0 && count.for.length === 0;
  if (!ahead && !unanswered) {
    return { ...read, action: 'PASS', reason: count.for.length || count.against.length ? 'level' : 'none' };
  }
  const label = ahead ? 'ahead' : 'against';
  const want = ahead
    ? (pre > 0 && pre < ML_SKILL_MAX_UNITS ? Math.min(ML_SKILL_MAX_UNITS, pre + ML_SKILL_ADD_UNITS) : pre)
    : Math.min(pre, ML_SKILL_CAP_UNITS);
  const rule = { ...read, unitsRule: want };
  if (manual === true) return { ...rule, action: 'PASS', reason: `${label}_manual_stake` };
  if (killed === true) return { ...rule, action: 'PASS', reason: `${label}_operator_kill` };
  if (!(pre > 0)) return { ...rule, action: 'PASS', reason: `${label}_no_stake` };
  if (want === pre) return { ...rule, action: 'PASS', reason: ahead ? 'ahead_at_max' : 'against_at_cap' };
  if (!mlSkillStakes()) return { ...rule, action: 'PASS', reason: `${label}_stamp_only`, shadow: true };
  return {
    ...rule,
    applied: true,
    units: want,
    action: ahead ? 'ADD' : 'CAP',
    reason: ahead ? 'ahead' : 'unanswered',
  };
}

export const ML_SKILL_STAMP_FIELDS = Object.freeze([
  'v8_mlSkillAction',
  'v8_mlSkillReason',
  'v8_mlSkillFor',
  'v8_mlSkillAgainst',
  'v8_mlSkillNet',
  'v8_mlSkillUnits',
  'v8_unitsPreMlSkill',
]);

/** The count and what the rule did, on every moneyline side from the first live date. */
export function mlSkillStamp(policy) {
  if (!policy || policy.action === 'EXEMPT') return {};
  return {
    v8_mlSkillAction: policy.action,
    v8_mlSkillReason: policy.reason ?? null,
    v8_mlSkillFor: Array.isArray(policy.for) ? policy.for : [],
    v8_mlSkillAgainst: Array.isArray(policy.against) ? policy.against : [],
    v8_mlSkillNet: Number.isFinite(Number(policy.net)) ? Number(policy.net) : 0,
    v8_mlSkillUnits: policy.units,
    v8_unitsPreMlSkill: policy.unitsPre,
  };
}
