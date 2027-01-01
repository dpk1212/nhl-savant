/**
 * Moneyline consensus tier. From 2027-01-01 (Dale's call).
 *
 * 4u and up on a moneyline has two doors: the ladder sized the card
 * there itself, or the trusted wallets are stacked on the side.
 *
 * The count is every wallet on this morning's moneyline list that is
 * trusted, on this side of the live moneyline positions, minus the ones
 * on the other side (trustedList.js, trustedSideCount with `any`). It
 * has no sport filter: a trusted wallet counts whatever it has bet in
 * the sport. That is wider than the ladder's count (v8_v13MlMargin, 10
 * or more moneyline bets in the sport) and the list count
 * (v8_trustedListMargin, also up in units there). A wallet on both
 * sides counts on its larger ticket.
 *
 * NHL, NBA, NFL, CFB, and CS2 moneylines only.
 *
 *   UP     Net +4 or more on a staked card: at least 4u, under the dog
 *          cap (oddsCap.js). It never lowers a stake.
 *   HOLD   Net under +4, the card is at 4u or more, and the ladder
 *          itself (v13MlPath.js, v8_v13MlUnits) staked it under 4u: 3u.
 *          The steps after the ladder lifted it there: the board score,
 *          the wallet count, the agreement press, the star sort, the
 *          pile sort.
 *   LEFT   Everything else: a card the ladder sized at 4u or more, every
 *          card under 4u with a net under +4, every card at 0, and a
 *          card the star + net rescue opened this scan (mlStar.js),
 *          which stays at its 2u whatever the net.
 *
 * It does not open a side, rescue a 0, or take a stake to 0. It runs
 * last on a moneyline, after the pile sort, on the stake every step
 * before it leaves. The steps before it keep running and keep their
 * stamps; this step is their ceiling. Manual stake, an operator kill,
 * and the T-15 freeze win. Spreads and totals are not read. CBB, tennis,
 * soccer, and every other sport are read, stamped, and left. A morning
 * the list did not build moves nothing.
 *
 * Where it came from (research steps 378 to 385).
 *
 * Every moneyline side a tracked wallet bet, Oct 1 – Dec 30, at the
 * price the wallets paid, NHL, NBA, NFL, and CFB, wins above the price
 * per 100 sides (pt), Oct 1–Nov 19 | Nov 20–Dec 12 | Dec 13–30:
 *     net +4 or more   67-23, +17pt    +18pt | +15pt | +16pt
 *     net +3           87-54,  +7pt     +2pt | +15pt | +9pt
 *     net +1           372-313, +1pt    +4pt | −6pt | +5pt
 *
 * Our staked moneyline cards, the five sports, Nov 23 – Dec 30, flat.
 * Three counts, because the live count cannot be re-run: an estimate of
 * this count (the stamped ladder wallets plus the trusted tickets the
 * sport filter dropped), the ladder's stamped count, the research
 * ticket count:
 *     net +4 or more   33-6 | 26-2 | 29-7
 *     net +3           24-25 | 29-26 | 19-11
 *     net +2           60-45 | 54-43 | 37-29
 *     net +1           54-34 | 68-42 | 50-35
 *   and on the count the confirmation stamps live (v8_mlConfirmLead,
 *   any sport, Dec 22 – 31): net +4 or more 5-2.
 *   Under +4 the count does not sort our staked cards. A 2u cap on
 *   every card under +3 was built first and dropped: against the steps
 *   that now size those cards it was −18.6u to −22.7u on the replay.
 *
 * The two moves on three books (research/skill/385a_top_tier_design.py):
 * the cards as they ran Nov 23 – Dec 30, the same games under today's
 * full chain (step 343 replay, to Dec 27), and the live count on the
 * cards as they ran Dec 22 – 31. Estimate | stamped | tickets:
 *
 *   UP      as ran          +22.2u | +17.4u | +14.9u  (27 cards, 25-2)
 *           today's chain    +4.9u |  +4.6u |  +2.0u
 *           live count       +3.5u  (4 cards, 4-0)
 *   HOLD    as ran           +2.2u |  +1.5u |  +1.8u  (14 cards, 8-6)
 *           today's chain    −5.2u | −10.0u |  −7.0u
 *           live count       +1.9u  (12 cards, 6-6)
 *   BOTH    as ran          +24.4u | +18.9u | +16.6u
 *           today's chain    −0.3u |  −5.4u |  −5.0u
 *           live count       +5.4u
 *
 *   4u and up, as ran (estimate)   31-13, +24.7u on 182u → 48-9, +87.1u
 *                                  on 234u
 *   4u and up, live count          9-8, −8.4u on 71u → 7-2, +13.3u on 39u
 *   Who was at 4u and up as ran: ladder-sized 21-6, +30.3u on 113u;
 *   lifted there with net +4 or more 2-1; lifted there under +4 8-6,
 *   −8.6u on 56u. Moneylines at 4u and up Nov 20 – Dec 31, every sport:
 *   ladder-sized 43-17, +45.3u on 246u; lifted 12-10, −10.0u on 88.5u
 *   (step 373).
 *
 * What is not proven. Every number is on the games the lines were read
 * on. The hold is split: up on the cards as they ran and on the live
 * count, down on the replay of today's chain, which grades the lifting
 * rules on the games they were fitted on. The held cards land at 3u and
 * the best 3u cards are promoted out, so the 3u to 3.5u tier reads
 * worse after this rule (live count: 12-9, −2.3u to 14-15, −18.6u); 3u
 * and up together on the live count goes from −10.7u to −5.3u. The +4
 * edge was thinner in the last window (every card at +4 or more:
 * 24-4 | 14-3 | 8-4 over Nov 23–Dec 12 | Dec 13–21 | Dec 22–30). About
 * half the cards UP raises are favorites of −201 or heavier (13-1 on
 * the estimate); a 4u loss there costs three wins. Cards at +4 or more
 * that the system left at 0 were flat (13-5 at heavy prices, +1pt), so
 * a 0 is not opened. Football is in on Dale's call: 7-1 at +4 or more
 * on the estimate. Tennis and soccer are left: soccer runs the other
 * way. The 6u team cap (spread plus moneyline on one team) is applied
 * by the spread step on the next scan, the same as the wallet count
 * floor.
 *
 * Rollback: ML_CONSENSUS_STAKES_DEFAULT = false, or env
 * ML_CONSENSUS_STAKES=0. The count keeps stamping and no stake moves.
 * One move alone: ML_CONSENSUS_UP=0 or ML_CONSENSUS_HOLD=0 (or the two
 * _DEFAULT constants).
 */

