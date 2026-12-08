/**
 * Mute a spread or a total when Pinnacle's line moved against the side
 * early, while its limits were still low.
 *
 * The read is the main line's path on the Pinnacle tape, from the first
 * print that carries a limit to now. Each print is turned into one number
 * for the side, in points of win probability:
 *   spread  100 × the side's no-vig share of the two prices at the main
 *           line, minus the sport's value of a point × the side's line.
 *   total   100 × the side's no-vig share, plus the value of a point ×
 *           the line for an over, minus it for an under.
 * A step is the change from one print to the next. A step counts as early
 * when the limit on the print it starts from is under 80% of the limit on
 * the newest print. `lo` is the sum of the early steps and `hi` is the
 * sum of the rest. Positive is toward the side.
 *
 * lo at −1.0 or lower on a staked spread or total → 0. Everything else
 * stays. A moneyline is read and stamped and never changed. Fewer than 3
 * prints with a limit is no read, and no read is not a move against.
 *
 * Last of every size step, after the board score. Manual stake, an
 * operator kill, and the T-15 freeze win. Settled tickets are not
 * rewritten. NHL, NBA, NFL, CFB, and CBB, from EARLY_MOVE_FROM.
 *
 * Where it came from (research step 283, Oct 31 – Dec 7, staked spreads
 * and totals): early move 1+ against 27-42, −43.8u on 165u; the rest
 * 88-72, +24.1u on 385.2u. Red in all four date windows. Staked
 * moneylines with a 3+ early move against went 23-10, so they are left.
 *
 * Rollback: EARLY_MOVE_STAKES_DEFAULT = false, or env EARLY_MOVE_STAKES=0.
 * The read keeps stamping and no stake moves.
 */

export const EARLY_MOVE_FROM = '2026-12-09';
export const EARLY_MOVE_AGAINST_PTS = 1;
export const EARLY_MOVE_FULL_SHARE = 0.8;
export const EARLY_MOVE_MIN_PRINTS = 3;
export const EARLY_MOVE_MUTED_BY = 'early-move-against';
export const EARLY_MOVE_REASON = 'early_move';
export const EARLY_MOVE_STAKES_DEFAULT = true;
export const EARLY_MOVE_LOCK_MS = 15 * 60 * 1000;

/** Points of win probability one point of line is worth. NHL puck lines are read on price alone. */
export const EARLY_MOVE_POINT_VALUE = {
  SPREAD: { NBA: 3.3, NFL: 2.8, CFB: 2.4, CBB: 3.6, NHL: 0 },
  TOTAL: { NBA: 2.2, NFL: 3.0, CFB: 2.3, CBB: 2.3, NHL: 16 },
};

const SPORTS = new Set(['NHL', 'NBA', 'NFL', 'CFB', 'CBB']);
const STAKE_MARKETS = new Set(['SPREAD', 'TOTAL']);

export function normEarlySport(sport) {
  const u = String(sport || '').toUpperCase();
  if (u === 'NCAAF' || u === 'NCAAFB') return 'CFB';
  if (u === 'NCAAB' || u === 'NCAAM') return 'CBB';
  return u;
}

export function normEarlyMarket(market) {
  const u = String(market || '').toUpperCase();
  if (u === 'ML' || u === 'MONEYLINE' || u === 'H2H') return 'ML';
  if (u === 'SPREAD' || u === 'SPREADS') return 'SPREAD';
  if (u === 'TOTAL' || u === 'TOTALS') return 'TOTAL';
  return u;
}

/** EARLY_MOVE_FROM, or env EARLY_MOVE_FROM (YYYY-MM-DD) for a dry run on an earlier slate. */
export function earlyMoveFrom() {
  const raw = globalThis.process?.env?.EARLY_MOVE_FROM ?? null;
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : EARLY_MOVE_FROM;
}

/** False leaves the read stamping and moves no stake. */
export function earlyMoveStakes() {
  const raw = globalThis.process?.env?.EARLY_MOVE_STAKES ?? null;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const v = raw.trim().toLowerCase();
    if (v === '0' || v === 'false' || v === 'off') return false;
    if (v === '1' || v === 'true' || v === 'on') return true;
  }
  return EARLY_MOVE_STAKES_DEFAULT;
}

/** The read is taken in these sports and markets from the first live date. */
export function isEarlyMoveRead(pickDate, sport, market) {
  if (typeof pickDate !== 'string' || pickDate < earlyMoveFrom()) return false;
  if (!SPORTS.has(normEarlySport(sport))) return false;
  const m = normEarlyMarket(market);
  return m === 'ML' || STAKE_MARKETS.has(m);
}

