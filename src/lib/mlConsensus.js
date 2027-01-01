/**
 * Moneyline consensus tier. From 2027-01-01 (Dale's call).
 *
 * The top sizes on a moneyline go to the sides the trusted wallets are
 * stacked on. The count is every wallet on this morning's moneyline list
 * that is trusted, on this side of the live moneyline positions, minus
 * the ones on the other side (trustedList.js, trustedSideCount with
 * `any`). It has no sport filter: a trusted wallet counts whatever it
 * has bet in the sport. That is wider than the ladder's count
 * (v8_v13MlMargin, 10 or more moneyline bets in the sport) and the list
 * count (v8_trustedListMargin, also up in units there). A wallet on both
 * sides counts on its larger ticket.
 *
 * NHL, NBA, NFL, CFB, and CS2 moneylines only.
 *
 *   Net under +3      at most 2u.
 *   Net +3            left as it is.
 *   Net +4 or more    at least 3u on a staked card, under the dog cap
 *                     (oddsCap.js).
 *
 * It does not open a side, rescue a 0, take a stake to 0, or push a card
 * past 3u. It runs last on a moneyline, after the pile sort, on the
 * stake every step before it leaves, so the cap also holds the wallet
 * count floor, the agreement press, the star boost and rescue, and the
 * pile boost to 2u on a side under +3. Manual stake, an operator kill,
 * and the T-15 freeze win. Spreads and totals are not read. CBB, tennis,
 * soccer, and every other sport are read, stamped, and left. A morning
 * the list did not build moves nothing.
 *
 * Where it came from (research steps 378 to 380). Every moneyline side a
 * tracked wallet bet, Oct 1 – Dec 30, at the price the wallets paid,
 * tickets first seen 15 minutes or more before the start, wins above
 * the price per 100 sides (pt):
 *
 *   NHL, NBA, NFL, CFB together      Oct 1–Nov 19 | Nov 20–Dec 12 | Dec 13–30
 *     net +1          372-313,  +1pt     +4pt | −6pt | +5pt
 *     net +2          189-158,  −1pt     +1pt | +4pt | −10pt
 *     net +3           87-54,   +7pt     +2pt | +15pt | +9pt
 *     net +4 or more   67-23,  +17pt    +18pt | +15pt | +16pt
 *     net −3 or worse  71-147, −12pt     −8pt | −17pt | −14pt
 *   CS2 net +3 or more 21-9, +10pt. Soccer 26-17, −6pt (it runs the
 *   other way). Tennis reached +3 on 2 sides.
 *
 *   A wallet's own record in the sport, its star level, steam, and the
 *   dollars behind the side did not sort these sides on top of the
 *   count. The trusted wallets the sport filter drops do: sides where
 *   they are net +2 or more went 45-26, +12pt (NHL and NBA).
 *
 * Replayed on the book as it ran, moneyline cards Nov 23 – Dec 30, with
 * an estimate of this count (the stamped ladder wallets plus the trusted
 * tickets the sport filter dropped), Nov 23–Dec 12 | Dec 13–30:
 *
 *   NHL, NBA, NFL, CFB, CS2   116 cards moved, +13.3u on 97u less staked
 *                             (+4.7u | +8.6u). Rule days 20 up, 14 down,
 *                             worst −3.5u.
 *     3u or more, as ran      73-43, +36.9u on 402u
 *     3u or more, this rule   41-10, +60.6u on 172u
 *   By sport: NBA +6.3u, CS2 +5.9u, NHL +5.3u, NFL −0.9u (7 cards),
 *   CFB −3.3u (10 cards).
 *   Flat on those cards by this count: +4 or more 46-11; +3 47-37;
 *   +1 and +2 194-135 (−1pt). Our 3u-or-more cards: +4 or more 17-4,
 *   +38.2u on 72u; +3 8-5, +2.7u on 50u; under +3 48-34, −4.0u on 281u.
 *
 * What is not proven. The replay is on the same games the count was
 * read on. The count in the replay is an estimate, not a re-run: it
 * includes tickets first seen in the last 15 to 20 minutes, which the
 * last scan before the freeze does not see, and about one in ten of the
 * trusted tickets on a side was not on the card's live count for other
 * reasons (a hidden market-maker or trader wallet, a position missing at
 * the scan). On the ladder's own stamped count the same rule is +8.0u
 * (+0.8u | +7.2u), and on the research ticket count, which this code
 * reproduces card for card, it is +5.8u (−3.8u | +9.6u). The three
 * counts bracket what the live count will do.
 * The gain is from Dec 13 on: before that the cap gives back what the
 * ladder's 3u and 4u favorites with one wallet ahead were winning.
 * Football is in on the every-game record (NFL 15-7, CFB 18-7 at +3 or
 * more); on our 17 football cards the rule is −4.2u, and it is red on
 * all three counts (−4.2u, −5.0u, −6.4u). The line at +4 for
 * the floor and +3 for the cap was read on the same data. NHL and NBA
 * sides at +3 or more on the ticket count that we had at 4u or more went
 * 4-4, which is why the floor is 3u.
 * Tennis and soccer are left: the rule there is −19.6u.
 *
 * Rollback: ML_CONSENSUS_STAKES_DEFAULT = false, or env
 * ML_CONSENSUS_STAKES=0. The count keeps stamping and no stake moves.
 * One half alone: ML_CONSENSUS_CAP=0 or ML_CONSENSUS_FLOOR=0 (or the two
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
/** A side with a net count under this is capped. */
export const ML_CONSENSUS_MIN = 3;
/** A staked side with a net count of this or more is floored. */
export const ML_CONSENSUS_TOP = 4;
/** At most this on a moneyline under ML_CONSENSUS_MIN. */
export const ML_CONSENSUS_CAP_UNITS = 2;
/** At least this on a staked moneyline at ML_CONSENSUS_TOP or more, under the dog cap. */
export const ML_CONSENSUS_FLOOR_UNITS = 3;
export const ML_CONSENSUS_STAKES_DEFAULT = true;
export const ML_CONSENSUS_CAP_DEFAULT = true;
export const ML_CONSENSUS_FLOOR_DEFAULT = true;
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

