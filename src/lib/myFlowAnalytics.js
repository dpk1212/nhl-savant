/**
 * My Flow analytics: filters, the profit curve, breakdowns, head-to-head
 * with each sharp, and the ledger. Pure; the Analytics and Beat the
 * Sharps views draw from these. Everything works on graded positions.
 */
import { addDaysStr, gradePosition, indexPnl, isBoardPlay, periodStart, priceOf, tally } from './myFlow.js';

export const ALL = 'all';

const round2 = (n) => Math.round(n * 100) / 100;

export function gradedPositions({ positions, pnlPicks, lockedPicks = null }) {
  const pnlIndex = indexPnl(pnlPicks);
  return (positions || []).map((p) => gradePosition(p, { lockedPicks, pnlIndex })).filter((p) => p.graded);
}

// ─── Buckets ────────────────────────────────────────────────────────────

export const PRICE_BANDS = [
  { id: 'heavy', label: '\u2264 \u2212200', test: (o) => o <= -200 },
  { id: 'fav', label: '\u2212199 to \u2212121', test: (o) => o > -200 && o <= -121 },
  { id: 'even', label: '\u2212120 to +120', test: (o) => o > -121 && o < 121 },
  { id: 'dog', label: '+121 to +200', test: (o) => o >= 121 && o <= 200 },
  { id: 'long', label: '\u2265 +201', test: (o) => o > 200 },
];
export function priceBand(odds) {
  const o = Number(odds);
  return PRICE_BANDS.find((b) => b.test(o))?.id || 'even';
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function weekday(p) {
  const ms = Number.isFinite(p.commenceMs) ? p.commenceMs : Date.parse(`${p.date}T17:00:00Z`);
  return new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
}

/** How long before the start the member tapped. */
export const LEAD_BANDS = [
  { id: 'late', label: 'After lock', test: (m) => m < 15 },
  { id: 'hour', label: '15\u201360 min before', test: (m) => m >= 15 && m < 60 },
  { id: 'few', label: '1\u20133 hrs before', test: (m) => m >= 60 && m < 180 },
  { id: 'early', label: '3+ hrs before', test: (m) => m >= 180 },
];
export function leadBand(p) {
  if (!Number.isFinite(p.commenceMs) || !Number.isFinite(p.createdAt)) return null;
  const m = (p.commenceMs - p.createdAt) / 60000;
  return LEAD_BANDS.find((b) => b.test(m))?.id || null;
}

const MARKET = { ml: 'Moneyline', spread: 'Spread', total: 'Total' };

/** Ways to cut the ledger. `order` fixes the row order where it matters. */
export const DIMENSIONS = {
  sport: { label: 'Sport', key: (p) => p.sport || '\u2014' },
  market: { label: 'Market', key: (p) => MARKET[p.marketType] || p.marketType, order: ['Moneyline', 'Spread', 'Total'] },
  stance: { label: 'Tail or fade', key: (p) => (p.stance === 'fade' ? 'Fade' : 'Tail'), order: ['Tail', 'Fade'] },
  level: { label: 'Strength', key: (p) => p.level || 'No stake from us', order: ['Max', 'Very strong', 'Strong', 'Solid', 'No stake from us'] },
  price: { label: 'Price', key: (p) => PRICE_BANDS.find((b) => b.id === priceBand(priceOf(p))).label, order: PRICE_BANDS.map((b) => b.label) },
  weekday: { label: 'Day', key: weekday, order: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
  lead: { label: 'When you tapped', key: (p) => LEAD_BANDS.find((b) => b.id === leadBand(p))?.label || 'Unknown', order: [...LEAD_BANDS.map((b) => b.label), 'Unknown'] },
  book: { label: 'Book', key: (p) => p.book || 'Unknown' },
};

// ─── Filters ────────────────────────────────────────────────────────────

export const EMPTY_FILTERS = { period: 'season', sport: ALL, market: ALL, stance: ALL, level: ALL, phase: ALL };

export function applyFilters(list, f, today) {
  const since = f.period === 'all' ? '0000' : periodStart(f.period || 'season', today);
  return list.filter((p) => (
    p.date >= since
    && (f.sport === ALL || p.sport === f.sport)
    && (f.market === ALL || p.marketType === f.market)
    && (f.stance === ALL || p.stance === f.stance)
    && (f.level === ALL || (p.level || 'none') === f.level)
    && (f.phase === ALL || p.phase === f.phase)
  ));
}

/** The values that exist in the member's data, for the filter menus. */
export function filterOptions(list) {
  const uniq = (fn) => [...new Set(list.map(fn).filter(Boolean))].sort();
  return { sports: uniq((p) => p.sport), markets: uniq((p) => p.marketType), levels: uniq((p) => p.level) };
}

// ─── Numbers ────────────────────────────────────────────────────────────

export function summary(list) {
  const t = tally(list);
  const wins = list.filter((p) => p.outcome === 'WIN');
  const losses = list.filter((p) => p.outcome === 'LOSS');
  const odds = list.map((p) => Number(priceOf(p))).filter(Number.isFinite);
  const avgDec = odds.length ? odds.reduce((s, o) => s + (o > 0 ? 1 + o / 100 : 1 + 100 / -o), 0) / odds.length : null;
  const avgOdds = avgDec == null ? null : avgDec >= 2 ? Math.round((avgDec - 1) * 100) : Math.round(-100 / (avgDec - 1));
  return {
    ...t,
    winPct: t.w + t.l ? Math.round((t.w / (t.w + t.l)) * 1000) / 10 : null,
    avgOdds,
    avgUnits: list.length ? round2(list.reduce((s, p) => s + p.units, 0) / list.length) : null,
    best: wins.sort((a, b) => b.profit - a.profit)[0] || null,
    worst: losses.sort((a, b) => a.profit - b.profit)[0] || null,
  };
}

export function breakdown(list, dimension) {
  const dim = DIMENSIONS[dimension];
  if (!dim) return [];
  const groups = new Map();
  for (const p of list) {
    const k = dim.key(p);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  const rows = [...groups.entries()].map(([label, ps]) => {
    const t = tally(ps);
    return { label, ...t, winPct: t.w + t.l ? Math.round((t.w / (t.w + t.l)) * 1000) / 10 : null };
  });
  if (dim.order) return rows.sort((a, b) => dim.order.indexOf(a.label) - dim.order.indexOf(b.label));
  return rows.sort((a, b) => b.n - a.n || b.units - a.units);
}

/**
 * Running profit by day for the member and for Sharp Flow's board over the
 * same days (from the member's first day in the list).
 */
export function profitCurve(list, pnlPicks, today) {
  if (!list.length) return [];
  const first = list.reduce((m, p) => (p.date < m ? p.date : m), '9999');
  const mine = new Map();
  for (const p of list) mine.set(p.date, (mine.get(p.date) || 0) + p.profit);
  const board = new Map();
  for (const p of Array.isArray(pnlPicks) ? pnlPicks : []) {
    if (!isBoardPlay(p) || !p.outcome || p.date < first || p.date > today || !((Number(p.units) || 0) > 0)) continue;
    board.set(p.date, (board.get(p.date) || 0) + (Number(p.profit) || 0));
  }
  const out = [];
  let me = 0, bd = 0;
  for (let d = first; d <= today; d = addDaysStr(d, 1)) {
    me += mine.get(d) || 0;
    bd += board.get(d) || 0;
    out.push({ date: d, me: round2(me), board: round2(bd), day: round2(mine.get(d) || 0) });
    if (out.length > 400) break;
  }
  return out;
}

/** Profit per week (weeks start Monday), member and board. */
export function weekly(list, pnlPicks, today) {
  const curve = profitCurve(list, pnlPicks, today);
  const weeks = new Map();
  let prevMe = 0, prevBd = 0;
  for (const pt of curve) {
    const wk = periodStart('week', pt.date);
    const w = weeks.get(wk) || { week: wk, me: 0, board: 0 };
    w.me += pt.me - prevMe;
    w.board += pt.board - prevBd;
    prevMe = pt.me; prevBd = pt.board;
    weeks.set(wk, w);
  }
  return [...weeks.values()].map((w) => ({ ...w, me: round2(w.me), board: round2(w.board) }));
}

// ─── Head to head ───────────────────────────────────────────────────────

/**
 * Against each proven sharp the member has met:
 *   beat     — the sharp was on the other side and the member won
 *   lostTo   — the sharp was on the other side and the member lost
 *   withWon / withLost — the sharp was on the member's side
 */
export function headToHead(list) {
  const m = new Map();
  const get = (s) => {
    if (!m.has(s)) m.set(s, { short: s, beat: 0, lostTo: 0, withWon: 0, withLost: 0, vsUnits: 0, withUnits: 0, games: 0 });
    return m.get(s);
  };
  for (const p of list) {
    if (p.outcome !== 'WIN' && p.outcome !== 'LOSS') continue;
    const won = p.outcome === 'WIN';
    for (const s of p.sharpsAgainst || []) {
      const r = get(s);
      r.games++;
      if (won) r.beat++; else r.lostTo++;
      r.vsUnits = round2(r.vsUnits + p.profit);
    }
    for (const s of p.sharpsWith || []) {
      const r = get(s);
      r.games++;
      if (won) r.withWon++; else r.withLost++;
      r.withUnits = round2(r.withUnits + p.profit);
    }
  }
  const rows = [...m.values()].sort((a, b) => b.games - a.games);
  const pick = (score, min) => rows.filter((r) => score(r) >= min).sort((a, b) => score(b) - score(a))[0] || null;
  return {
    rows,
    target: pick((r) => r.beat - r.lostTo, 1),
    nemesis: pick((r) => r.lostTo - r.beat, 1),
    ally: pick((r) => r.withWon - r.withLost, 1),
  };
}

/** Weeks the member beat the board, with at least `min` graded positions. */
export function boardWeeks(list, pnlPicks, today, min = 5) {
  const counts = new Map();
  for (const p of list) {
    const wk = periodStart('week', p.date);
    counts.set(wk, (counts.get(wk) || 0) + 1);
  }
  const rows = weekly(list, pnlPicks, today)
    .filter((w) => (counts.get(w.week) || 0) >= min)
    .map((w) => ({ ...w, n: counts.get(w.week), beat: w.me > w.board }));
  return { rows, beaten: rows.filter((w) => w.beat).length, played: rows.length };
}

// ─── Ledger ─────────────────────────────────────────────────────────────

export function ledgerCsv(list) {
  const cols = ['date', 'sport', 'market', 'stance', 'selection', 'game', 'odds', 'odds_source', 'book', 'units', 'result', 'profit_units', 'our_strength', 'tapped', 'we_dropped_it'];
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [...list].sort((a, b) => (a.date < b.date ? 1 : -1)).map((p) => [
    p.date, p.sport, p.marketType, p.stance, p.selection, [p.away, p.home].filter(Boolean).join(' @ '),
    priceOf(p), Number.isFinite(p.myOdds) ? 'yours' : 'at tap', p.book, p.units, p.outcome || 'OPEN', p.profit ?? '', p.level || '', p.phase === 'post_lock' ? 'after lock' : 'before lock', p.dropped ? 'yes' : '',
  ].map(esc).join(','));
  return [cols.join(','), ...rows].join('\n');
}
