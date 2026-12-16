'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseStrike, firstOutcomeIsUp, toMarketRow } = require('../src/markets');
const { normalize, tag, takeNew, readEvents } = require('../src/trades');
const { fillPrice, summarizeBook } = require('../src/prices');
const { runCollect, runSweep } = require('../src/collector');
const { MemoryStore } = require('../src/store/memory');

const BTC = { slug: 'btc-multi-strikes-weekly', asset: 'BTC', kind: 'above' };
const HIT = { slug: 'bitcoin-hit-price-daily', asset: 'BTC', kind: 'hit' };
const UPDOWN = { slug: 'btc-up-or-down-daily', asset: 'BTC', kind: 'updown' };

const gammaMarket = (over = {}) => ({
  conditionId: '0xaaa', question: 'Will the price of Bitcoin be above $36,000 on December 15?', groupItemTitle: '36,000',
  outcomes: '["Yes", "No"]', outcomePrices: '["0.61", "0.39"]', clobTokenIds: '["111", "222"]',
  startDate: '2026-12-08T17:00:16Z', endDate: '2026-12-15T17:00:00Z', closed: false, volumeNum: 100, ...over,
});
const feedRow = (over = {}) => ({ proxy_wallet: '0xABC', side: 'BUY', condition_id: '0xaaa', size: 10, price: 0.5, timestamp: 1000, outcome_index: 0, transaction_hash: '0xh1', ...over });

test('strike is read from the question, then the label', () => {
  assert.equal(parseStrike('Will the price of Bitcoin be above $36,000 on December 15?', '36,000'), 36000);
  assert.equal(parseStrike('Will NVIDIA (NVDA) close above $127.50 on December 14?', ''), 127.5);
  assert.equal(parseStrike('Will Bitcoin reach $55k on December 14?', ''), 55000);
  assert.equal(parseStrike('Bitcoin above ___ on December 15?', '1,100'), 1100);
  assert.equal(parseStrike('Bitcoin Up or Down on December 15?', ''), null);
});

test('direction: reach and above are up, dip is down, Up/Down follows the first outcome', () => {
  assert.equal(firstOutcomeIsUp('above', 'Will the price of Bitcoin be above $36,000 on December 15?', ['Yes', 'No']), true);
  assert.equal(firstOutcomeIsUp('hit', 'Will Bitcoin reach $55,000 on December 14?', ['Yes', 'No']), true);
  assert.equal(firstOutcomeIsUp('hit', 'Will Bitcoin dip to $43,000 on December 15?', ['Yes', 'No']), false);
  assert.equal(firstOutcomeIsUp('updown', 'Bitcoin Up or Down on December 15?', ['Up', 'Down']), true);
  assert.equal(firstOutcomeIsUp('updown', 'Bitcoin Up or Down on December 15?', ['Down', 'Up']), false);
});

test('a market row carries the result only once it is decided', () => {
  const open = toMarketRow({ id: 1, slug: 'ev' }, gammaMarket(), BTC);
  assert.equal(open.strike, 36000); assert.equal(open.final, false); assert.equal(open.firstWon, null); assert.equal(open.endT, 1797354000);
  const waiting = toMarketRow({ id: 1 }, gammaMarket({ closed: true, outcomePrices: '["0.99", "0.01"]' }), BTC);
  assert.equal(waiting.final, false);
  const lost = toMarketRow({ id: 1 }, gammaMarket({ closed: true, outcomePrices: '["0", "1"]' }), BTC);
  assert.equal(lost.final, true); assert.equal(lost.firstWon, false); assert.equal(lost.volume, 100);
  assert.equal(toMarketRow({ id: 1 }, gammaMarket({ clobTokenIds: '["111"]' }), BTC), null);
  assert.equal(toMarketRow({ id: 1 }, gammaMarket({ question: 'Will Bitcoin dip to $43,000 on December 15?' }), HIT).firstIsUp, false);
  assert.equal(toMarketRow({ id: 1 }, gammaMarket({ question: 'Bitcoin Up or Down on December 15?', outcomes: '["Up", "Down"]' }), UPDOWN).strike, null);
});

