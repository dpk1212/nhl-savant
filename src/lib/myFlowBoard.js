/**
 * Beat the Sharps: the weekly contest and the public standings. The server
 * builds the board once an hour from every member's graded positions
 * (scripts/buildMyFlowBoard.mjs → api/my-flow-board.json); the page merges
 * the member's own live row into it. Sharp Flow's week at full stakes is
 * the line to clear. Handles only, never ids; hidden members are left out.
 * Pure.
 */
import { BOARD_START, etDate, gradePosition, indexPnl, isBoardPlay, periodStart, tally } from './myFlow.js';
import { achievements } from './myFlowAchievements.js';

/** Graded positions in a week needed for a rank. */
export const QUALIFY = 3;
/** Graded positions since launch needed for the season table. */
export const SEASON_MIN = 20;
const MAX_ENTRIES = 500;
/** Monday of contest week 1. */
export const CONTEST_START = '2026-12-07';

/**
 * A stable, one-way key for a member, so their row survives a rename
 * without putting their account id on a public board.
 */
export function memberKey(uid) {
  let h = 0x811c9dc5;
  for (const ch of `sf-board|${uid || ''}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  let g = 0x9e3779b9;
  for (const ch of `${uid || ''}|sf`) { g ^= ch.charCodeAt(0); g = Math.imul(g, 0x85ebca6b) >>> 0; }
  return (h.toString(36) + g.toString(36)).slice(0, 10);
}

const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Minutes east of UTC for New York on a day (−300 in winter, −240 in summer). */
function etOffsetMin(day) {
  const t = Date.parse(`${day}T12:00:00Z`);
  const et = new Date(new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const utc = new Date(new Date(t).toLocaleString('en-US', { timeZone: 'UTC' }));
  return Math.round((et - utc) / 60000);
}

/** The contest week holding `now`: Monday to Sunday, ET. */
export function contestWeek(now) {
  const today = etDate(now);
  const start = periodStart('week', today);
  const end = addDays(start, 6);
  const endsAt = Date.parse(`${end}T23:59:59.999Z`) - etOffsetMin(end) * 60000;
  const number = Math.max(1, Math.floor((Date.parse(`${start}T12:00:00Z`) - Date.parse(`${CONTEST_START}T12:00:00Z`)) / (7 * 864e5)) + 1);
  const label = new Date(`${start}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
  return { start, end, endsAt, number, label: `Week of ${label}` };
}

export function previousWeek(now) {
  const w = contestWeek(now);
  return contestWeek(Date.parse(`${addDays(w.start, -3)}T17:00:00Z`));
}

const inRange = (p, from, to) => p.date >= from && p.date <= to;

/** Sharp Flow's staked plays over the days, at full stakes. */
export function lineFor(pnlPicks, from, to) {
  let units = 0, w = 0, l = 0, pu = 0;
  for (const p of Array.isArray(pnlPicks) ? pnlPicks : []) {
    if (!isBoardPlay(p) || !p.outcome || !inRange(p, from, to) || !((Number(p.units) || 0) > 0)) continue;
    units += Number(p.profit) || 0;
    if (p.outcome === 'WIN') w++;
    else if (p.outcome === 'LOSS') l++;
    else pu++;
  }
  return { units: Math.round(units * 100) / 100, record: `${w}-${l}${pu ? `-${pu}` : ''}`, n: w + l + pu };
}

/** One member's row for the days, from graded positions. */
export function rowFor(handle, graded, from, to, key = null) {
  const t = tally(graded.filter((p) => inRange(p, from, to)));
  return { h: handle, ...(key ? { k: key } : {}), u: t.units, rec: t.record, n: t.n, roi: t.roi, q: t.n >= QUALIFY };
}

const byScore = (a, b) => (b.u - a.u) || ((b.roi ?? -1e9) - (a.roi ?? -1e9)) || (b.n - a.n) || (a.h < b.h ? -1 : 1);

/** Qualified rows ranked; the rest follow without a rank. */
export function rankRows(rows) {
  const q = rows.filter((r) => r.q).sort(byScore).map((r, i) => ({ ...r, rank: i + 1 }));
  const rest = rows.filter((r) => !r.q).sort(byScore).map((r) => ({ ...r, rank: null }));
  return [...q, ...rest];
}

function longestRunNow(graded, today) {
  const net = new Map();
  for (const p of graded) net.set(p.date, (net.get(p.date) || 0) + p.profit);
  let run = 0;
  for (const d of [...net.keys()].filter((x) => x <= today).sort().reverse()) {
    if (net.get(d) > 0) run++;
    else break;
  }
  return run;
}

/**
 * members: [{ handle, key, hidden, positions }]. Returns the public board.
 */
export function buildBoard({ members, pnlPicks, now = Date.now() }) {
  const pnlIndex = indexPnl(pnlPicks);
  const today = etDate(now);
  const yesterday = addDays(today, -1);
  const week = contestWeek(now);
  const last = previousWeek(now);
  const people = (members || [])
    .filter((m) => m && m.handle && !m.hidden)
    .map((m) => ({
      handle: m.handle,
      key: m.key || null,
      graded: (m.positions || []).map((p) => gradePosition(p, { lockedPicks: null, pnlIndex })).filter((p) => p.graded),
    }))
    .filter((m) => m.graded.length);

  const weekRows = rankRows(people.map((m) => rowFor(m.handle, m.graded, week.start, today, m.key)).filter((r) => r.n));
  const before = new Map(
    rankRows(people.map((m) => rowFor(m.handle, m.graded, week.start, yesterday, m.key)).filter((r) => r.n))
      .filter((r) => r.rank).map((r) => [r.h, r.rank]),
  );
  const line = lineFor(pnlPicks, week.start, today);

  const ach = new Map();
  const counts = {};
  for (const m of people) {
    const list = achievements(m.graded, pnlPicks, today);
    ach.set(m.handle, list.filter((a) => a.tier > 0).length);
    for (const a of list) {
      counts[a.id] = counts[a.id] || [0, 0, 0];
      for (let t = 1; t <= 3; t++) if (a.tier >= t) counts[a.id][t - 1]++;
    }
  }
  const pct = (n) => (people.length ? Math.round((n / people.length) * 1000) / 10 : 0);
  const rarity = Object.fromEntries(Object.entries(counts).map(([id, c]) => [id, c.map(pct)]));

  const entries = weekRows.slice(0, MAX_ENTRIES).map((r) => {
    const m = people.find((x) => x.handle === r.h);
    const prev = before.get(r.h);
    return {
      ...r,
      mv: r.rank && prev ? prev - r.rank : null,
      b: ach.get(r.h) || 0,
      st: longestRunNow(m.graded, today),
    };
  });

  const lastRows = rankRows(people.map((m) => rowFor(m.handle, m.graded, last.start, last.end, m.key)).filter((r) => r.n));
  const lastLine = lineFor(pnlPicks, last.start, last.end);
  const season = rankRows(people.map((m) => rowFor(m.handle, m.graded, BOARD_START, today, m.key)).map((r) => ({ ...r, q: r.n >= SEASON_MIN })))
    .filter((r) => r.rank).slice(0, 25);

  return {
    v: 1,
    generatedAt: new Date(now).toISOString(),
    week: { ...week },
    line,
    entrants: weekRows.length,
    qualified: weekRows.filter((r) => r.rank).length,
    beating: weekRows.filter((r) => r.rank && r.u > line.units).length,
    entries,
    season,
    lastWeek: {
      ...last,
      line: lastLine,
      entrants: lastRows.length,
      beating: lastRows.filter((r) => r.rank && r.u > lastLine.units).length,
      top: lastRows.filter((r) => r.rank).slice(0, 3),
    },
    members: people.length,
    rarity,
  };
}

/**
 * The board as this member sees it: their live row in place of the hourly
 * one, ranks recomputed, and where the line falls.
 */
export function standing(board, handle, live, key = null) {
  if (!board) return null;
  const mine = (r) => r.h === handle || (key && r.k === key);
  let rows = (board.entries || []).filter((r) => !mine(r));
  const old = (board.entries || []).find(mine) || null;
  if (live && live.n) rows.push({ ...old, ...live, h: handle, b: live.b ?? old?.b ?? 0, st: live.st ?? old?.st ?? 0, mv: old?.mv ?? null });
  else if (old) rows.push({ ...old, h: handle });
  rows = rankRows(rows).map((r) => ({ ...r, me: mine(r) }));
  const me = rows.find((r) => r.me) || null;
  const lineU = board.line?.units ?? 0;
  const qualified = rows.filter((r) => r.rank);
  const lineAt = qualified.filter((r) => r.u > lineU).length;
  return {
    rows,
    me,
    rank: me?.rank ?? null,
    of: qualified.length,
    entrants: rows.length,
    lineAt,
    line: board.line,
    gap: me ? Math.round((lineU - me.u) * 100) / 100 : null,
    beating: qualified.filter((r) => r.u > lineU).length,
    toQualify: me && !me.q ? QUALIFY - me.n : me ? 0 : QUALIFY,
  };
}

export const SORTS = [
  { id: 'u', label: 'Units' },
  { id: 'roi', label: 'ROI' },
  { id: 'win', label: 'Win %' },
  { id: 'st', label: 'Streak' },
];

export function winPct(rec) {
  const m = /^(\d+)-(\d+)/.exec(String(rec || ''));
  if (!m) return null;
  const w = Number(m[1]);
  const l = Number(m[2]);
  return w + l ? Math.round((w / (w + l)) * 1000) / 10 : null;
}

/** Ranked rows re-ranked by another measure; ties go to units. */
export function sortRows(rows, by = 'u') {
  if (by === 'u') return rows;
  const val = (r) => (by === 'roi' ? r.roi : by === 'win' ? winPct(r.rec) : r.st) ?? -1e9;
  const q = rows.filter((r) => r.rank).sort((a, b) => (val(b) - val(a)) || (b.u - a.u) || (a.h < b.h ? -1 : 1)).map((r, i) => ({ ...r, rank: i + 1, mv: null }));
  return [...q, ...rows.filter((r) => !r.rank)];
}

/** Two letters and a hue for a handle's avatar. */
export function monogram(handle) {
  const parts = String(handle || '?').split(/[-_\s]+/).filter((x) => x && !/^\d+$/.test(x));
  const letters = ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
  let h = 0;
  for (const ch of String(handle || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { letters, hue: h % 360 };
}

/** "2d 14h", "14h 03m", "3m 20s". */
export function countdownParts(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}
export function countdownShort(ms) {
  const { d, h, m, s } = countdownParts(ms);
  const p = (n) => String(n).padStart(2, '0');
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${p(m)}m`;
  return `${m}m ${p(s)}s`;
}

/**
 * The member's notifications: results, achievements and contest news,
 * newest first. `feed` holds the moments already shown (kept in prefs).
 */
export function inboxItems({ graded, feed = [], now = Date.now(), days = 7 }) {
  const since = now - days * 864e5;
  const items = (graded || [])
    .filter((p) => p.settled?.at && p.settled.at >= since)
    .map((p) => ({
      id: `r:${p.id}`,
      kind: p.outcome === 'WIN' ? 'win' : p.outcome === 'LOSS' ? 'loss' : 'push',
      at: p.settled.at,
      title: `${p.selection} ${p.outcome === 'WIN' ? 'won' : p.outcome === 'LOSS' ? 'lost' : 'pushed'}`,
      units: p.profit,
      body: `${p.stance === 'tail' ? 'Tailed' : 'Faded'} ${p.sport || ''} \u00b7 ${p.units}u`,
      posId: p.id,
    }));
  for (const f of feed || []) if (f && f.at >= since) items.push(f);
  return items.sort((a, b) => b.at - a.at).slice(0, 40);
}
