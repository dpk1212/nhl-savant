/**
 * Beat the Sharps board: the contest week, ranks, the line, the member's
 * live row, rarity, privacy and the inbox. Usage: node tests/testMyFlowBoard.mjs
 */
import assert from 'node:assert/strict';
import {
  buildBoard, contestWeek, sortRows, winPct, countdownShort, inboxItems, lineFor, memberKey, monogram, previousWeek, QUALIFY, rankRows, standing,
} from '../src/lib/myFlowBoard.js';

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// Thursday Dec 10 2026, 1 PM ET
const NOW = Date.parse('2026-12-10T18:00:00Z');

// ── week ────────────────────────────────────────────────────────────────
const w = contestWeek(NOW);
eq([w.start, w.end, w.label], ['2026-12-07', '2026-12-13', 'Week of Dec 7'], 'Monday to Sunday');
eq(new Date(w.endsAt).toISOString(), '2026-12-14T04:59:59.999Z', 'ends Sunday 11:59:59 PM EST');
eq(contestWeek(Date.parse('2026-07-15T16:00:00Z')).endsAt, Date.parse('2026-07-20T03:59:59.999Z'), 'EDT in summer');
eq(previousWeek(NOW).start, '2026-11-30', 'last week');
eq(w.number, 1, 'week 1 is the launch week');

// ── positions ───────────────────────────────────────────────────────────
let k = 0;
const pos = (date, outcome, units = 1, odds = 100, stance = 'tail') => ({
  id: `p${k++}`, date, stance, units, odds, sport: 'NBA', marketType: 'ml', selection: 'X ML',
  settled: { side: stance === 'fade' ? (outcome === 'WIN' ? 'LOSS' : outcome === 'LOSS' ? 'WIN' : outcome) : outcome, at: NOW - 3600000 },
});
const pnl = [
  { date: '2026-12-08', sport: 'NBA', marketType: 'ml', units: 2, outcome: 'WIN', profit: 2, v8_agsTier: 'LOCK' },
  { date: '2026-12-09', sport: 'NBA', marketType: 'ml', units: 2, outcome: 'LOSS', profit: -2, v8_agsTier: 'LOCK' },
  { date: '2026-12-09', sport: 'NHL', marketType: 'ml', units: 1, outcome: 'WIN', profit: 1.5, v8_agsTier: 'LOCK' },
  { date: '2026-12-01', sport: 'NHL', marketType: 'ml', units: 1, outcome: 'LOSS', profit: -1, v8_agsTier: 'LOCK' },
];
eq(lineFor(pnl, w.start, '2026-12-10'), { units: 1.5, record: '2-1', n: 3 }, 'the line is Sharp Flow this week');

const members = [
  { handle: 'ace-otter-1', positions: [pos('2026-12-08', 'WIN', 3), pos('2026-12-09', 'WIN', 2), pos('2026-12-10', 'LOSS', 1)] },
  { handle: 'bold-fox-2', positions: [pos('2026-12-08', 'WIN', 1), pos('2026-12-08', 'WIN', 1), pos('2026-12-09', 'WIN', 1), pos('2026-12-09', 'LOSS', 1)] },
  { handle: 'calm-elk-3', positions: [pos('2026-12-09', 'WIN', 5)] },
  { handle: 'shy-owl-4', hidden: true, positions: [pos('2026-12-08', 'WIN', 5), pos('2026-12-09', 'WIN', 5), pos('2026-12-09', 'WIN', 5)] },
  { handle: 'old-ram-5', positions: [pos('2026-12-01', 'WIN', 2), pos('2026-12-02', 'WIN', 2), pos('2026-12-02', 'LOSS', 1)] },
  { handle: 'new-cat-6', positions: [{ ...pos('2026-12-10', 'WIN'), settled: null }] },
];
const b = buildBoard({ members, pnlPicks: pnl, now: NOW });
eq(b.entries.map((r) => [r.h, r.rank, r.u, r.rec]), [
  ['ace-otter-1', 1, 4, '2-1'],
  ['bold-fox-2', 2, 2, '3-1'],
  ['calm-elk-3', null, 5, '1-0'],
], 'qualified ranked by units; one graded play is listed without a rank');
ok(!JSON.stringify(b).includes('shy-owl-4'), 'hidden members never appear');
ok(!JSON.stringify(b).includes('new-cat-6'), 'nothing graded, not listed');
eq([b.entrants, b.qualified, b.beating, b.line.units], [3, 2, 2, 1.5], 'counts against the line');
eq([b.entries[0].mv, b.entries[1].mv], [null, -1], 'movement since yesterday: newly ranked, and down one');
eq(b.lastWeek.top.map((r) => r.h), ['old-ram-5'], 'last week winner');
eq(b.lastWeek.line.units, -1, 'last week line');
eq(b.members, 4, 'members with a graded position');
ok(b.rarity.record && b.rarity.record.length === 3, 'rarity per tier');
ok(!/uid|positions|userId/.test(JSON.stringify(b)), 'no ids or raw positions');

