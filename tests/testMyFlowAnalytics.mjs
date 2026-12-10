/**
 * My Flow analytics and achievements. Usage: node tests/testMyFlowAnalytics.mjs
 */
import assert from 'node:assert/strict';
import {
  ALL, applyFilters, boardWeeks, breakdown, EMPTY_FILTERS, filterOptions, headToHead, leadBand,
  ledgerCsv, priceBand, profitCurve, summary, weekday, weekly,
} from '../src/lib/myFlowAnalytics.js';
import { achievements } from '../src/lib/myFlowAchievements.js';

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

const g = (i, o) => ({
  id: `g${i}`, date: '2026-12-08', sport: 'NBA', marketType: 'ml', stance: 'tail', selection: `T${i} ML`,
  away: `A${i}`, home: `H${i}`, odds: -110, units: 1, outcome: 'WIN', profit: 0.91, level: 'Max',
  phase: 'pre_lock', book: 'FanDuel', sharpsWith: [], sharpsAgainst: [], graded: true,
  commenceMs: Date.parse('2026-12-08T23:00:00Z'), createdAt: Date.parse('2026-12-08T20:00:00Z'), ...o,
});

// ── buckets ─────────────────────────────────────────────────────────────
eq([-250, -150, -110, 100, 150, 300].map(priceBand), ['heavy', 'fav', 'even', 'even', 'dog', 'long'], 'price bands');
eq(weekday(g(0)), 'Tue', 'weekday from the start, ET');
eq([leadBand(g(0)), leadBand(g(0, { createdAt: Date.parse('2026-12-08T22:50:00Z') })), leadBand(g(0, { createdAt: null }))], ['early', 'late', null], 'when tapped');

// ── filters ─────────────────────────────────────────────────────────────
const list = [
  g(1), g(2, { outcome: 'LOSS', profit: -1 }), g(3, { sport: 'NHL', stance: 'fade', odds: 150, profit: 1.5, level: 'Strong' }),
  g(4, { sport: 'NHL', marketType: 'total', outcome: 'LOSS', profit: -2, units: 2, date: '2026-12-01' }),
  g(5, { date: '2026-11-20', phase: 'post_lock', odds: 210, profit: 2.1 }),
];
eq(applyFilters(list, { ...EMPTY_FILTERS, sport: 'NHL' }, '2026-12-10').map((p) => p.id), ['g3', 'g4'], 'sport filter');
eq(applyFilters(list, { ...EMPTY_FILTERS, period: 'month' }, '2026-12-10').length, 4, 'month filter');
eq(applyFilters(list, { ...EMPTY_FILTERS, stance: 'fade', phase: ALL }, '2026-12-10').map((p) => p.id), ['g3'], 'stance filter');
eq(applyFilters(list, { ...EMPTY_FILTERS, phase: 'post_lock' }, '2026-12-10').map((p) => p.id), ['g5'], 'timing filter');
eq(filterOptions(list), { sports: ['NBA', 'NHL'], markets: ['ml', 'total'], levels: ['Max', 'Strong'] }, 'filter menus');

// ── numbers ─────────────────────────────────────────────────────────────
const s = summary(list);
eq([s.record, s.units, s.winPct, s.best.id, s.worst.id], ['3-2', 1.51, 60, 'g5', 'g4'], 'summary');
ok(s.avgOdds > 100, 'average price is computed in decimal and returned as American');
const bySport = breakdown(list, 'sport');
eq(bySport.map((r) => [r.label, r.record]), [['NBA', '2-1'], ['NHL', '1-1']], 'by sport');
eq(breakdown(list, 'market').map((r) => r.label), ['Moneyline', 'Total'], 'market order');
eq(breakdown(list, 'stance').map((r) => r.label), ['Tail', 'Fade'], 'stance order');
eq(breakdown(list, 'nope'), [], 'unknown dimension');

