import test from 'node:test';
import assert from 'node:assert/strict';
import { appendOpenTape, kalshiResting, polyResting } from './orderBookLiquidity.js';
import { depthRead, fetchPolyBooks, fetchPolyFilled, recordedKalshi, recordedTape } from './signalsDepth.js';

const BOOK = {
  asset_id: 'tok0',
  bids: [{ price: '0.10', size: '1000' }, { price: '0.74', size: '2000' }, { price: '0.76', size: '1000' }],
  asks: [{ price: '0.99', size: '5000' }, { price: '0.80', size: '1000' }, { price: '0.77', size: '2000' }],
};

test('a buy order backs its own side, a sell order backs the other side', () => {
  const r = polyResting(BOOK);
  // Bids: 100 + 1480 + 760. Asks: 50 + 200 + 460, what the sellers stand to lose.
  assert.equal(r.own, 2340);
  assert.equal(r.other, 710);
  // Within 5 cents of the middle (76.5): the 74 and 76 bids, the 77 and 80 asks.
  assert.equal(r.ownNear, 2240);
  assert.equal(r.otherNear, 660);
  assert.equal(r.mid, 0.765);
  assert.equal(polyResting({ bids: [], asks: [] }), null);
});

test('Kalshi bids are counted in dollars', () => {
  assert.equal(kalshiResting([['0.5800', '2.00'], ['0.6000', '300.00'], ['bad', '1']]), 181);
  assert.equal(kalshiResting(null), 0);
});

test('one point a cycle: a restart replaces the last point, old points fall off', () => {
  const now = 1_800_000_000;
  let tape = appendOpenTape(null, [now - 900, 100, 50], now - 900);
  tape = appendOpenTape(tape, [now, 120, 60], now);
  assert.deepEqual(tape, [[now - 900, 100, 50], [now, 120, 60]]);
  tape = appendOpenTape(tape, [now + 120, 130, 61], now + 120);
  assert.deepEqual(tape, [[now - 900, 100, 50], [now + 120, 130, 61]]);
  // An empty book adds nothing, and a point older than a day is dropped.
  assert.equal(appendOpenTape(tape, [now + 1000, 0, 0], now + 1000).length, 2);
  assert.equal(appendOpenTape([[now - 90000, 5, 5]], [now, 7, 7], now).length, 1);
  let long = null;
  for (let i = 0; i < 60; i++) long = appendOpenTape(long, [now + i * 900, 1 + i, 1], now + i * 900);
  assert.equal(long.length, 48);
  assert.equal(long[47][1], 60);
});

const read = (over = {}) => ({
  market: 'ml',
  lean: 'home',
  sides: [{ key: 'away', name: 'Spurs', label: 'Spurs ML' }, { key: 'home', name: 'Hornets', label: 'Hornets ML' }],
  book: { token: 'tok0', first: 'away', rawLine: null, line: null },
  ...over,
});
const row = { sport: 'NBA', game: { key: 'sas_cha' } };

test('the card shows each side its own money, whichever side the first token is', () => {
  const rest = polyResting(BOOK);
  const d = depthRead({ read: read(), rest, filled: { filled: 243000, day: 229000 } });
  assert.deepEqual(d.sides.map((s) => [s.key, s.open, s.near]), [['away', 2340, 2240], ['home', 710, 660]]);
  assert.equal(d.total, 3050);
  assert.equal(d.near, 2900);
  assert.equal(d.filled, 243000);
  assert.equal(d.day, 229000);
  assert.equal(d.live, true);
  assert.equal(d.leanIsB, true);

  const flipped = depthRead({ read: read({ book: { token: 'tok0', first: 'home' } }), rest });
  assert.deepEqual(flipped.sides.map((s) => [s.key, s.open]), [['away', 710], ['home', 2340]]);
});

test('recorded points come first, then the points seen on this visit', () => {
  const recorded = [[1000, 500, 200], [2000, 600, 210]];
  const seen = [[1500, 1, 1], [2500, 650, 220], [3000, 700, 230]];
  const d = depthRead({ read: read(), rest: { own: 700, other: 230, ownNear: 600, otherNear: 200 }, recorded, seen });
  assert.deepEqual(d.series.map((p) => [p.t, p.a, p.b]), [[1000, 500, 200], [2000, 600, 210], [2500, 650, 220], [3000, 700, 230]]);
  assert.equal(d.from, 1000);
  assert.equal(d.recorded, true);

  // With the exchange out of reach the last recorded point is shown, with its time.
  const old = depthRead({ read: read(), recorded });
  assert.equal(old.live, false);
  assert.equal(old.asOf, 2000);
  assert.deepEqual(old.sides.map((s) => s.open), [600, 210]);
  assert.equal(old.near, null);

  assert.equal(depthRead({ read: read() }), null);
  assert.equal(depthRead({ read: read({ book: null }), rest: { own: 1, other: 1 } }), null);
});

test('recorded points are matched to the game, the market and the number', () => {
  const doc = { games: { 'NBA|sas_cha': {
    ml: { poly: [[10, 500, 200]], kalshi: [[10, 90, 40], [20, 95, 45]] },
    spread: { line: -8.5, poly: [[10, 300, 100]] },
    total: { line: 206.5, poly: [[10, 70, 30]] },
  } } };
  assert.deepEqual(recordedTape(doc, row, read()), [[10000, 500, 200]]);
  assert.deepEqual(recordedKalshi(doc, row, read()), { at: 20000, a: 95, b: 45 });

  const spread = read({ market: 'spread', book: { token: 's0', first: 'home', rawLine: -8.5 } });
  assert.deepEqual(recordedTape(doc, row, spread), [[10000, 100, 300]]);
  const moved = read({ market: 'spread', book: { token: 's0', first: 'home', rawLine: -9.5 } });
  assert.equal(recordedTape(doc, row, moved), null);

  const total = read({
    market: 'total',
    sides: [{ key: 'over', name: 'Over', label: 'Over 206.5' }, { key: 'under', name: 'Under', label: 'Under 206.5' }],
    book: { token: 't0', first: 'over', rawLine: 206.5 },
  });
  assert.deepEqual(recordedTape(doc, row, total), [[10000, 70, 30]]);
  assert.equal(recordedKalshi(doc, row, total), null);
  assert.equal(recordedTape(doc, { sport: 'NBA', game: { key: 'nope' } }, read()), null);
});

test('the browser reads the books and the matched money in one request each', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, body: opts?.body });
    if (url.includes('/books')) return { ok: true, json: async () => [BOOK, { asset_id: 'empty', bids: [], asks: [] }] };
    return { ok: true, json: async () => [{ volumeNum: 243251.5, volume24hr: 228873.8, clobTokenIds: '["tok0","tok1"]' }, { volume: 'x' }] };
  };
  const rest = await fetchPolyBooks(['tok0', 'tok0', 'empty'], { fetchImpl });
  assert.deepEqual(Object.keys(rest), ['tok0']);
  assert.equal(rest.tok0.own, 2340);
  assert.equal(JSON.parse(calls[0].body).length, 2);

  const filled = await fetchPolyFilled(['tok0'], { fetchImpl });
  assert.deepEqual(filled.tok0, { filled: 243251.5, day: 228873.8 });
  assert.deepEqual(filled.tok1, filled.tok0);
  assert.match(calls[1].url, /clob_token_ids=tok0$/);

  await assert.rejects(fetchPolyBooks(['tok0'], { fetchImpl: async () => ({ ok: false, status: 500 }) }));
  assert.deepEqual(await fetchPolyBooks([], { fetchImpl }), {});
});
