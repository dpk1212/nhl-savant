/**
 * My Flow: preview switch, building a tail or fade, grading, and the
 * numbers on the My Flow tab. Usage: node tests/testMyFlow.mjs
 */
import assert from 'node:assert/strict';
import { flowFromHref, resolveMyFlow } from '../src/lib/myFlowPreview.js';
import {
  buildPosition, canFade, clampUnits, gradePosition, indexPnl, makeHandle, payout,
  periodStart, positionId, summarizeFlow, INSIGHT_MIN,
} from '../src/lib/myFlow.js';

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// ── switch ──────────────────────────────────────────────────────────────
eq(flowFromHref('https://sharpflowhq.com/?flow=1#/'), '1', 'on from query');
eq(flowFromHref('https://sharpflowhq.com/#/?flow=0'), '0', 'off from hash query');
eq(flowFromHref('https://sharpflowhq.com/?flow=10'), null, 'no partial match');
eq(resolveMyFlow('https://x/', null), false, 'off by default');
eq(resolveMyFlow('https://x/', '1'), true, 'remembered');
eq(resolveMyFlow('https://x/?flow=0', '1'), false, 'address wins');

// ── building a position ─────────────────────────────────────────────────
const NOW = Date.parse('2026-12-10T19:00:00Z');
const face = {
  id: '2026-12-10_NBA_bos-nyk:home', sport: 'NBA', marketType: 'ml', side: 'home',
  away: 'Boston Celtics', home: 'New York Knicks', pickLabel: 'Knicks ML', ourMarketLabel: 'Knicks ML',
  oppMarketLabel: 'Celtics ML', units: 3, fullUnits: 3, bestOdds: -138, bestBook: 'FanDuel',
  oppBestOdds: 120, oppBestBook: 'DraftKings', commenceMs: NOW + 60 * 60000,
  mapWallets: [
    { short: 'aaa111', side: 'ours', proven: true }, { short: 'bbb222', side: 'ours', proven: false },
    { short: 'ccc333', side: 'against', proven: true },
  ],
};
const play = { key: face.id, team: 'Knicks', sport: 'NBA', away: face.away, home: face.home };

const tail = buildPosition({ face, play, stance: 'tail', now: NOW });
eq([tail.selection, tail.odds, tail.book, tail.units, tail.ourUnits], ['Knicks ML', -138, 'FanDuel', 3, 3], 'tail copies our side, price and stake');
eq([tail.level, tail.phase, tail.vsBoard, tail.date], ['Very strong', 'pre_lock', 'with', '2026-12-10'], 'tail tags');
eq([tail.sharpsWith, tail.sharpsAgainst], [['aaa111'], ['ccc333']], 'only proven sharps, by side');
eq(tail.id, positionId(face.id), 'field-safe id');
ok(!/[.:/]/.test(tail.id), 'id has no path characters');

const fade = buildPosition({ face, play, stance: 'fade', units: 1.2, now: NOW + 50 * 60000 });
eq([fade.selection, fade.odds, fade.book, fade.units], ['Celtics ML', 120, 'DraftKings', 1], 'fade takes the other side at its price; units on the 0.5 step');
eq([fade.phase, fade.vsBoard, fade.sharpsWith, fade.sharpsAgainst], ['post_lock', 'against', ['ccc333'], ['aaa111']], 'fade after lock flips the sharps');
eq(fade.toWin, 1.2, 'to win at +120 on 1u');

eq(buildPosition({ face, play, stance: 'tail', now: face.commenceMs }).error, 'started', 'no tail once started');
eq(buildPosition({ face: { ...face, outcome: 'WIN' }, play, stance: 'tail', now: NOW }).error, 'started', 'no tail on a graded play');
eq(buildPosition({ face: { ...face, oppBestOdds: null }, play, stance: 'fade', now: NOW }).error, 'no_fade', 'no fade without the other price');
ok(!canFade({ ...face, sport: 'SOC' }), 'no fade on a soccer moneyline (draw)');
ok(canFade({ ...face, sport: 'SOC', marketType: 'total' }), 'soccer totals can be faded');
eq(buildPosition({ face: { ...face, fullUnits: 0, units: 0 }, play, stance: 'tail', now: NOW }).units, 1, 'no stake of ours: 1u');
eq([clampUnits(9), clampUnits(0.1), clampUnits(2.24)], [5, 0.5, 2], 'units clamp to 0.5–5 on 0.5 steps');