import { oddsCap } from './oddsCap.js';
import {
  isTrustedListLive,
  normTrustedMarket,
  normTrustedSport,
  trustedListReady,
  trustedSideCount,
} from './trustedList.js';

export const ML_CONSENSUS_FROM = '2027-01-01';
export const ML_CONSENSUS_MARKET = 'ML';
/** Sports the rule sizes. Every other sport is read, stamped, and left. */
export const ML_CONSENSUS_SPORTS = Object.freeze(['NHL', 'NBA', 'NFL', 'CFB', 'CS2']);
/** A side with a net count of this or more is the top tier. */
export const ML_CONSENSUS_TOP = 4;
/** The top tier: at least this on a staked side at ML_CONSENSUS_TOP or more, under the dog cap. */
export const ML_CONSENSUS_TOP_UNITS = 4;
/** A lifted card under ML_CONSENSUS_TOP is held here. */
export const ML_CONSENSUS_HOLD_UNITS = 3;
export const ML_CONSENSUS_STAKES_DEFAULT = true;
export const ML_CONSENSUS_UP_DEFAULT = true;
export const ML_CONSENSUS_HOLD_DEFAULT = true;
export const ML_CONSENSUS_REASON = 'ml_consensus';

function envSwitch(name, fallback) {
  const raw = globalThis.process?.env?.[name] ?? null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
  }
  return fallback;
}

/** ML_CONSENSUS_FROM, or env ML_CONSENSUS_FROM (YYYY-MM-DD) for a dry run on an earlier slate. */
export function mlConsensusFrom() {
  const raw = globalThis.process?.env?.ML_CONSENSUS_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : ML_CONSENSUS_FROM;
}

/** False leaves the count stamping and moves no stake. */
export function mlConsensusStakes() {
  return envSwitch('ML_CONSENSUS_STAKES', ML_CONSENSUS_STAKES_DEFAULT);
}

/** False leaves the move up stamping only. */
export function mlConsensusUpOn() {
  return envSwitch('ML_CONSENSUS_UP', ML_CONSENSUS_UP_DEFAULT);
}

/** False leaves the hold stamping only. */
export function mlConsensusHoldOn() {
  return envSwitch('ML_CONSENSUS_HOLD', ML_CONSENSUS_HOLD_DEFAULT);
}

export function isMlConsensusLive(pickDate, market) {
  return typeof pickDate === 'string' && pickDate >= mlConsensusFrom()
    && isTrustedListLive(pickDate)
    && normTrustedMarket(market) === ML_CONSENSUS_MARKET;
}

/** The top tier size for a price: 4u, or what the dog cap allows when that is less. */
export function mlConsensusTopUnits(odds = null) {
  const american = odds == null || odds === '' ? NaN : Number(odds);
  return oddsCap(ML_CONSENSUS_TOP_UNITS, american);
}

/**
 * `units` is the stake as the pile sort left it. `ladderUnits` is the
 * stake the moneyline ladder itself set (what the card carries as
 * v8_v13MlUnits: 0 when the ladder did not stake the side). With no
 * ladder number the hold does not act.
 *
 * @returns {{
 *   action: 'UP'|'HOLD'|'PASS'|'EXEMPT', applied: boolean, reason: string,
 *   level: 'TOP'|'UNDER'|null, ladderUnits: number|null,
 *   units: number, unitsPre: number, unitsRule: number, shadow: boolean,
 *   for: string[], against: string[], margin: number,
 * }}
 */
