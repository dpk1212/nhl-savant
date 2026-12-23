/**
 * Moneyline agreement press. From 2026-12-23 (Dale's call).
 *
 * Three reads of whether sharp money agreed with the side after our
 * trusted wallets got on it. Each is +1 (agrees), −1 (disagrees), or
 * 0 (silent). The score is the three added up, from −3 to +3.
 *
 *   ENTRY   The fair-book moneyline tape (Pinnacle first) in the 30
 *           minutes after each trusted wallet on the side was first
 *           seen, in points of no-vig win probability, averaged over
 *           those wallets. +0.4 or more toward the side is +1, −0.4 or
 *           lower is −1. An entry under 30 minutes old is not read.
 *   LATE    A trusted wallet first seen on the side from 60 to 15
 *           minutes before the start is +1. One first seen on the other
 *           side in that window is −1. Both is 0.
 *   LINE    The same tape from 3h15 before the start to now. +1.0 point
 *           or more toward the side is +1, −1.0 or lower is −1.
 *
 * The trusted wallets are the ones the moneyline confirmation counts
 * (trustedList.js, mlConfirmSideCount): trusted on this morning's
 * moneyline list, holding one side only.
 *
 * The rule. A staked moneyline that is CONFIRMED (mlConfirm.js) with a
 * score of +2 or more gets 1u more, is at least 3u, and is at most 5u.
 * Everything else stays.
 *
 * Last of every size step on a moneyline, after the confirmation. It
 * does not open a side, rescue a 0, or lower a stake. Manual stake, an
 * operator kill, and the T-15 freeze win. NBA, NHL, CBB, CFB, and NFL:
 * the sports with a sharp-book tape. Spreads and totals are not read. A
 * morning the list did not build, or carries no sport read, moves
 * nothing. The reads move until T-15, so a press can arrive on one scan
 * and leave on the next; most arrive inside the last hour.
 *
 * Where it came from (research step 316, Oct 31 – Dec 19, five-sport
 * moneylines, stakes as the book runs with the skill rule and the
 * confirmation). It was found and measured on the same days.
 *   Staked, CONFIRMED, score +2 or more     29-7, +61.4u on 113u
 *   Staked, every other score               159-77, +125.4u on 677u
 *   The press on the book, reads at T-15    Nov 20 – Dec 19 +16.3u on
 *                                           24u added; Oct 31 – Nov 19
 *                                           +1.4u on 8u added
 * The live read is the fair-book tape only (the research averaged
 * Novig in on LINE) and stops at the last scan before T-15. This
 * function run on the research cards (steps 316h to 316j) presses 33
 * cards, 29-4, with the last scan at T-15, and is worth less the
 * earlier that scan lands. Units the press adds, Nov 20 – Dec 19:
 * +17.4u at T-15, +12.9u at T-20, +6.0u at T-26. Scans run about 11
 * minutes apart; averaged over a last scan from T-15 to T-26 it is
 * +11.8u on 23u added, and +1.7u on 8u added for Oct 31 – Nov 19.
 * Reserving 4u and up for these cards, a rescue at 0u, and a floor on
 * a score of +1 were replayed and left out.
 *
 * Rollback: ML_AGREE_STAKES_DEFAULT = false, or env ML_AGREE_STAKES=0.
 * The reads keep stamping and no stake moves.
 */

import {
  ML_SKILL_MARKET,
  mlConfirmSideCount,
  mlSkillReady,
  normTrustedMarket,
  normTrustedSport,
  trustedListReady,
  trustedWalletId,
} from './trustedList.js';
import { mlConfirmTier } from './mlConfirm.js';

