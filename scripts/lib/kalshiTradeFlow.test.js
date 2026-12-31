import test from 'node:test';
import assert from 'node:assert/strict';
import { addTrades, flowSplit, newFlow, topBigTrades } from './kalshiTradeFlow.js';

const trade = (side, count, yes, ts = '2026-12-31T17:00:00Z') => ({
  taker_side: side,
  count_fp: String(count),
  yes_price_dollars: String(yes),
  no_price_dollars: String(+(1 - yes).toFixed(2)),
  created_time: ts,
});

test('a yes is the market\'s team, a no is the other team, dollars are what the taker paid', () => {
  const flow = newFlow();
  // Away team's market: two yes buys and one no buy.
  addTrades(flow, [trade('yes', 100, 0.6), trade('yes', 50, 0.6), trade('no', 200, 0.6)], 'away');
  // Home team's market: one yes buy.
  addTrades(flow, [trade('yes', 100, 0.4)], 'home');
  assert.deepEqual(flowSplit(flow), {
    awayTicketPct: 50, homeTicketPct: 50,
    awayMoneyPct: 42.9, homeMoneyPct: 57.1,
    tradeCount: 4, sampleCash: 210,
  });
  assert.equal(flowSplit(newFlow()), null);
});

test('spread trades never move the moneyline split', () => {
  const ml = newFlow();
  const spread = newFlow();
  const big = [];
  const named = { awayName: 'New York', homeName: 'Phoenix', big };
  addTrades(ml, [trade('yes', 1000, 0.55)], 'away', named);
  // A pile of money on the home team to cover.
  addTrades(spread, [trade('yes', 5000, 0.5), trade('yes', 5000, 0.5)], 'home', { ...named, marketType: 'spread' });

  assert.equal(flowSplit(ml).awayMoneyPct, 100);
  assert.equal(flowSplit(ml).sampleCash, 550);
  assert.equal(flowSplit(spread).homeMoneyPct, 100);
  assert.equal(flowSplit(spread).tradeCount, 2);

  // The big trades say which market they came from. A moneyline one has no tag.
  assert.deepEqual(big.map((t) => [t.outcome, t.amount, t.price, t.marketType]), [
    ['New York', 550, 55, undefined],
    ['Phoenix', 2500, 50, 'spread'],
    ['Phoenix', 2500, 50, 'spread'],
  ]);
});

test('a trade under the floor is counted in the split and not listed as a big trade', () => {
  const big = [];
  const flow = addTrades(newFlow(), [trade('no', 200, 0.3), trade('yes', 10, 0.3)], 'away', { big });
  assert.equal(flowSplit(flow).tradeCount, 2);
  assert.deepEqual(big.map((t) => [t.outcome, t.amount, t.price]), [['home', 140, 70]]);
  const quiet = addTrades(newFlow(), [trade('yes', 10, 0.3)], 'away', { big, whaleMin: 1 });
  assert.equal(flowSplit(quiet).sampleCash, 3);
  assert.equal(big.length, 2);
});

test('the list keeps the ten largest of each market', () => {
  const big = [];
  for (let i = 1; i <= 15; i++) big.push({ amount: 1000 + i, outcome: 'A' });
  for (let i = 1; i <= 12; i++) big.push({ amount: 100 + i, outcome: 'B', marketType: 'spread' });
  for (let i = 1; i <= 3; i++) big.push({ amount: 10 + i, outcome: 'Over', marketType: 'total' });
  const top = topBigTrades(big);
  assert.equal(top.length, 23);
  assert.equal(top.filter((t) => !t.marketType).length, 10);
  assert.equal(top.filter((t) => t.marketType === 'spread').length, 10);
  assert.equal(top.filter((t) => t.marketType === 'total').length, 3);
  assert.equal(top[0].amount, 1015);
  assert.equal(top.find((t) => t.marketType === 'spread').amount, 112);
  assert.deepEqual(topBigTrades([]), []);
});
