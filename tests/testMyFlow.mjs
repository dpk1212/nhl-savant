/**
 * My Flow: preview switch, building a tail or fade, grading, and the
 * numbers on the My Flow tab. Usage: node tests/testMyFlow.mjs
 */
import assert from 'node:assert/strict';
import { flowFromHref, resolveMyFlow } from '../src/lib/myFlowPreview.js';
import { planFlowAlerts } from '../src/lib/myFlowAlerts.js';
import { sharpName } from '../src/lib/sharpNames.js';
import {
  buildPosition, canFade, clampUnits, gradePosition, indexPnl, makeHandle, payout,
  periodStart, positionId, summarizeFlow, INSIGHT_MIN,
  dayStrip, edgeAndLeak, fmtAmount, fmtMoney, groupLabel, whatIf,
  parseOdds, playDropped, priceOf, scalePnlPicks, stepUnits,
} from '../src/lib/myFlow.js';

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

// ── switch ──────────────────────────────────────────────────────────────
eq(flowFromHref('https://sharpflowhq.com/?flow=1#/'), '1', 'on from query');
eq(flowFromHref('https://sharpflowhq.com/#/?flow=0'), '0', 'off from hash query');
eq(flowFromHref('https://sharpflowhq.com/?flow=10'), null, 'no partial match');
eq(resolveMyFlow('https://x/', null), true, 'on by default');
eq(resolveMyFlow('https://x/', '0'), false, 'off once this browser asked');
eq(resolveMyFlow('https://x/?flow=1', '0'), true, 'back on from the address');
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
eq([fade.selection, fade.odds, fade.book, fade.units], ['Celtics ML', 120, 'DraftKings', 1.25], 'fade takes the other side at its price; units on the quarter grid');
eq([fade.phase, fade.vsBoard, fade.sharpsWith, fade.sharpsAgainst], ['post_lock', 'against', ['ccc333'], ['aaa111']], 'fade after lock flips the sharps');
eq(fade.toWin, 1.5, 'to win at +120 on 1.25u');

eq(buildPosition({ face, play, stance: 'tail', now: face.commenceMs }).error, 'started', 'no tail once started');
eq(buildPosition({ face: { ...face, outcome: 'WIN' }, play, stance: 'tail', now: NOW }).error, 'started', 'no tail on a graded play');
eq(buildPosition({ face: { ...face, oppBestOdds: null }, play, stance: 'fade', now: NOW }).error, 'no_fade', 'no fade without the other price');
ok(!canFade({ ...face, sport: 'SOC' }), 'no fade on a soccer moneyline (draw)');
ok(canFade({ ...face, sport: 'SOC', marketType: 'total' }), 'soccer totals can be faded');
eq(buildPosition({ face: { ...face, fullUnits: 0, units: 0 }, play, stance: 'tail', now: NOW }).units, 1, 'no stake of ours: 1u');
eq([clampUnits(9), clampUnits(0.1), clampUnits(2.2)], [5, 0.25, 2.25], 'units clamp to 0.25–5 on the quarter grid');
eq([stepUnits(1, 1), stepUnits(1, -1), stepUnits(0.5, 1), stepUnits(2, -1), stepUnits(5, 1), stepUnits(0.25, -1)], [1.5, 0.75, 0.75, 1.5, 5, 0.25], 'stepper: halves from 1u, quarters below');

// ── grading ─────────────────────────────────────────────────────────────
const locked = { '2026-12-10_NBA_bos-nyk': { sides: { home: { status: 'COMPLETED', result: { outcome: 'LOSS' } } } } };
const gt = gradePosition(tail, { lockedPicks: locked });
const gf = gradePosition(fade, { lockedPicks: locked });
eq([gt.outcome, gt.profit], ['LOSS', -3], 'tail loses with our play');
eq([gf.outcome, gf.profit], ['WIN', 1.5], 'fade wins at its own price');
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

// ── dollars ─────────────────────────────────────────────────────────────
eq([fmtMoney(4.28, 50), fmtMoney(-1, 50), fmtMoney(0, 50), fmtMoney(30, 100)], ['+$214', '\u2212$50', '$0', '+$3,000'], 'money');
eq([fmtAmount(2.17, { display: 'units' }), fmtAmount(2.17, { display: 'dollars', unitDollars: 25 }), fmtAmount(2.17, { display: 'dollars' })], ['+2.2u', '+$54', '+2.2u'], 'units or dollars, units until a unit size is set');