test('trade ids are stable, identical twins stay two rows, and takers are told from makers', () => {
  const a = normalize(feedRow()); const b = normalize(feedRow()); const c = normalize(feedRow({ size: 11 }));
  assert.equal(a.w, '0xabc'); assert.equal(a.s, 1);
  const ids = tag([a, b, c]).map((x) => x.id);
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual(tag([a, b, c]).map((x) => x.id), ids);
  assert.equal(normalize(feedRow({ outcome_index: 2 })), null);
  assert.equal(normalize(feedRow({ proxy_wallet: '' })), null);
  // one taker bought 10; two makers sold 6 and 4 to it
  const taker = normalize(feedRow({ size: 10 }));
  const m1 = normalize(feedRow({ proxy_wallet: '0xm1', side: 'SELL', size: 6 })); const m2 = normalize(feedRow({ proxy_wallet: '0xm2', side: 'SELL', size: 4 }));
  assert.deepEqual(tag([taker, m1, m2], [taker]).map((x) => x.k), [1, 0, 0]);
  // the role never changes the id
  assert.deepEqual(tag([taker, m1, m2], [taker]).map((x) => x.id), tag([taker, m1, m2]).map((x) => x.id));
});

test('takeNew returns each row once across overlapping reads', () => {
  const known = {};
  const first = takeNew(tag([normalize(feedRow()), normalize(feedRow({ timestamp: 1001 }))]), known);
  assert.equal(first.length, 2);
  const second = takeNew(tag([normalize(feedRow()), normalize(feedRow({ timestamp: 1001 })), normalize(feedRow({ timestamp: 1002 }))]), known);
  assert.deepEqual(second.map((x) => x.t), [1002]);
  // a twin of an already-saved trade that shows up late is new
  const third = takeNew(tag([normalize(feedRow()), normalize(feedRow())]), known);
  assert.equal(third.length, 1);
});

test('the event read asks for both sides, 20 events a call, stops at the cutoff, and never reuses an address', async () => {
  const urls = [];
  const http = async (url) => {
    urls.push(url);
    const both = url.includes('takerOnly=false');
    if (url.includes('event_id=e20')) return { data: [], pagination: { has_more: false } };
    if (!url.includes('cursor=')) {
      return { data: [feedRow({ timestamp: 2000 }), ...(both ? [feedRow({ timestamp: 2000, proxy_wallet: '0xmaker', side: 'SELL' })] : []), feedRow({ condition_id: '0xother', timestamp: 1990 })], pagination: { has_more: true, next_cursor: 'c1' } };
    }
    return { data: [feedRow({ timestamp: 1900, size: 3 }), feedRow({ timestamp: 1700, size: 4 })], pagination: { has_more: true, next_cursor: 'c2' } };
  };
  const events = Array.from({ length: 21 }, (_, i) => `e${i}`);
  const r = await readEvents(http, events, new Set(['0xaaa']), 1800, 'n1');
  assert.deepEqual(r.rows.map((x) => [x.t, x.w, x.k]), [[2000, '0xabc', 1], [2000, '0xmaker', 0], [1900, '0xabc', 1]]);
  assert.equal(r.pages, 6); assert.equal(r.truncated, false);
  assert.equal(new Set(urls).size, urls.length);
  assert.ok(urls[0].includes('event_id=e0,e1,') && urls[0].includes('takerOnly=false') && !urls[0].includes('e20'));
  assert.ok(urls[1].includes('cursor=c1'));
  assert.ok(!urls[2].includes('takerOnly'));
});

test('order book summary and the price to buy a dollar amount', () => {
  const asks = [{ p: 0.6, z: 100 }, { p: 0.5, z: 100 }];
  assert.equal(fillPrice(asks, 50), 0.5);
  assert.ok(Math.abs(fillPrice(asks, 80) - 80 / (100 + 30 / 0.6)) < 1e-9);
  assert.equal(fillPrice(asks, 500), null);
  const s = summarizeBook({ bids: [{ price: '0.40', size: '10' }, { price: '0.45', size: '10' }], asks: [{ price: '0.60', size: '1000' }, { price: '0.50', size: '1000' }] });
  assert.deepEqual(s.slice(0, 3), [0.45, 0.5, 0.5]);
  assert.deepEqual(summarizeBook({ bids: [], asks: [] }), [null, null, null, null]);
});

function fakeWorld() {
  const world = { clock: 1797350000000, feed: [], books: true, failSave: false };
  const event = { id: 9, slug: 'bitcoin-above-on-december-15-2026', markets: [gammaMarket()] };
  world.http = async (url, opts) => {
    if (url.includes('/events?')) {
      if (!url.includes('series_slug=btc-multi-strikes-weekly')) return [];
      return url.includes('closed=true') ? (world.finished || []) : (world.closedList ? [] : [event]);
    }
    if (url.includes('/v2/trades?')) {
      assert.ok(url.includes('event_id=9'));
      const rows = world.feed.filter((r) => r.condition_id === '0xaaa' && (url.includes('takerOnly=false') || !r.maker)).map(({ maker, ...r }) => r);
      return { data: [...rows].sort((a, b) => b.timestamp - a.timestamp), pagination: { has_more: false } };
    }
    if (url.endsWith('/books')) return opts.body.map((b) => ({ asset_id: b.token_id, bids: [{ price: '0.48', size: '5000' }], asks: [{ price: '0.52', size: '5000' }] }));
    if (url.includes('/ticker')) return { price: url.includes('BTC') ? '44822.26' : '1383.21' };
    throw new Error(`unexpected ${url}`);
  };
  world.now = () => world.clock;
  world.sleep = async (ms) => { world.clock += ms; };
  return world;
}