/** The mute acts on spreads and totals only. */
export function isEarlyMoveLive(pickDate, sport, market) {
  return isEarlyMoveRead(pickDate, sport, market) && STAKE_MARKETS.has(normEarlyMarket(market));
}

function impliedProb(odds) {
  const n = Number(odds);
  if (!Number.isFinite(n) || n === 0) return null;
  return n < 0 ? Math.abs(n) / (Math.abs(n) + 100) : 100 / (n + 100);
}

function finiteOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function pointMs(t) {
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return n > 1e12 ? n : n * 1000;
}

function sideKey(market, side) {
  const s = String(side || '').toLowerCase();
  if (market === 'TOTAL') return (s === 'under' || s === 'away') ? 'under' : 'over';
  return s === 'away' ? 'away' : 'home';
}

/** The side's number on one print. Null when the print cannot be read. */
function printValue(row, market, side, k) {
  if (market === 'ML') {
    const a = impliedProb(row.away);
    const h = impliedProb(row.home);
    if (a == null || h == null) return null;
    return 100 * (side === 'away' ? a : h) / (a + h);
  }
  if (market === 'SPREAD') {
    const line = finiteOrNull(row.homeLine);
    const h = impliedProb(row.homeOdds);
    const a = impliedProb(row.awayOdds);
    if (line == null || h == null || a == null) return null;
    return side === 'home'
      ? 100 * h / (h + a) - k * line
      : 100 * a / (h + a) + k * line;
  }
  const line = finiteOrNull(row.line);
  const o = impliedProb(row.overOdds);
  const u = impliedProb(row.underOdds);
  if (line == null || o == null || u == null) return null;
  return side === 'over'
    ? 100 * o / (o + u) + k * line
    : 100 * u / (o + u) - k * line;
}

function limitField(market) {
  return market === 'SPREAD' ? 'maxSpread' : market === 'TOTAL' ? 'maxTotal' : 'maxMoneyLine';
}

/**
 * The limit over time for one market: every moneyline print carries the
 * three limits, and a main-line print carries its own.
 */