// ── what if ────────────────────────────────────────────────────────────
{
  const w = whatIf({ positions, pnlPicks: pnl, since: '2026-12-01', today: '2026-12-10' });
  const row = (id) => w.rows.find((r) => r.id === id);
  eq(w.since, '2026-12-08', 'what-if starts at the first graded position');
  eq([row('all').record, row('all').units], ['9-4', 5.28], 'every board play since then, at our stakes');
  eq(row('strong').n, 0, 'no Max or Very strong board plays in the sample');
  eq([row('actual').record, row('actual').actual], ['10-2', true], 'actual');
  eq(row('nofade').record, '8-2', 'without the fades');
  eq(whatIf({ positions: [], pnlPicks: pnl, since: '2026-12-01', today: '2026-12-10' }), null, 'nothing before a graded position');
}

// ── streak calendar ────────────────────────────────────────────────────
{
  const day = (d, profit) => ({ ...mk(d, { date: d, docId: `s${d}` }), units: 1, odds: 100 });
  const strip = (outs) => {
    const ps = []; const pp = [];
    outs.forEach(([d, o]) => { const p = day(d); ps.push(p); pp.push({ date: d, sport: 'NBA', marketType: 'ml', away: p.away, home: p.home, team: p.team, outcome: o }); });
    return dayStrip({ positions: ps, pnlPicks: pp, today: '2026-12-10', days: 5 });
  };
  const s1 = strip([['2026-12-06', 'WIN'], ['2026-12-08', 'LOSS'], ['2026-12-09', 'WIN'], ['2026-12-10', 'WIN']]);
  eq(s1.strip.map((x) => x.units), [1, null, -1, 1, 1], 'net units per day, oldest first, empty days null');
  eq([s1.current, s1.longest, s1.up, s1.down, s1.units], [2, 2, 3, 1, 2], 'streaks and totals');
}

// ── edge and leak ───────────────────────────────────────────────────────
{
  const el = edgeAndLeak({ positions, pnlPicks: pnl, since: '2026-12-01', min: 2 });
  eq([el.edge.label, el.edge.record], ['NBA moneylines', '8-2'], 'edge');
  eq(el.leak, null, 'no leak when every group is up');
  ok(edgeAndLeak({ positions: positions.slice(0, 5), pnlPicks: pnl, since: '2026-12-01' }) === null, 'nothing before enough graded positions');
  eq(groupLabel('CBB', 'total', 'fade'), 'fading college basketball totals', 'label');
}

// ── alerts ──────────────────────────────────────────────────────────────
{
  const lockAt = tail.commenceMs - 15 * 60000;
  const doc = { positions: { [tail.id]: tail }, prefs: { alerts: { locks: true, results: true, weekly: true } }, alerted: {} };
  const atLock = planFlowAlerts({ flowDoc: doc, now: lockAt + 60000 });
  eq(atLock.map((a) => a.type), ['lock'], 'lock alert right after the lock');
  ok(atLock[0].title === 'Locked: Knicks ML' && atLock[0].body.includes('\u2212138') && atLock[0].body.includes('3u'), 'lock text');
  eq(planFlowAlerts({ flowDoc: doc, now: lockAt - 60000 }).length, 0, 'nothing before the lock');
  eq(planFlowAlerts({ flowDoc: doc, now: lockAt + 40 * 60000 }).length, 0, 'no stale lock alert');
  eq(planFlowAlerts({ flowDoc: { ...doc, alerted: { [`lock_${tail.id}`]: 1 } }, now: lockAt + 60000 }).length, 0, 'never twice');
  eq(planFlowAlerts({ flowDoc: { ...doc, prefs: { alerts: { locks: false } } }, now: lockAt + 60000 }).length, 0, 'respects the switch');
  const res = planFlowAlerts({ flowDoc: doc, lockedPicks: locked, now: tail.commenceMs + 4 * 3600000 });
  eq(res.map((a) => [a.type, a.title]), [['result', 'Lost \u22123.0u: Knicks ML']], 'result alert');
  const dollars = planFlowAlerts({ flowDoc: { ...doc, prefs: { ...doc.prefs, display: 'dollars', unitDollars: 50 } }, lockedPicks: locked, now: tail.commenceMs + 4 * 3600000 });
  eq(dollars[0].title, 'Lost \u2212$150: Knicks ML', 'result in dollars');
  eq(planFlowAlerts({ flowDoc: doc, lockedPicks: locked, now: tail.commenceMs + 30 * 3600000 }).length, 0, 'no result alert for an old game');
  eq(planFlowAlerts({ flowDoc: { ...doc, positions: { [tail.id]: { ...tail, seed: true } } }, lockedPicks: locked, now: tail.commenceMs + 4 * 3600000 }).length, 0, 'seeded plays never alert');
  const mutedLive = { '2026-12-10_NBA_bos-nyk': { sides: { home: { lockStage: 'LOCKED', health: { status: 'MUTED' }, finalUnits: 0 } } } };
  const dr = planFlowAlerts({ flowDoc: doc, lockedPicks: mutedLive, now: lockAt - 3600000 });
  eq(dr.map((a) => a.type), ['dropped'], 'dropped alert before the start');
  ok(dr[0].title === 'Sharp Flow dropped Knicks ML' && dr[0].body.includes('Your tail stands'), 'dropped text');
  eq(planFlowAlerts({ flowDoc: { ...doc, alerted: { [`dropped_${tail.id}`]: 1 } }, lockedPicks: mutedLive, now: lockAt - 3600000 }).length, 0, 'dropped alert once');
  const sundayNight = Date.parse('2026-12-14T03:30:00Z'); // Sun Dec 13, 10:30 PM ET
  const wk = planFlowAlerts({ flowDoc: { positions: Object.fromEntries(positions.map((p) => [p.id, { ...p, date: '2026-12-09' }])), alerted: Object.fromEntries(positions.map((p) => [`result_${p.id}`, 1])) }, pnlPicks: pnl.map((x) => ({ ...x, date: x.date === '2026-12-08' ? '2026-12-09' : x.date })), now: sundayNight });
  eq(wk.map((a) => a.type), ['weekly'], 'weekly recap on Sunday night only');
  ok(wk[0].title.startsWith('Your week: +') && wk[0].body.startsWith('Sharp Flow went'), 'weekly text');
}

