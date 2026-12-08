/**
 * The card's own record and the bet-dollar rule. Display only.
 * Usage: node tests/testCardRecords.mjs
 */
import assert from 'node:assert/strict';
import { summarizeRecords, recordLabel, unitsLabel, cellKey, marketLabel } from '../src/lib/cardRecords.js';
import { showBetDollars, isPress } from '../src/lib/betDollars.js';

const now = Date.parse('2026-12-07T22:00:00Z'); // Dec 7, 5 PM Eastern
const pick = (date, sport, marketType, units, outcome, profit) => ({ date, sport, marketType, units, outcome, profit });
const picks = [
  pick('2026-12-07', 'NBA', 'ml', 1, 'WIN', 0.9), // today: out
  pick('2026-12-06', 'NBA', 'ml', 1, 'WIN', 0.9),
  pick('2026-12-06', 'NBA', 'ml', 2, 'LOSS', -2),
  pick('2026-11-23', 'CBB', 'total', 2, 'PUSH', 0),
  pick('2026-11-23', 'CBB', 'TOTAL', 3, 'WIN', 2.7),
  pick('2026-11-22', 'NBA', 'ml', 4, 'WIN', 3.6), // 15 days back: out
  pick('2026-12-01', 'NBA', 'ml', 0, 'WIN', 0), // no stake: out
  pick('2026-12-01', 'NBA', 'ml', 1, null, null), // not graded: out
];
const r = summarizeRecords(picks, now);
assert.equal(r.from, '2026-11-23');
assert.equal(r.to, '2026-12-06');
assert.equal(r.all.n, 4);
assert.equal(recordLabel(r.all), '2\u20131\u20131');
assert.equal(unitsLabel(r.all), '+1.6u');
assert.equal(recordLabel(r.byLevel[1]), '1\u20130');
assert.equal(recordLabel(r.byLevel[2]), '0\u20131\u20131');
assert.equal(unitsLabel(r.byLevel[2]), '\u22122.0u');
assert.equal(recordLabel(r.byLevel[3]), '1\u20130');
assert.equal(r.byLevel[4], undefined);
assert.equal(recordLabel(r.byCell[cellKey('NBA', 'ml')]), '1\u20131');
assert.equal(r.byCell[cellKey('cbb', 'Total')].seq, 'PW');
assert.equal(recordLabel(r.byCellLevel[`${cellKey('CBB', 'total')}|3`]), '1\u20130');
assert.equal(recordLabel(null), null);
assert.equal(unitsLabel({ n: 0 }), null);
assert.equal(marketLabel('nba', 'ML'), 'NBA moneylines');
assert.equal(marketLabel('CBB', 'total', true), 'CBB totals');
assert.equal(marketLabel('NBA', 'ml', true), 'NBA ML');

// Dollars show at $500 or on a press, never for a small bet.
assert.equal(showBetDollars({ invested: 17, sizeRatio: 0.2 }), false);
assert.equal(showBetDollars({ invested: 499 }), false);
assert.equal(showBetDollars({ invested: 500 }), true);
assert.equal(showBetDollars({ invested: 120, sizeRatio: 1.5 }), true);
assert.equal(showBetDollars({ invested: 120, sizeRatio: 1.49 }), false);
assert.equal(isPress({ sizeRatio: 2.1 }), true);
assert.equal(isPress({ sizeRatio: null }), false);
assert.equal(isPress({}), false);

console.log('testCardRecords: all passed');