function limitTimeline(pinnGame, market, mainRows) {
  const field = limitField(market);
  const out = [];
  for (const h of Array.isArray(pinnGame?.history) ? pinnGame.history : []) {
    const t = pointMs(h?.t);
    const lim = finiteOrNull(h?.[field]) ?? (market === 'ML' ? finiteOrNull(h?.max) : null);
    if (t != null && lim != null && lim > 0) out.push([t, lim]);
  }
  if (market !== 'ML') {
    for (const r of mainRows) {
      const lim = finiteOrNull(r.row?.max);
      if (lim != null && lim > 0) out.push([r.t, lim]);
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  return out;
}

function limitAt(timeline, t) {
  let hit = null;
  for (const [ts, lim] of timeline) {
    if (ts > t) break;
    hit = lim;
  }
  return hit;
}

/**
 * The early and late move on one side. Null when the tape has fewer than
 * EARLY_MOVE_MIN_PRINTS main-line prints with a limit before the lock.
 *
 * @returns {{ lo: number, hi: number, n: number, limit: number }|null}
 */
export function earlyMoveRead(pinnGame, {
  market = null,
  side = null,
  sport = null,
  nowMs = Date.now(),
  commenceMs = null,
} = {}) {
  if (!pinnGame || typeof pinnGame !== 'object') return null;
  const mkt = normEarlyMarket(market);
  const sp = normEarlySport(sport);
  if (mkt !== 'ML' && mkt !== 'SPREAD' && mkt !== 'TOTAL') return null;
  const k = mkt === 'ML' ? 0 : EARLY_MOVE_POINT_VALUE[mkt]?.[sp];
  if (k == null) return null;
  const sd = sideKey(mkt, side);
  const start = finiteOrNull(commenceMs) ?? (pinnGame.commence ? Date.parse(pinnGame.commence) : null);
  const lockMs = Number.isFinite(start) ? start - EARLY_MOVE_LOCK_MS : Infinity;
  const cutoff = Math.min(Number(nowMs), lockMs);
  if (!Number.isFinite(cutoff)) return null;

  const hist = mkt === 'SPREAD' ? pinnGame.spreadHistory : mkt === 'TOTAL' ? pinnGame.totalHistory : pinnGame.history;
  const rows = [];
  const seen = new Set();
  for (const row of Array.isArray(hist) ? hist : []) {
    if (!row || (mkt !== 'ML' && row.isMain !== true)) continue;
    const t = pointMs(row.t);
    if (t == null || t > cutoff || seen.has(t)) continue;
    seen.add(t);
    rows.push({ t, row });
  }
  // The main line as it stands now is the newest print.
  const current = mkt === 'SPREAD' ? pinnGame.spreadCurrent : mkt === 'TOTAL' ? pinnGame.totalCurrent : null;
  if (current && current.isMain !== false && !seen.has(cutoff)) rows.push({ t: cutoff, row: current });
  rows.sort((a, b) => a.t - b.t);

  const timeline = limitTimeline(pinnGame, mkt, rows);
  const series = [];
  for (const { t, row } of rows) {
    const v = printValue(row, mkt, sd, k);
    if (v == null) continue;
    const own = mkt === 'ML'
      ? (finiteOrNull(row.maxMoneyLine) ?? finiteOrNull(row.max))
      : finiteOrNull(row.max);
    const lim = own != null && own > 0 ? own : limitAt(timeline, t);
    if (lim == null) continue;
    series.push({ t, v, lim });
  }
  if (series.length < EARLY_MOVE_MIN_PRINTS) return null;

  const limit = series[series.length - 1].lim;
  let lo = 0;
  let hi = 0;
  for (let i = 1; i < series.length; i += 1) {
    const d = series[i].v - series[i - 1].v;
    if (series[i - 1].lim >= EARLY_MOVE_FULL_SHARE * limit) hi += d;
    else lo += d;
  }
  return { lo, hi, n: series.length, limit };
}

/**
 * @returns {{
 *   units: number, unitsPre: number, action: 'MUTE'|'PASS'|'EXEMPT',
 *   reason: string|null, mutedBy: string|null, shadow: boolean,
 *   lo: number|null, hi: number|null, n: number,
 * }}
 */
export function applyEarlyMoveMute({
  units,
  pickDate = null,
  sport = null,
  market = null,
  read = null,
  manual = false,
  killed = false,
} = {}) {
  const pre = Number.isFinite(Number(units)) ? Math.max(0, Number(units)) : 0;
  const base = {
    units: pre,
    unitsPre: pre,
    lo: finiteOrNull(read?.lo),
    hi: finiteOrNull(read?.hi),
    n: Number(read?.n) || 0,
    mutedBy: null,
    reason: null,
    shadow: false,
  };
  if (!isEarlyMoveRead(pickDate, sport, market)) return { ...base, action: 'EXEMPT', reason: 'not_live' };
  if (base.lo == null) return { ...base, action: 'PASS', reason: 'no_tape' };
  const against = base.lo <= -EARLY_MOVE_AGAINST_PTS;
  if (!against) return { ...base, action: 'PASS', reason: 'not_against' };
  if (!isEarlyMoveLive(pickDate, sport, market)) return { ...base, action: 'PASS', reason: 'moneyline_left' };
  if (manual) return { ...base, action: 'PASS', reason: 'manual_stake' };
  if (killed) return { ...base, action: 'PASS', reason: 'operator_kill' };
  if (!(pre > 0)) return { ...base, action: 'PASS', reason: 'against_no_stake' };
  if (!earlyMoveStakes()) return { ...base, action: 'PASS', reason: 'against_stamp_only', shadow: true };
  return {
    ...base,
    units: 0,
    action: 'MUTE',
    reason: 'against',
    mutedBy: EARLY_MOVE_MUTED_BY,
  };
}

export function decideEarlyMove({
  units,
  pickDate = null,
  sport = null,
  market = null,
  side = null,
  pinnGame = null,
  commenceMs = null,
  nowMs = Date.now(),
  manual = false,
  killed = false,
} = {}) {
  const read = isEarlyMoveRead(pickDate, sport, market)
    ? earlyMoveRead(pinnGame, { market, side, sport, nowMs, commenceMs })
    : null;
  return applyEarlyMoveMute({ units, pickDate, sport, market, read, manual, killed });
}

export function earlyMoveMuted(policy) {
  return policy?.action === 'MUTE';
}

const round2 = (n) => (n == null ? null : Math.round(n * 100) / 100);

export function earlyMoveStamp(policy) {
  if (!policy || policy.action === 'EXEMPT') return {};
  return {
    v8_earlyMoveAction: policy.action,
    v8_earlyMoveReason: policy.reason ?? null,
    v8_earlyMoveLo: round2(policy.lo),
    v8_earlyMoveHi: round2(policy.hi),
    v8_earlyMoveN: policy.n ?? 0,
    v8_unitsPreEarlyMove: policy.unitsPre,
  };
}