// ── grading ─────────────────────────────────────────────────────────────
const locked = { '2026-12-10_NBA_bos-nyk': { sides: { home: { status: 'COMPLETED', result: { outcome: 'LOSS' } } } } };
const gt = gradePosition(tail, { lockedPicks: locked });
const gf = gradePosition(fade, { lockedPicks: locked });
eq([gt.outcome, gt.profit], ['LOSS', -3], 'tail loses with our play');
eq([gf.outcome, gf.profit], ['WIN', 1.2], 'fade wins at its own price');
const push = gradePosition(fade, { lockedPicks: { '2026-12-10_NBA_bos-nyk': { sides: { home: { status: 'COMPLETED', result: { outcome: 'PUSH' } } } } } });
eq([push.outcome, push.profit], ['PUSH', 0], 'push is a push both ways');
eq(gradePosition(tail, {}).graded, false, 'ungraded without a result');
const fromFile = gradePosition(tail, { pnlIndex: indexPnl([{ date: '2026-12-10', sport: 'NBA', marketType: 'ml', away: 'Boston Celtics', home: 'New York Knicks', team: 'Knicks', outcome: 'WIN' }]) });
eq([fromFile.outcome, fromFile.profit], ['WIN', 2.17], 'older plays grade from the record file');
eq(Math.round(payout(1, -110) * 100) / 100, 0.91, 'payout at -110');

// ── the tab's numbers ───────────────────────────────────────────────────
eq(periodStart('week', '2026-12-10'), '2026-12-07', 'week starts Monday');
eq(periodStart('month', '2026-12-10'), '2026-12-01', 'month');
eq(periodStart('season', '2026-12-10'), '2026-06-01', 'season = current model');

const mk = (i, o) => ({
  id: `p${i}`, playKey: `d${i}:home`, docId: `d${i}`, sideKey: 'home', stance: 'tail', date: '2026-12-08',
  sport: 'NBA', marketType: 'ml', away: `A${i}`, home: `H${i}`, team: `H${i}`, odds: -110, units: 1,
  level: 'Max', sharpsWith: [], sharpsAgainst: [], ...o,
});
const pnl = [];
const positions = [];
for (let i = 0; i < 12; i++) {
  const win = i < 8;
  pnl.push({ date: '2026-12-08', sport: 'NBA', marketType: 'ml', away: `A${i}`, home: `H${i}`, team: `H${i}`, outcome: win ? 'WIN' : 'LOSS', profit: win ? 0.91 : -1, units: 1, v8_agsTier: 'LOCK' });
  positions.push(mk(i, i >= 10 ? { stance: 'fade', odds: 100, sharpsAgainst: ['ddd444'] } : { sharpsWith: ['aaa111'] }));
}
// two board plays the member skipped, one before their first position
pnl.push({ date: '2026-12-09', sport: 'NHL', marketType: 'ml', away: 'X', home: 'Y', team: 'Y', outcome: 'WIN', profit: 2, units: 2, v8_agsTier: 'LOCK' });
pnl.push({ date: '2026-12-01', sport: 'NHL', marketType: 'ml', away: 'Q', home: 'R', team: 'R', outcome: 'WIN', profit: 1, units: 1, v8_agsTier: 'LOCK' });
// cancelled board play is ignored
pnl.push({ date: '2026-12-09', sport: 'NHL', marketType: 'ml', away: 'C', home: 'D', team: 'D', outcome: 'LOSS', profit: -1, units: 1, cancelled: true, v8_agsTier: 'LOCK' });
const openPos = mk(99, { date: '2026-12-10', docId: 'live', commenceMs: NOW + 1000 });

const s = summarizeFlow({ positions: [...positions, openPos], pnlPicks: pnl, period: 'month', today: '2026-12-10' });
eq(s.open.map((p) => p.id), ['p99'], 'ungraded positions are open');
eq([s.me.record, s.me.n], ['10-2', 12], 'member record');
eq(s.vsBoard.tail.record, '8-2', 'tails');
eq([s.vsBoard.fade.record, s.vsBoard.fade.units], ['2-0', 2], 'fades win when the board loses, at +100');
eq([s.vsBoard.skipped.plays, s.vsBoard.skipped.units], [1, 2], 'skipped counts only board plays since the first position');
eq(s.board.record, '10-4', 'board record over the month, cancelled excluded');
const aaa = s.sharps.find((x) => x.short === 'aaa111');
eq([aaa.with.record, aaa.against.n], ['8-2', 0], 'record with a sharp');
eq(s.sharps.find((x) => x.short === 'ddd444').against.record, '2-0', 'record against a sharp');
ok(s.insights.length > 0 && s.insights[0].text.includes('Max'), 'insight after enough bets');
eq(s.toUnlock, 0, 'unlocked');
const few = summarizeFlow({ positions: positions.slice(0, 3), pnlPicks: pnl, period: 'month', today: '2026-12-10' });
eq([few.insights.length, few.toUnlock], [0, INSIGHT_MIN - 3], 'no insights before enough graded bets');

// ── handle ──────────────────────────────────────────────────────────────
ok(/^[a-z]+-[a-z]+-\d{4}$/.test(makeHandle('uid-1')), 'handle shape');
eq(makeHandle('uid-1'), makeHandle('uid-1'), 'handle is stable');
ok(makeHandle('uid-1') !== makeHandle('uid-2'), 'handles differ');

console.log(`testMyFlow: ${n} checks passed`);