// ── the member's view ───────────────────────────────────────────────────
const s = standing(b, 'calm-elk-3', { u: 7, rec: '2-0', n: QUALIFY, roi: 50, q: true });
eq([s.rank, s.of, s.lineAt, s.gap], [1, 3, 3, -5.5], 'live row ranks the member and clears the line');
eq(s.rows.find((r) => r.me).h, 'calm-elk-3', 'marked as me');
const s2 = standing(b, 'brand-new-9', null);
eq([s2.rank, s2.toQualify], [null, QUALIFY], 'not on the board yet');
eq(standing(null, 'x', null), null, 'no board, no standing');
eq(rankRows([{ h: 'a', u: 1, n: 3, roi: 10, q: true }, { h: 'b', u: 1, n: 3, roi: 20, q: true }]).map((r) => r.h), ['b', 'a'], 'ties go to ROI');

// ── renames ─────────────────────────────────────────────────────────────
const K = memberKey('uid-abc');
eq(K, memberKey('uid-abc'), 'key is stable');
ok(K !== memberKey('uid-abd') && !K.includes('uid'), 'key differs per member and hides the id');
const kb = buildBoard({ members: [{ ...members[0], key: K }, members[1]], pnlPicks: pnl, now: NOW });
eq(kb.entries.find((r) => r.h === 'ace-otter-1').k, K, 'board rows carry the key');
const renamed = standing(kb, 'sharp-flow-dale', { u: 4, rec: '2-1', n: 3, roi: 60, q: true }, K);
eq(renamed.rows.map((r) => r.h), ['sharp-flow-dale', 'bold-fox-2'], 'a rename replaces the old row instead of adding one');
eq(renamed.rows.filter((r) => r.me).length, 1, 'one row is me');
const quiet = standing(kb, 'sharp-flow-dale', null, K);
eq(quiet.rows.map((r) => r.h), ['sharp-flow-dale', 'bold-fox-2'], 'renamed before the next hourly build, no live row');

// ── sorting ─────────────────────────────────────────────────────────────
const sr = [
  { h: 'a', rank: 1, u: 5, roi: 10, rec: '3-2', st: 1, n: 5, q: true },
  { h: 'b', rank: 2, u: 3, roi: 40, rec: '3-0', st: 4, n: 3, q: true },
  { h: 'c', rank: null, u: 9, roi: 90, rec: '1-0', st: 1, n: 1, q: false },
];
eq(sortRows(sr, 'roi').map((r) => [r.h, r.rank]), [['b', 1], ['a', 2], ['c', null]], 'by ROI, unranked stay unranked');
eq(sortRows(sr, 'win').map((r) => r.h), ['b', 'a', 'c'], 'by win %');
eq(sortRows(sr, 'st')[0].h, 'b', 'by streak');
eq(sortRows(sr, 'u'), sr, 'units is the board order');
eq(winPct('3-1-1'), 75, 'win % ignores pushes');

// ── bits ────────────────────────────────────────────────────────────────
eq(monogram('quiet-badger-5001').letters, 'QB', 'monogram');
eq(monogram('quiet-badger-5001').hue, monogram('quiet-badger-5001').hue, 'stable hue');
eq(countdownShort((2 * 86400 + 14 * 3600 + 5) * 1000), '2d 14h', 'days');
eq(countdownShort((3 * 3600 + 4 * 60) * 1000), '3h 04m', 'hours');
eq(countdownShort(65 * 1000), '1m 05s', 'minutes');
const inbox = inboxItems({
  graded: [{ id: 'a', selection: 'Spartans ML', outcome: 'WIN', profit: 2.9, stance: 'tail', sport: 'CBB', units: 5, settled: { at: NOW - 1000 } }],
  feed: [{ id: 'ach:streak:1', kind: 'ach', at: NOW, title: 'Hot streak' }, { id: 'old', kind: 'ach', at: NOW - 30 * 864e5, title: 'old' }],
  now: NOW,
});
eq(inbox.map((x) => x.id), ['ach:streak:1', 'r:a'], 'newest first, last seven days');
eq(inbox[1].title, 'Spartans ML won', 'result line');

console.log(`testMyFlowBoard: ${n} checks passed`);
