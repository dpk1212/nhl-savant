/**
 * My Flow achievements: tiered milestones from a member's graded
 * positions. Each has bronze, silver and gold thresholds (or one step),
 * the member's value, and how far they are from the next tier. Pure.
 */
import { headToHead, boardWeeks } from './myFlowAnalytics.js';

export const TIERS = ['bronze', 'silver', 'gold'];

function longestWinningDays(list) {
  const net = new Map();
  for (const p of list) net.set(p.date, (net.get(p.date) || 0) + p.profit);
  let best = 0, run = 0;
  for (const d of [...net.keys()].sort()) {
    run = net.get(d) > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

function perfectNights(list) {
  const byDay = new Map();
  for (const p of list) {
    if (!byDay.has(p.date)) byDay.set(p.date, []);
    byDay.get(p.date).push(p);
  }
  return [...byDay.values()].filter((ps) => ps.length >= 3 && ps.every((p) => p.outcome === 'WIN')).length;
}

function greenMonths(list) {
  const m = new Map();
  for (const p of list) {
    const k = p.date.slice(0, 7);
    const r = m.get(k) || { n: 0, u: 0 };
    r.n++; r.u += p.profit;
    m.set(k, r);
  }
  return [...m.values()].filter((r) => r.n >= 20 && r.u > 0).length;
}

/** Wins over the sharp the member had lost to most, after the third loss. */
function settledScores(list) {
  const sorted = [...list].sort((a, b) => (a.commenceMs || 0) - (b.commenceMs || 0) || (a.date < b.date ? -1 : 1));
  const losses = new Map();
  let settled = 0;
  const done = new Set();
  for (const p of sorted) {
    for (const s of p.sharpsAgainst || []) {
      if (p.outcome === 'LOSS') losses.set(s, (losses.get(s) || 0) + 1);
      else if (p.outcome === 'WIN' && (losses.get(s) || 0) >= 3 && !done.has(s)) { done.add(s); settled++; }
    }
  }
  return settled;
}

export const ACHIEVEMENTS = [
  { id: 'record', name: 'Track record', unit: 'graded positions', steps: [10, 50, 200], value: (c) => c.list.length },
  { id: 'board', name: 'Beat the board', unit: 'weeks ahead of Sharp Flow', steps: [1, 4, 12], value: (c) => c.weeks.beaten },
  { id: 'slayer', name: 'Sharp slayer', unit: 'different sharps beaten', steps: [3, 10, 25], value: (c) => c.h2h.rows.filter((r) => r.beat > 0).length },
  { id: 'giant', name: 'Giant killer', unit: 'wins against a proven sharp', steps: [5, 20, 50], value: (c) => c.h2h.rows.reduce((s, r) => s + r.beat, 0) },
  { id: 'streak', name: 'Hot streak', unit: 'winning days in a row', steps: [3, 5, 8], value: (c) => longestWinningDays(c.list) },
  { id: 'perfect', name: 'Perfect night', unit: 'nights of 3+ with no loss', steps: [1, 3, 10], value: (c) => perfectNights(c.list) },
  { id: 'contrarian', name: 'Contrarian', unit: 'winning fades', steps: [3, 10, 25], value: (c) => c.list.filter((p) => p.stance === 'fade' && p.outcome === 'WIN').length },
  { id: 'believer', name: 'Max believer', unit: 'Max plays tailed', steps: [5, 20, 50], value: (c) => c.list.filter((p) => p.stance === 'tail' && p.level === 'Max').length },
  { id: 'dog', name: 'Dog day', unit: 'wins at +150 or longer', steps: [3, 10, 25], value: (c) => c.list.filter((p) => p.outcome === 'WIN' && Number(p.odds) >= 150).length },
  { id: 'green', name: 'Green month', unit: 'up months of 20+ bets', steps: [1, 3, 6], value: (c) => greenMonths(c.list) },
  { id: 'ally', name: 'Ride with the best', unit: 'wins alongside your best ally', steps: [5, 15, 30], value: (c) => (c.h2h.ally ? c.h2h.ally.withWon : 0) },
  { id: 'score', name: 'Settle the score', unit: 'sharps beaten after losing to them 3 times', steps: [1], value: (c) => settledScores(c.list) },
];

/**
 * list: graded positions. Returns every achievement with its tier (0 = not
 * yet, 1..3), value, the next threshold, and progress toward it (0..1).
 */
export function achievements(list, pnlPicks, today) {
  const c = { list, h2h: headToHead(list), weeks: boardWeeks(list, pnlPicks, today) };
  return ACHIEVEMENTS.map((a) => {
    const value = a.value(c);
    const tier = a.steps.filter((s) => value >= s).length;
    const maxed = tier >= a.steps.length;
    const next = maxed ? null : a.steps[tier];
    const prev = tier ? a.steps[tier - 1] : 0;
    return {
      id: a.id,
      name: a.name,
      unit: a.unit,
      value,
      tier,
      tierName: tier ? (a.steps.length === 1 ? 'gold' : TIERS[tier - 1]) : null,
      single: a.steps.length === 1,
      next,
      progress: maxed ? 1 : Math.max(0, Math.min(1, (value - prev) / (next - prev))),
      maxed,
    };
  }).sort((x, y) => (y.tier - x.tier) || (y.progress - x.progress));
}