// ── plays we dropped, saved results, own price, unit book ───────────────
{
  const muted = { '2026-12-10_NBA_bos-nyk': { sides: { home: { lockStage: 'LOCKED', health: { status: 'MUTED' }, finalUnits: 0, status: 'COMPLETED', result: { outcome: 'WIN', tracked: true } } } } };
  const t = gradePosition(tail, { lockedPicks: muted });
  eq([t.outcome, t.dropped, t.profit], ['WIN', true, 2.17], 'a tail on a play we muted still grades from the game');
  const flipped = { '2026-12-10_NBA_bos-nyk': { sides: { home: { superseded: true, lockStage: 'LOCKED', finalUnits: 2 }, away: { status: 'COMPLETED', result: { outcome: 'WIN' } } } } };
  const f2 = gradePosition(fade, { lockedPicks: flipped });
  eq([f2.outcome, f2.dropped], ['WIN', true], 'flipped play: our old side grades from the other side');
  ok(!playDropped(tail, { '2026-12-10_NBA_bos-nyk': { sides: { home: { lockStage: 'LOCKED', health: { status: 'ACTIVE' }, finalUnits: 2 } } } }), 'a live play is not dropped');
  const saved = gradePosition({ ...tail, settled: { side: 'LOSS', at: 1 }, dropped: true }, {});
  eq([saved.outcome, saved.dropped, saved.graded], ['LOSS', true, true], 'a saved result grades without the docs');
  const mine = gradePosition({ ...tail, myOdds: -150 }, { lockedPicks: locked });
  eq([priceOf({ ...tail, myOdds: -150 }), mine.profit], [-150, -3], 'own price: loss is the stake');
  eq(gradePosition({ ...tail, myOdds: 150 }, { lockedPicks: muted }).profit, 4.5, 'own price pays at the member\'s price');
  eq([parseOdds('-145'), parseOdds('\u2212110'), parseOdds('+120'), parseOdds('99'), parseOdds('abc'), parseOdds('-110.5')], [-145, -110, 120, null, null, null], 'typed prices');
  const half = buildPosition({ face: { ...face, units: 2, fullUnits: 4 }, play, stance: 'tail', now: NOW });
  eq([half.units, half.ourUnits, half.level], [2, 2, 'Max'], 'half-size book: stake as shown, strength on the full book');
  const sp = scalePnlPicks([{ units: 4, profit: 3.6 }], 0.5);
  eq([sp[0].units, sp[0].profit], [2, 1.8], 'board on the half-size book');
  eq(scalePnlPicks(pnl, 1), pnl, 'full book unchanged');
}

// ── sharp names ─────────────────────────────────────────────────────────
eq(sharpName('4be2a9'), sharpName('4BE2A9'), 'names are stable and case-blind');
ok(/^[A-Z][a-z]+ [A-Z][a-z]+$/.test(sharpName('77c0de')), 'two words');
ok(new Set(['4be2a9', '77c0de', 'eeabaf', 'e41b07', 'c0ffee', '9d1a22', 'aaa111', 'bbb222'].map(sharpName)).size >= 7, 'names mostly differ');

// ── handle ──────────────────────────────────────────────────────────────
ok(/^[a-z]+-[a-z]+-\d{4}$/.test(makeHandle('uid-1')), 'handle shape');
eq(makeHandle('uid-1'), makeHandle('uid-1'), 'handle is stable');
ok(makeHandle('uid-1') !== makeHandle('uid-2'), 'handles differ');

console.log(`testMyFlow: ${n} checks passed`);
