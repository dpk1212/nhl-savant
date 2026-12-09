import test from 'node:test';
import assert from 'node:assert/strict';
import { proofSeries, lastResults, chartPaths } from './paywallProof.js';

const picks = [
  { date: '2026-06-02', outcome: 'LOSS', profit: -1 },
  { date: '2026-06-01', outcome: 'WIN', profit: 0.91 },
  { date: '2026-06-01', outcome: 'WIN', profit: 2 },
  { date: '2026-06-03', outcome: 'PUSH', profit: 0 },
  { date: '2026-06-03', outcome: 'WIN', profit: 1.5 },
];

test('the season line starts at 0 and ends on the total profit', () => {
  const s = proofSeries(picks);
  assert.deepEqual(s, [0, 2.91, 1.91, 3.41]);
  const total = picks.reduce((a, p) => a + p.profit, 0);
  assert.equal(s[s.length - 1], +total.toFixed(2));
});

test('no picks is no line', () => {
  assert.deepEqual(proofSeries([]), []);
  assert.deepEqual(proofSeries(null), []);
});

test('results come back oldest first and capped at n', () => {
  assert.deepEqual(lastResults(picks, 90), ['W', 'W', 'L', 'P', 'W']);
  assert.deepEqual(lastResults(picks, 2), ['P', 'W']);
  assert.deepEqual(lastResults([{ date: '2026-06-01', outcome: null }], 5), []);
});

test('the chart path spans the box and ends on the last point', () => {
  const c = chartPaths([0, 2, 1, 4], 100, 50, 0);
  assert.ok(c.line.startsWith('M0.0,50.0'));
  assert.deepEqual(c.end, { x: 100, y: 0 });
  assert.equal(c.zeroY, null);
  assert.ok(c.area.endsWith('Z'));
});

test('a line that crosses 0 reports where 0 sits', () => {
  const c = chartPaths([0, -2, 2], 100, 40, 0);
  assert.equal(c.zeroY, 20);
  assert.equal(chartPaths([1], 100, 40), null);
});
