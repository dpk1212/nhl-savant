import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { settledMoneyline, mainSlug, gameFromSettlement } = require('../functions/src/polymarketSettle.js');

const closedWin = {
  markets: [{
    sportsMarketType: 'moneyline',
    closed: true,
    outcomes: '["Gabriel Debru","Giorgio Tabacco"]',
    outcomePrices: '["0","1"]',
  }],
};
const stillTrading = {
  markets: [{
    sportsMarketType: 'moneyline',
    closed: false,
    outcomes: ['Juan Manuel La Serna', 'Felipe Meligeni Alves'],
    outcomePrices: ['0.0125', '0.9875'],
  }],
};
const voided = {
  markets: [{
    sportsMarketType: 'moneyline',
    closed: true,
    outcomes: ['Denys Molchanov', 'Pawel Juszczak'],
    outcomePrices: ['0.5', '0.5'],
  }],
};

assert.deepEqual(settledMoneyline(closedWin), { winner: 'Giorgio Tabacco' });
assert.equal(settledMoneyline(stillTrading), null);
assert.deepEqual(settledMoneyline(voided), { voided: true });
assert.equal(mainSlug('ATP', 'atp-debru-tabacco-2026-11-29'), 'atp-debru-tabacco-2026-11-29');
assert.equal(mainSlug('ATP', 'atp-debru-tabacco-2026-11-29-set-winner'), '');
assert.equal(mainSlug('CS2', 'cs2-gosh-liquid-2026-11-29'), 'cs2-gosh-liquid-2026-11-29');
assert.equal(mainSlug('CS2', 'cs2-gosh-liquid-2026-11-29-map-1'), '');

const tabacco = gameFromSettlement(
  { away: 'Gabriel Debru', home: 'Giorgio Tabacco' },
  settledMoneyline(closedWin),
);
assert.equal(tabacco.homeScore, 1);
assert.equal(tabacco.awayScore, 0);

const alves = gameFromSettlement(
  { away: 'Juan Manuel La Serna', home: 'Felipe Meligeni Alves' },
  { winner: 'Felipe Meligeni Rodrigues Alves' },
);
assert.equal(alves.homeScore, 1);

const push = gameFromSettlement(
  { away: 'Denys Molchanov', home: 'Pawel Juszczak' },
  settledMoneyline(voided),
);
assert.equal(push.voided, true);
assert.equal(push.awayScore, 0);
assert.equal(push.homeScore, 0);

console.log('polymarket settle ok');