test('collect and sweep together: every trade saved once, with when and how we first saw it', async () => {
  const w = fakeWorld(); const store = new MemoryStore();
  const nowS = () => Math.floor(w.clock / 1000);
  const run = () => runCollect({ store, http: w.http, now: w.now, sleep: w.sleep });

  // nothing is collected before the first sweep has listed the markets
  assert.equal((await run()).polls, 0);
  const s1 = await runSweep({ store, http: w.http, now: w.now });
  assert.equal(s1.marketsWritten, 1); assert.equal(store.markets.get('0xaaa').strike, 36000);

  w.feed.push(feedRow({ timestamp: nowS() - 20 }), feedRow({ timestamp: nowS() - 20 }), feedRow({ condition_id: '0xother', timestamp: nowS() - 5 }),
    feedRow({ timestamp: nowS() - 20, proxy_wallet: '0xMaker', side: 'SELL', size: 20, maker: true }));
  const c1 = await run();
  assert.equal(c1.polls, 4); assert.equal(c1.feedNew, 3); assert.equal(c1.priced, 1);
  assert.equal(store.trades.size, 3);
  const saved = [...store.trades.values()][0];
  assert.equal(saved.src, 'feed'); assert.equal(saved.day, '2026-12-15'); assert.ok(saved.seenAt >= saved.t * 1000);
  assert.deepEqual([...store.trades.values()].map((t) => [t.w, t.k]).sort(), [['0xabc', 1], ['0xabc', 1], ['0xmaker', 0]]);
  const price = [...store.prices.values()][0];
  assert.deepEqual(price.markets['0xaaa'], [0.48, 0.52, 0.52, 0.52, 0.48, 0.52, 0.52, 0.52]);
  assert.equal(price.spot.BTC, 44822.26);

  // the same list again adds nothing
  assert.equal((await run()).feedNew, 0); assert.equal(store.trades.size, 3);

  // a trade the fast poll never saw (older than its lookback) is caught by the sweep, once
  w.feed.push(feedRow({ timestamp: nowS() - 900, size: 77 }));
  assert.equal((await run()).feedNew, 0);
  w.clock += 600000;
  assert.equal((await runSweep({ store, http: w.http, now: w.now })).sweepNew, 1);
  assert.equal((await runSweep({ store, http: w.http, now: w.now })).sweepNew, 0);
  assert.equal(store.trades.size, 4);
  assert.equal([...store.trades.values()].filter((t) => t.src === 'sweep').length, 1);
});

test('a failed save is retried, not forgotten', async () => {
  const w = fakeWorld(); const store = new MemoryStore();
  await runSweep({ store, http: w.http, now: w.now });
  w.feed.push(feedRow({ timestamp: Math.floor(w.clock / 1000) - 10 }));
  const real = store.addTrades.bind(store); let calls = 0;
  store.addTrades = async (rows) => { calls++; if (calls === 1) throw new Error('database unavailable'); return real(rows); };
  const c = await runCollect({ store, http: w.http, now: w.now, sleep: w.sleep });
  assert.equal(c.errors, 1); assert.equal(c.feedNew, 1); assert.equal(store.trades.size, 1);
});

test('a finished market gets its result and leaves the open list', async () => {
  const w = fakeWorld(); const store = new MemoryStore();
  await runSweep({ store, http: w.http, now: w.now });
  assert.equal((await store.loadState('markets')).open.length, 1);
  w.clock = Date.parse('2026-12-15T17:20:00Z');
  w.closedList = true;
  w.finished = [{ id: 9, slug: 'bitcoin-above-on-december-15-2026', markets: [gammaMarket({ closed: true, outcomePrices: '["1", "0"]' })] }];
  const s = await runSweep({ store, http: w.http, now: w.now });
  assert.equal(s.settled, 1);
  const m = store.markets.get('0xaaa');
  assert.equal(m.final, true); assert.equal(m.firstWon, true);
  assert.equal((await store.loadState('markets')).open.length, 0);
});