export const ML_AGREE_FROM = '2026-12-23';
export const ML_AGREE_SPORTS = Object.freeze(['NBA', 'NHL', 'CBB', 'CFB', 'NFL']);
/** How long after a trusted entry the tape is read. */
export const ML_AGREE_ENTRY_MS = 30 * 60 * 1000;
/** Points of no-vig win probability that make ENTRY +1 or −1. */
export const ML_AGREE_ENTRY_PTS = 0.4;
/** LATE: first seen inside this many ms of the start, and before the freeze. */
export const ML_AGREE_LATE_MS = 60 * 60 * 1000;
export const ML_AGREE_LOCK_MS = 15 * 60 * 1000;
/** LINE: the tape from this long before the freeze. */
export const ML_AGREE_LINE_MS = 3 * 60 * 60 * 1000;
/** Points of no-vig win probability that make LINE +1 or −1. */
export const ML_AGREE_LINE_PTS = 1;
/** The score that presses. */
export const ML_AGREE_SCORE = 2;
export const ML_AGREE_ADD_UNITS = 1;
export const ML_AGREE_FLOOR_UNITS = 3;
export const ML_AGREE_MAX_UNITS = 5;
export const ML_AGREE_STAKES_DEFAULT = true;
export const ML_AGREE_REASON = 'ml_agree';

/** ML_AGREE_FROM, or env ML_AGREE_FROM (YYYY-MM-DD) for a dry run on an earlier slate. */
export function mlAgreeFrom() {
  const raw = globalThis.process?.env?.ML_AGREE_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : ML_AGREE_FROM;
}

/** False leaves the reads stamping and moves no stake. */
export function mlAgreeStakes() {
  const raw = globalThis.process?.env?.ML_AGREE_STAKES ?? null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
  }
  return ML_AGREE_STAKES_DEFAULT;
}

export function isMlAgreeLive(pickDate, market, sport) {
  return typeof pickDate === 'string' && pickDate >= mlAgreeFrom()
    && normTrustedMarket(market) === ML_SKILL_MARKET
    && ML_AGREE_SPORTS.includes(normTrustedSport(sport));
}

/** Milliseconds from seconds, milliseconds, an ISO string, a Date, or a Firestore timestamp. */
export function mlAgreeMs(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v <= 0) return null;
    return v < 1e11 ? v * 1000 : v;
  }
  if (v instanceof Date) {
    const t = v.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof v === 'string') {
    const n = Number(v);
    if (Number.isFinite(n)) return n > 0 ? (n < 1e11 ? n * 1000 : n) : null;
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  }
  if (typeof v === 'object') {
    if (typeof v.toMillis === 'function') {
      const t = v.toMillis();
      return Number.isFinite(t) ? t : null;
    }
    const s = Number(v.seconds ?? v._seconds);
    if (Number.isFinite(s) && s > 0) return s * 1000;
  }
  return null;
}

function implied(odds) {
  const o = Number(odds);
  if (!Number.isFinite(o) || o === 0) return null;
  return o > 0 ? 100 / (o + 100) : -o / (-o + 100);
}

/** The moneyline tape as `{ t, away, home }` prints in time order, t in ms, away and home as no-vig points. */
export function mlAgreeTape(pinnGame) {
  const out = [];
  for (const row of Array.isArray(pinnGame?.history) ? pinnGame.history : []) {
    const t = mlAgreeMs(row?.t);
    const a = implied(row?.away);
    const h = implied(row?.home);
    if (t == null || a == null || h == null) continue;
    out.push({ t, away: (100 * a) / (a + h), home: (100 * h) / (a + h) });
  }
  out.sort((x, y) => x.t - y.t);
  return out;
}

/** The side's no-vig points on the last print at or before `t`. Null with no print that early. */
function priceAt(tape, t, side) {
  let lo = 0;
  let hi = tape.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tape[mid].t <= t) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return at < 0 ? null : tape[at][side];
}

function sign(v, pts) {
  if (v == null) return 0;
  if (v >= pts) return 1;
  if (v <= -pts) return -1;
  return 0;
}

/**
 * When each listed wallet was first seen on `side`, from the moneyline
 * rows. The earliest row wins. A wallet with no readable time is left
 * out.
 *
 * @returns {Map<string, number>} wallet → ms
 */
export function mlAgreeFirstSeen({ wallets, side, positions } = {}) {
  const want = new Set(wallets || []);
  const out = new Map();
  if (!want.size) return out;
  for (const raw of positions || []) {
    const rowMarket = normTrustedMarket(raw?.marketType || raw?.market);
    if (rowMarket && rowMarket !== ML_SKILL_MARKET) continue;
    if (String(raw?.side || '').toLowerCase() !== side) continue;
    const wallet = trustedWalletId(raw);
    if (!want.has(wallet)) continue;
    const t = mlAgreeMs(raw?.firstSeen);
    if (t == null) continue;
    if (!out.has(wallet) || t < out.get(wallet)) out.set(wallet, t);
  }
  return out;
}