/** False leaves the cap stamping only. */
export function mlConsensusCapOn() {
  return envSwitch('ML_CONSENSUS_CAP', ML_CONSENSUS_CAP_DEFAULT);
}

/** False leaves the floor stamping only. */
export function mlConsensusFloorOn() {
  return envSwitch('ML_CONSENSUS_FLOOR', ML_CONSENSUS_FLOOR_DEFAULT);
}

export function isMlConsensusLive(pickDate, market) {
  return typeof pickDate === 'string' && pickDate >= mlConsensusFrom()
    && isTrustedListLive(pickDate)
    && normTrustedMarket(market) === ML_CONSENSUS_MARKET;
}

/** The floor for a price: 3u, or what the dog cap allows when that is less. */
export function mlConsensusFloor(odds = null) {
  const american = odds == null || odds === '' ? NaN : Number(odds);
  return oddsCap(ML_CONSENSUS_FLOOR_UNITS, american);
}

/**
 * `units` is the stake as the pile sort left it.
 *
 * @returns {{
 *   action: 'FLOOR'|'CAP'|'PASS'|'EXEMPT', applied: boolean, reason: string,
 *   level: 'UNDER'|'THREE'|'TOP'|null,
 *   units: number, unitsPre: number, unitsRule: number, shadow: boolean,
 *   for: string[], against: string[], margin: number,
 * }}
 */
export function applyMlConsensus({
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
    level: null,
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
  const under = tally.margin < ML_CONSENSUS_MIN;
  const level = top ? 'TOP' : under ? 'UNDER' : 'THREE';
  const label = top ? 'four_plus' : under ? 'under_three' : 'three';
  const read = {
    ...base, level, for: tally.for, against: tally.against, margin: tally.margin,
  };
  if (!ML_CONSENSUS_SPORTS.includes(sp)) return { ...read, action: 'PASS', reason: `${label}_sport_left` };
  if (level === 'THREE') return { ...read, action: 'PASS', reason: 'three_left' };
  // The floor never lowers a stake: a dog the cap holds under 3u keeps what it has.
  const want = top
    ? (pre > 0 ? Math.max(pre, mlConsensusFloor(odds)) : pre)
    : Math.min(pre, ML_CONSENSUS_CAP_UNITS);
  const rule = { ...read, unitsRule: want };
  if (manual === true) return { ...rule, action: 'PASS', reason: `${label}_manual_stake` };
  if (killed === true) return { ...rule, action: 'PASS', reason: `${label}_operator_kill` };
  if (!(pre > 0)) return { ...rule, action: 'PASS', reason: `${label}_no_stake` };
  if (want === pre) {
    return { ...rule, action: 'PASS', reason: top ? 'four_plus_at_floor' : 'under_three_at_cap' };
  }
  if (!mlConsensusStakes() || !(top ? mlConsensusFloorOn() : mlConsensusCapOn())) {
    return { ...rule, action: 'PASS', reason: `${label}_stamp_only`, shadow: true };
  }
  return {
    ...rule,
    applied: true,
    units: want,
    action: top ? 'FLOOR' : 'CAP',
    reason: label,
  };
}

/** True when the rule moved the stake this scan. */
export function mlConsensusMoved(policy) {
  return policy?.applied === true && (policy.action === 'FLOOR' || policy.action === 'CAP');
}

export const ML_CONSENSUS_STAMP_FIELDS = Object.freeze([
  'v8_mlConsensusAction',
  'v8_mlConsensusReason',
  'v8_mlConsensusFor',
  'v8_mlConsensusAgainst',
  'v8_mlConsensusMargin',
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