export function applyMlConsensus({
  units = 0,
  ladderUnits = null,
  pickDate = null,
  sport = null,
  market = null,
  side = null,
  positions = null,
  odds = null,
  manual = false,
  killed = false,
  rescued = false,
  list = null,
} = {}) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const ladder = ladderUnits == null || ladderUnits === '' || !Number.isFinite(Number(ladderUnits))
    ? null
    : Math.max(0, Number(ladderUnits));
  const base = {
    applied: false,
    level: null,
    ladderUnits: ladder,
    units: pre,
    unitsPre: pre,
    unitsRule: pre,
    shadow: false,
    for: [],
    against: [],
    margin: 0,
  };
  const sp = normTrustedSport(sport);
  const mySide = String(side || '').toLowerCase();
  if (!isMlConsensusLive(pickDate, market) || !sp || (mySide !== 'home' && mySide !== 'away')) {
    return { ...base, action: 'EXEMPT', reason: 'not_live' };
  }
  if (!trustedListReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_list' };
  const tally = trustedSideCount({
    market: ML_CONSENSUS_MARKET, side: mySide, positions, sport: sp, list, any: true,
  });
  const top = tally.margin >= ML_CONSENSUS_TOP;
  const label = top ? 'four_plus' : 'under_four';
  const read = {
    ...base, level: top ? 'TOP' : 'UNDER', for: tally.for, against: tally.against, margin: tally.margin,
  };
  if (!ML_CONSENSUS_SPORTS.includes(sp)) return { ...read, action: 'PASS', reason: `${label}_sport_left` };
  if (!top) {
    // Under +4 the only card this step moves is one lifted to 4u or more.
    if (pre < ML_CONSENSUS_TOP_UNITS) return { ...read, action: 'PASS', reason: 'under_four_left' };
    if (ladder == null) return { ...read, action: 'PASS', reason: 'under_four_no_ladder' };
    if (ladder >= ML_CONSENSUS_TOP_UNITS) return { ...read, action: 'PASS', reason: 'under_four_ladder_sized' };
  }
  // A card the star + net rescue opened this scan stays at the rescue's size.
  if (top && rescued === true) return { ...read, action: 'PASS', reason: 'four_plus_rescue_left' };
  // The move up never lowers a stake: a dog the cap holds under 4u keeps what it has.
  const want = top
    ? (pre > 0 ? Math.max(pre, mlConsensusTopUnits(odds)) : pre)
    : ML_CONSENSUS_HOLD_UNITS;
  const rule = { ...read, unitsRule: want };
  if (manual === true) return { ...rule, action: 'PASS', reason: `${label}_manual_stake` };
  if (killed === true) return { ...rule, action: 'PASS', reason: `${label}_operator_kill` };
  if (!(pre > 0)) return { ...rule, action: 'PASS', reason: `${label}_no_stake` };
  if (want === pre) return { ...rule, action: 'PASS', reason: 'four_plus_at_size' };
  if (!mlConsensusStakes() || !(top ? mlConsensusUpOn() : mlConsensusHoldOn())) {
    return { ...rule, action: 'PASS', reason: `${label}_stamp_only`, shadow: true };
  }
  return {
    ...rule,
    applied: true,
    units: want,
    action: top ? 'UP' : 'HOLD',
    reason: top ? 'four_plus' : 'under_four_lifted',
  };
}

/** True when the rule moved the stake this scan. */
export function mlConsensusMoved(policy) {
  return policy?.applied === true && (policy.action === 'UP' || policy.action === 'HOLD');
}

export const ML_CONSENSUS_STAMP_FIELDS = Object.freeze([
  'v8_mlConsensusAction',
  'v8_mlConsensusReason',
  'v8_mlConsensusFor',
  'v8_mlConsensusAgainst',
  'v8_mlConsensusMargin',
  'v8_mlConsensusLadderUnits',
  'v8_mlConsensusUnits',
  'v8_unitsPreMlConsensus',
]);

/** The count and what the rule did, on every moneyline side from the first live date. */
export function mlConsensusStamp(policy) {
  if (!policy || policy.action === 'EXEMPT') return {};
  return {
    v8_mlConsensusAction: policy.action,
    v8_mlConsensusReason: policy.reason ?? null,
    v8_mlConsensusFor: Array.isArray(policy.for) ? policy.for : [],
    v8_mlConsensusAgainst: Array.isArray(policy.against) ? policy.against : [],
    v8_mlConsensusMargin: Number.isFinite(Number(policy.margin)) ? Number(policy.margin) : 0,
    v8_mlConsensusLadderUnits: policy.ladderUnits ?? null,
    v8_mlConsensusUnits: policy.units,
    v8_unitsPreMlConsensus: policy.unitsPre,
  };
}

/** True when the stamped read differs from this policy's: the action, the reason, or the count. */
export function mlConsensusStampMoved(sd, policy) {
  if (!policy || policy.action === 'EXEMPT') return false;
  const had = sd?.v8_mlConsensusMargin == null ? null : Number(sd.v8_mlConsensusMargin);
  return (sd?.v8_mlConsensusAction ?? null) !== policy.action
    || (sd?.v8_mlConsensusReason ?? null) !== policy.reason
    || had !== policy.margin;
}