/**
 * The three reads on one side of one game.
 *
 * @returns {{
 *   score: number, entry: number, late: number, line: number,
 *   entryMove: number|null, entryN: number, lineMove: number|null,
 *   lateFor: string[], lateAgainst: string[],
 * }}
 */
export function mlAgreeRead({
  side, tape, seenFor, seenAgainst, commenceMs, nowMs,
} = {}) {
  const lock = commenceMs - ML_AGREE_LOCK_MS;
  const end = Math.min(nowMs, lock);
  const prints = Array.isArray(tape) ? tape : [];

  const moves = [];
  for (const t of (seenFor instanceof Map ? seenFor : new Map()).values()) {
    if (t >= lock || t + ML_AGREE_ENTRY_MS > end) continue;
    const a = priceAt(prints, t, side);
    const b = priceAt(prints, t + ML_AGREE_ENTRY_MS, side);
    if (a != null && b != null) moves.push(b - a);
  }
  const entryMove = moves.length ? moves.reduce((s, v) => s + v, 0) / moves.length : null;

  const late = (seen) => [...(seen instanceof Map ? seen : new Map())]
    .filter(([, t]) => t > commenceMs - ML_AGREE_LATE_MS && t <= lock && t <= nowMs)
    .map(([w]) => w)
    .sort();
  const lateFor = late(seenFor);
  const lateAgainst = late(seenAgainst);
  const lateRead = lateFor.length && !lateAgainst.length ? 1 : lateAgainst.length && !lateFor.length ? -1 : 0;

  const from = lock - ML_AGREE_LINE_MS;
  let lineMove = null;
  if (end > from) {
    const a = priceAt(prints, from, side);
    const b = priceAt(prints, end, side);
    if (a != null && b != null) lineMove = b - a;
  }

  const entry = sign(entryMove, ML_AGREE_ENTRY_PTS);
  const line = sign(lineMove, ML_AGREE_LINE_PTS);
  return {
    score: entry + lateRead + line,
    entry,
    late: lateRead,
    line,
    entryMove,
    entryN: moves.length,
    lineMove,
    lateFor,
    lateAgainst,
  };
}

/**
 * `units` is the stake as the confirmation left it.
 *
 * @returns {{
 *   action: 'PRESS'|'PASS'|'EXEMPT', applied: boolean, reason: string,
 *   units: number, unitsPre: number, unitsRule: number, shadow: boolean,
 *   tier: 'CONFIRMED'|'OPPOSED'|'PLAIN'|null,
 *   score: number, entry: number, late: number, line: number,
 *   entryMove: number|null, entryN: number, lineMove: number|null,
 *   lateFor: string[], lateAgainst: string[],
 * }}
 */
