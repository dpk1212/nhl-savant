/**
 * The locked page as a list: plays grouped by strength, lock time, or sport.
 * Display only. It orders and folds what the feed already holds and never
 * sizes a bet. Strength follows the full-book stake, the same as the card.
 */
import { STAKE_LEVELS, stakeLevel } from './stakeLevel.js';
import { compareLockedPicks } from './lockedPickSort.js';
import { lockClock } from './lockClock.js';
import { isResolvedLockedPick, lockedGameStarted } from './lockedStatus.js';
import { scaleUnits, unscaleUnits } from './unitDisplayScale.js';

export const PLAY_MODES = ['strength', 'time', 'sport'];

/** The lightest group shows this many rows before the fold. */
export const FOLD_KEEP = 2;
/** A group this small is never folded. */
export const FOLD_FROM = 4;

/** Full-book stake bounds for each level, low to high. */
const LEVEL_BOUNDS = { 1: [null, 1], 2: [1.5, 2.5], 3: [3, 3.5], 4: [4, 5] };

export function fmtUnits(u) {
  const n = Number(u);
  if (!Number.isFinite(n)) return '0u';
  const r = Math.round(n * 100) / 100;
  return `${Number.isInteger(r) ? r : Number.isInteger(r * 10) ? r.toFixed(1) : r.toFixed(2)}u`;
}

/** '1.5–2.5u', in the units the member sees. */
export function levelRange(level, scale) {
  const b = LEVEL_BOUNDS[level];
  if (!b) return '';
  const hi = fmtUnits(scaleUnits(b[1], scale));
  if (b[0] == null) return `up to ${hi}`;
  return `${fmtUnits(scaleUnits(b[0], scale)).replace('u', '')}\u2013${hi}`;
}

/** Level of a pick on the full book, whatever unit book the member picked. */
export function pickLevel(p, scale) {
  if (!p || p.isMonitoring) return null;
  return stakeLevel(unscaleUnits(p.units, scale)) || null;
}

export function resolveMode(bySport, sort) {
  if (bySport) return 'sport';
  return sort === 'time' ? 'time' : 'strength';
}

const plays = (n) => `${n} ${n === 1 ? 'play' : 'plays'}`;
const sumUnits = (rows) => rows.reduce((s, p) => s + (Number(p.units) || 0), 0);

function lockBucket(p, now) {
  if (isResolvedLockedPick(p)) return 'settled';
  const clock = lockClock(Number(p?.commenceMs), now);
  if (!clock) return 'open';
  // Locked and not started: the fifteen minutes before the start.
  if (clock.state === 'locked') return lockedGameStarted(p, now) ? 'live' : 'starting';
  return clock.state;
}

/** The plays about to start lead the list; a started game sits below the open ones. */
const TIME_GROUPS = [
  { id: 'starting', title: 'Locked \u00b7 starts soon' },
  { id: 'soon', title: 'Locks within the hour' },
  { id: 'open', title: 'Locks later' },
  { id: 'live', title: 'Live' },
  { id: 'settled', title: 'Settled' },
];

export function planPlayList(picks, { mode = 'strength', sort = 'units', now = Date.now(), scale = null } = {}) {
  const list = Array.isArray(picks) ? picks : [];
  const staked = [];
  const tracked = [];
  for (const p of list) (pickLevel(p, scale) ? staked : tracked).push(p);

  // Inside a group: lock time in the time view, otherwise the committed order.
  const inner = mode === 'time' ? 'time' : sort === 'time' ? 'units' : sort;
  const cmp = (a, b) => compareLockedPicks(a, b, inner);
  staked.sort(cmp);
  tracked.sort(cmp);

  const groups = [];
  if (mode === 'time') {
    for (const g of TIME_GROUPS) {
      const rows = staked.filter((p) => lockBucket(p, now) === g.id);
      if (!rows.length) continue;
      groups.push({ id: g.id, title: g.title, level: null, note: `${fmtUnits(sumUnits(rows))} \u00b7 ${plays(rows.length)}`, rows, folded: [] });
    }
  } else if (mode === 'sport') {
    const by = new Map();
    for (const p of staked) {
      const id = String(p.sport || 'Other').toUpperCase();
      if (!by.has(id)) by.set(id, []);
      by.get(id).push(p);
    }
    const order = [...by.entries()].sort((a, b) => sumUnits(b[1]) - sumUnits(a[1]) || a[0].localeCompare(b[0]));
    for (const [id, rows] of order) {
      groups.push({ id, title: id, level: null, note: `${fmtUnits(sumUnits(rows))} \u00b7 ${plays(rows.length)}`, rows, folded: [] });
    }
  } else {
    for (const lv of [...STAKE_LEVELS].reverse()) {
      const all = staked.filter((p) => pickLevel(p, scale).level === lv.level);
      if (!all.length) continue;
      const fold = lv.level === 1 && all.length >= FOLD_FROM;
      groups.push({
        id: `level-${lv.level}`,
        title: lv.name,
        level: lv.level,
        note: `${levelRange(lv.level, scale)} \u00b7 ${plays(all.length)}`,
        rows: fold ? all.slice(0, FOLD_KEEP) : all,
        folded: fold ? all.slice(FOLD_KEEP) : [],
        foldLabel: fold ? `${all.length - FOLD_KEEP} more ${lv.name.toLowerCase()} plays` : null,
      });
    }
  }

  const units = sumUnits(staked);
  const bits = [];
  bits.push(staked.length ? plays(staked.length) : 'No plays yet');
  if (staked.length) bits.push(`${fmtUnits(units)} staked`);
  if (tracked.length) bits.push(staked.length ? `${tracked.length} more with no stake` : `${tracked.length} with no stake`);

  return {
    mode,
    groups,
    tracked,
    trackedLabel: tracked.length
      ? `No stake \u00b7 ${tracked.length} ${tracked.length === 1 ? 'position' : 'positions'} we are tracking`
      : null,
    summary: { plays: staked.length, units, tracked: tracked.length, text: bits.join(' \u00b7 ') },
    first: groups[0]?.rows[0] || tracked[0] || null,
  };
}