const pnl = [
  { date: '2026-11-20', sport: 'NBA', marketType: 'ml', team: 'x', units: 2, outcome: 'WIN', profit: 1.8, v8_agsTier: 'LOCK' },
  { date: '2026-12-08', sport: 'NBA', marketType: 'ml', team: 'y', units: 1, outcome: 'LOSS', profit: -1, v8_agsTier: 'LOCK' },
  { date: '2026-12-09', sport: 'NBA', marketType: 'ml', team: 'z', units: 1, outcome: 'LOSS', profit: -1, cancelled: true, v8_agsTier: 'LOCK' },
];
const curve = profitCurve(list, pnl, '2026-12-10');
eq([curve[0].date, curve[0].me, curve[0].board], ['2026-11-20', 2.1, 1.8], 'curve starts at the first day');
eq([curve.at(-1).date, curve.at(-1).me, curve.at(-1).board], ['2026-12-10', 1.51, 0.8], 'curve ends today; cancelled board plays left out');
eq(curve.length, 21, 'one point per day');
const wk = weekly(list, pnl, '2026-12-10');
eq(wk.map((w) => w.week), ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'], 'weeks start Monday');
eq(wk.reduce((a, w) => a + w.me, 0).toFixed(2), '1.51', 'weeks add up to the total');

// ── head to head ────────────────────────────────────────────────────────
const h = headToHead([
  g(1, { sharpsAgainst: ['aaa'], sharpsWith: ['bbb'] }),
  g(2, { outcome: 'LOSS', profit: -1, sharpsAgainst: ['ccc'] }),
  g(3, { outcome: 'LOSS', profit: -1, sharpsAgainst: ['ccc'] }),
  g(4, { sharpsWith: ['bbb'] }),
]);
eq([h.target.short, h.nemesis.short, h.ally.short], ['aaa', 'ccc', 'bbb'], 'target, nemesis and ally');
const ccc = h.rows.find((r) => r.short === 'ccc');
eq([ccc.beat, ccc.lostTo, ccc.vsUnits], [0, 2, -2], 'record against a sharp');
eq(headToHead([]).nemesis, null, 'no rivals yet');

const bw = boardWeeks([...Array(6)].map((_, i) => g(10 + i)), pnl, '2026-12-10');
eq([bw.played, bw.beaten], [1, 1], 'a week counts with 5+ positions and is beaten when ahead of the board');

// ── ledger ──────────────────────────────────────────────────────────────
const csv = ledgerCsv([g(1, { selection: 'Over 6.5, "alt"' })]);
eq(csv.split('\n')[0], 'date,sport,market,stance,selection,game,odds,odds_source,book,units,result,profit_units,our_strength,tapped,we_dropped_it', 'csv header');
ok(ledgerCsv([g(9, { myOdds: -150, dropped: true })]).split('\n')[1].includes(',-150,yours,FanDuel,') && ledgerCsv([g(9, { dropped: true })]).endsWith(',yes'), 'csv carries own price and dropped');
ok(csv.includes('"Over 6.5, ""alt"""'), 'csv escapes commas and quotes');

// ── achievements ────────────────────────────────────────────────────────
const many = [];
for (let i = 0; i < 12; i++) {
  many.push(g(100 + i, {
    date: `2026-12-0${1 + (i % 4)}`,
    stance: i % 4 === 0 ? 'fade' : 'tail',
    odds: i % 5 === 0 ? 160 : -110,
    outcome: 'WIN',
    profit: 1,
    sharpsAgainst: i < 6 ? [`s${i % 4}`] : [],
  }));
}
const a = achievements(many, [], '2026-12-10');
const get = (id) => a.find((x) => x.id === id);
eq([get('record').tier, get('record').next, get('record').tierName], [1, 50, 'bronze'], 'track record bronze at 10');
eq([get('slayer').value, get('slayer').tier], [4, 1], 'four different sharps beaten');
eq([get('streak').value, get('streak').tier], [4, 1], 'four winning days in a row');
eq(get('perfect').value, 4, 'four perfect nights');
eq(get('contrarian').value, 3, 'winning fades');
eq(get('believer').value, 9, 'Max plays tailed');
ok(get('green').tier === 0 && get('green').progress === 0, 'not every achievement is earned');
ok(a[0].tier >= a.at(-1).tier, 'earned first');
const score = achievements([
  g(1, { outcome: 'LOSS', profit: -1, sharpsAgainst: ['zzz'], commenceMs: 1 }),
  g(2, { outcome: 'LOSS', profit: -1, sharpsAgainst: ['zzz'], commenceMs: 2 }),
  g(3, { outcome: 'WIN', profit: 1, sharpsAgainst: ['zzz'], commenceMs: 3 }),
  g(4, { outcome: 'LOSS', profit: -1, sharpsAgainst: ['zzz'], commenceMs: 4 }),
  g(5, { outcome: 'WIN', profit: 1, sharpsAgainst: ['zzz'], commenceMs: 5 }),
], [], '2026-12-10').find((x) => x.id === 'score');
eq([score.value, score.tierName, score.single], [1, 'gold', true], 'settle the score only after three losses');

console.log(`testMyFlowAnalytics: ${n} checks passed`);