export function applyMlAgree({
  units = 0,
  pickDate = null,
  sport = null,
  market = null,
  side = null,
  positions = null,
  pinnGame = null,
  commenceMs = null,
  nowMs = Date.now(),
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
    tier: null,
    score: 0,
    entry: 0,
    late: 0,
    line: 0,
    entryMove: null,
    entryN: 0,
    lineMove: null,
    lateFor: [],
    lateAgainst: [],
  };
  const sp = normTrustedSport(sport);
  const mySide = String(side || '').toLowerCase();
  if (!isMlAgreeLive(pickDate, market, sp) || (mySide !== 'home' && mySide !== 'away')) {
    return { ...base, action: 'EXEMPT', reason: 'not_live' };
  }
  if (!trustedListReady(list) || !mlSkillReady(list)) return { ...base, action: 'EXEMPT', reason: 'no_list' };
  const start = mlAgreeMs(commenceMs);
  const now = mlAgreeMs(nowMs);
  if (start == null || now == null) return { ...base, action: 'EXEMPT', reason: 'no_start' };

  const count = mlConfirmSideCount({ side: mySide, positions, sport: sp, list });
  const tier = mlConfirmTier(count);
  const other = mySide === 'home' ? 'away' : 'home';
  const got = mlAgreeRead({
    side: mySide,
    tape: mlAgreeTape(pinnGame),
    seenFor: mlAgreeFirstSeen({ wallets: count.trustedFor, side: mySide, positions }),
    seenAgainst: mlAgreeFirstSeen({ wallets: count.trustedAgainst, side: other, positions }),
    commenceMs: start,
    nowMs: now,
  });
  const read = { ...base, tier, ...got };
  if (got.score < ML_AGREE_SCORE) return { ...read, action: 'PASS', reason: 'below' };
  if (tier !== 'CONFIRMED') return { ...read, action: 'PASS', reason: 'agree_unconfirmed' };
  const want = pre > 0 && pre < ML_AGREE_MAX_UNITS
    ? Math.min(ML_AGREE_MAX_UNITS, Math.max(pre + ML_AGREE_ADD_UNITS, ML_AGREE_FLOOR_UNITS))
    : pre;
  const rule = { ...read, unitsRule: want };
  if (manual === true) return { ...rule, action: 'PASS', reason: 'agree_manual_stake' };
  if (killed === true) return { ...rule, action: 'PASS', reason: 'agree_operator_kill' };
  if (!(pre > 0)) return { ...rule, action: 'PASS', reason: 'agree_no_stake' };
  if (want === pre) return { ...rule, action: 'PASS', reason: 'agree_at_max' };
  if (!mlAgreeStakes()) return { ...rule, action: 'PASS', reason: 'agree_stamp_only', shadow: true };
  return {
    ...rule,
    applied: true,
    units: want,
    action: 'PRESS',
    reason: 'agree',
  };
}

export function mlAgreePressed(policy) {
  return policy?.action === 'PRESS';
}

export const ML_AGREE_STAMP_FIELDS = Object.freeze([
  'v8_mlAgreeAction',
  'v8_mlAgreeReason',
  'v8_mlAgreeScore',
  'v8_mlAgreeEntry',
  'v8_mlAgreeLate',
  'v8_mlAgreeLine',
  'v8_mlAgreeEntryMove',
  'v8_mlAgreeEntryN',
  'v8_mlAgreeLineMove',
  'v8_mlAgreeLateFor',
  'v8_mlAgreeLateAgainst',
  'v8_mlAgreeTier',
  'v8_mlAgreeUnits',
  'v8_unitsPreMlAgree',
]);

const round2 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);

/** The reads and what the rule did, on every five-sport moneyline side from the first live date. */
export function mlAgreeStamp(policy) {
  if (!policy || policy.action === 'EXEMPT') return {};
  return {
    v8_mlAgreeAction: policy.action,
    v8_mlAgreeReason: policy.reason ?? null,
    v8_mlAgreeScore: Number(policy.score) || 0,
    v8_mlAgreeEntry: Number(policy.entry) || 0,
    v8_mlAgreeLate: Number(policy.late) || 0,
    v8_mlAgreeLine: Number(policy.line) || 0,
    v8_mlAgreeEntryMove: round2(policy.entryMove),
    v8_mlAgreeEntryN: Number(policy.entryN) || 0,
    v8_mlAgreeLineMove: round2(policy.lineMove),
    v8_mlAgreeLateFor: Array.isArray(policy.lateFor) ? policy.lateFor : [],
    v8_mlAgreeLateAgainst: Array.isArray(policy.lateAgainst) ? policy.lateAgainst : [],
    v8_mlAgreeTier: policy.tier ?? null,
    v8_mlAgreeUnits: policy.units,
    v8_unitsPreMlAgree: policy.unitsPre,
  };
}

/** True when the stamped reads differ from this policy's: the action, the reason, or any of the three reads. */
export function mlAgreeStampMoved(sd, policy) {
  if (!policy || policy.action === 'EXEMPT') return false;
  return (sd?.v8_mlAgreeAction ?? null) !== policy.action
    || (sd?.v8_mlAgreeReason ?? null) !== policy.reason
    || (sd?.v8_mlAgreeEntry ?? null) !== policy.entry
    || (sd?.v8_mlAgreeLate ?? null) !== policy.late
    || (sd?.v8_mlAgreeLine ?? null) !== policy.line
    || (sd?.v8_mlAgreeTier ?? null) !== policy.tier;
}
