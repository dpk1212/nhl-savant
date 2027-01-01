import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ML_WALLET_COUNT_CAP_UNITS,
  ML_WALLET_COUNT_FLOOR_UNITS,
  ML_WALLET_COUNT_FROM,
  ML_WALLET_COUNT_SPORTS,
  ML_WALLET_COUNT_STAMP_FIELDS,
  applyMlWalletCount,
  isMlWalletCountLive,
  mlWalletCountFloor,
  mlWalletCountStamp,
} from './mlWalletCount.js';
import { trustedCountStamp } from './trustedList.js';

// The five add-on sizing rules record only by default from 2027-01-01.
// These tests exercise the rules switched on.
process.env.ML_WALLET_COUNT_STAKES = '1';
process.env.ML_AGREE_STAKES = '1';
process.env.ML_STAR_STAKES = '1';
process.env.ML_SORT_STAKES = '1';
process.env.ST_SORT_STAKES = '1';

const DAY = ML_WALLET_COUNT_FROM;

/** A moneyline list: `{ id: ['NBA', ...] }` are trusted wallets and the sports they count in. */
function listOf(wallets, { untrusted = {} } = {}) {
  const index = new Map();
  const row = (trusted, sports) => ({
    trusted, standing: trusted ? 0.9 : 0.5, score: null, n: 20, sports, played: sports, record: null, bySport: {},
    skill: [], skillReads: {},
  });
  for (const [id, sports] of Object.entries(wallets)) index.set(`ML|${id}`, row(true, sports));
  for (const [id, sports] of Object.entries(untrusted)) index.set(`ML|${id}`, row(false, sports));
  return index;
}

function pos(id, side, invested = 100, marketType = 'ML', sport = 'NBA') {
  return { walletShort: id, side, invested, marketType, sport };
}

function run(over = {}) {
  return applyMlWalletCount({
    units: 2, pickDate: DAY, sport: 'NBA', market: 'ML', side: 'home', odds: -150, ...over,
  });
}

const TWO = listOf({ aaaaaa: ['NBA', 'NFL'], bbbbbb: ['NBA', 'NFL'], cccccc: ['NBA'] });

test('two or more trusted wallets on the side is at least 3u', () => {
  const out = run({ list: TWO, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'home')], units: 1.5 });
  assert.equal(out.action, 'FLOOR');
  assert.equal(out.applied, true);
  assert.equal(out.units, ML_WALLET_COUNT_FLOOR_UNITS);
  assert.equal(out.unitsPre, 1.5);
  assert.equal(out.count, 2);
  assert.deepEqual(out.for, ['aaaaaa', 'bbbbbb']);
  assert.equal(out.reason, 'two_plus');
});

test('two or more at 3u or above stays where it is', () => {
  const positions = [pos('aaaaaa', 'home'), pos('bbbbbb', 'home'), pos('cccccc', 'home')];
  for (const units of [3, 3.5, 4, 5]) {
    const out = run({ list: TWO, positions, units });
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'two_plus_at_floor');
    assert.equal(out.units, units);
    assert.equal(out.count, 3);
  }
});

test('one trusted wallet on the side is at most 2u', () => {
  const positions = [pos('aaaaaa', 'home')];
  for (const units of [2.5, 3, 4, 5]) {
    const out = run({ list: TWO, positions, units });
    assert.equal(out.action, 'CAP');
    assert.equal(out.applied, true);
    assert.equal(out.units, ML_WALLET_COUNT_CAP_UNITS);
    assert.equal(out.unitsPre, units);
    assert.equal(out.count, 1);
    assert.equal(out.reason, 'under_two');
  }
});

test('no trusted wallet on the side is at most 2u, and a wallet on the other side is not a wallet for', () => {
  const none = run({ list: TWO, positions: [], units: 4 });
  assert.equal(none.action, 'CAP');
  assert.equal(none.units, 2);
  assert.equal(none.count, 0);
  const against = run({ list: TWO, positions: [pos('aaaaaa', 'away'), pos('bbbbbb', 'away')], units: 3 });
  assert.equal(against.action, 'CAP');
  assert.equal(against.units, 2);
  assert.equal(against.count, 0);
  assert.deepEqual(against.against, ['aaaaaa', 'bbbbbb']);
});

test('a stake already at or under 2u is not touched by the cap', () => {
  for (const units of [0.5, 1, 1.5, 2]) {
    const out = run({ list: TWO, positions: [pos('aaaaaa', 'home')], units });
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'under_two_at_cap');
    assert.equal(out.units, units);
  }
});

test('a 0 stays 0: the floor is not a rescue', () => {
  const two = run({ list: TWO, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'home')], units: 0 });
  assert.equal(two.action, 'PASS');
  assert.equal(two.reason, 'two_plus_no_stake');
  assert.equal(two.units, 0);
  assert.equal(two.applied, false);
  const one = run({ list: TWO, positions: [pos('aaaaaa', 'home')], units: 0 });
  assert.equal(one.reason, 'under_two_no_stake');
  assert.equal(one.units, 0);
});

test('the floor stays under the dog cap', () => {
  assert.equal(mlWalletCountFloor(-150), 3);
  assert.equal(mlWalletCountFloor(120), 3);
  assert.equal(mlWalletCountFloor(130), 2.5);
  assert.equal(mlWalletCountFloor(180), 1.5);
  assert.equal(mlWalletCountFloor(200), 1);
  assert.equal(mlWalletCountFloor(250), 0);
  assert.equal(mlWalletCountFloor(null), 3);
  const positions = [pos('aaaaaa', 'home'), pos('bbbbbb', 'home')];
  const mid = run({ list: TWO, positions, units: 1, odds: 130 });
  assert.equal(mid.action, 'FLOOR');
  assert.equal(mid.units, 2.5);
  const long = run({ list: TWO, positions, units: 1.5, odds: 180 });
  assert.equal(long.action, 'PASS');
  assert.equal(long.reason, 'two_plus_at_floor');
  assert.equal(long.units, 1.5);
  const longer = run({ list: TWO, positions, units: 1, odds: 180 });
  assert.equal(longer.units, 1.5);
  // A stake the dog cap would not allow is not cut by this rule either.
  const past = run({ list: TWO, positions, units: 1, odds: 250 });
  assert.equal(past.action, 'PASS');
  assert.equal(past.units, 1);
});

test('the four sports only: CBB, tennis, CS2, and soccer are read and left', () => {
  assert.deepEqual([...ML_WALLET_COUNT_SPORTS], ['NBA', 'NFL', 'CFB', 'NHL']);
  const list = listOf({ aaaaaa: ['CBB', 'ATP', 'CS2', 'SOC'], bbbbbb: ['CBB', 'ATP', 'CS2', 'SOC'] });
  for (const sport of ['CBB', 'ATP', 'CS2', 'SOC']) {
    const one = run({ list, sport, positions: [pos('aaaaaa', 'home', 100, 'ML', sport)], units: 5 });
    assert.equal(one.action, 'PASS');
    assert.equal(one.reason, 'under_two_sport_left');
    assert.equal(one.units, 5);
    assert.equal(one.count, 1);
    const two = run({
      list, sport, units: 1,
      positions: [pos('aaaaaa', 'home', 100, 'ML', sport), pos('bbbbbb', 'home', 100, 'ML', sport)],
    });
    assert.equal(two.action, 'PASS');
    assert.equal(two.reason, 'two_plus_sport_left');
    assert.equal(two.units, 1);
    assert.equal(mlWalletCountStamp(two).v8_mlWalletCountFor, 2);
  }
});

test('each of the four sports is sized, and NCAAF reads as CFB', () => {
  const list = listOf({ aaaaaa: ['NBA', 'NFL', 'CFB', 'NHL'], bbbbbb: ['NBA', 'NFL', 'CFB', 'NHL'] });
  for (const sport of ['NBA', 'NFL', 'CFB', 'NHL', 'NCAAF']) {
    const row = sport === 'NCAAF' ? 'CFB' : sport;
    const cap = run({ list, sport, positions: [pos('aaaaaa', 'home', 100, 'ML', row)], units: 4 });
    assert.equal(cap.action, 'CAP', sport);
    assert.equal(cap.units, 2);
    const floor = run({
      list, sport, units: 2,
      positions: [pos('aaaaaa', 'home', 100, 'ML', row), pos('bbbbbb', 'home', 100, 'ML', row)],
    });
    assert.equal(floor.action, 'FLOOR', sport);
    assert.equal(floor.units, 3);
  }
});

test('a wallet counts only where it is trusted and profitable in the sport', () => {
  // cccccc counts in the NBA, not the NFL. dddddd is on the list and not trusted.
  const list = listOf({ aaaaaa: ['NBA', 'NFL'], cccccc: ['NBA'] }, { untrusted: { dddddd: ['NFL'] } });
  const positions = [
    pos('aaaaaa', 'home', 100, 'ML', 'NFL'), pos('cccccc', 'home', 100, 'ML', 'NFL'),
    pos('dddddd', 'home', 100, 'ML', 'NFL'), pos('eeeeee', 'home', 100, 'ML', 'NFL'),
  ];
  const out = run({ list, sport: 'NFL', positions, units: 5 });
  assert.equal(out.count, 1);
  assert.equal(out.action, 'CAP');
  assert.equal(out.units, 2);
});

test('a wallet on both sides counts on its larger ticket, and other markets are skipped', () => {
  const positions = [
    pos('aaaaaa', 'home', 50), pos('aaaaaa', 'away', 500),
    pos('bbbbbb', 'home', 100),
    pos('cccccc', 'home', 100, 'SPREAD'),
  ];
  const out = run({ list: TWO, positions, units: 4 });
  assert.deepEqual(out.for, ['bbbbbb']);
  assert.deepEqual(out.against, ['aaaaaa']);
  assert.equal(out.action, 'CAP');
});

test('the count is the one the card carries as v8_trustedListFor', () => {
  const positions = [pos('aaaaaa', 'home'), pos('bbbbbb', 'home'), pos('cccccc', 'away')];
  const out = run({ list: TWO, positions });
  const stamp = trustedCountStamp({
    pickDate: DAY, sport: 'NBA', market: 'ML', side: 'home', positions, list: TWO,
  });
  assert.deepEqual(out.for, stamp.v8_trustedListFor);
  assert.deepEqual(out.against, stamp.v8_trustedListAgainst);
  assert.equal(out.count, stamp.v8_trustedListFor.length);
});

test('spreads, totals, an earlier date, and a card with no side are not read', () => {
  const positions = [pos('aaaaaa', 'home')];
  assert.equal(isMlWalletCountLive(DAY, 'ML'), true);
  assert.equal(isMlWalletCountLive(DAY, 'SPREAD'), false);
  assert.equal(isMlWalletCountLive('2026-12-26', 'ML'), false);
  for (const over of [{ market: 'SPREAD' }, { market: 'TOTAL' }, { pickDate: '2026-12-26' }, { pickDate: null }, { side: 'over' }, { sport: null }]) {
    const out = run({ list: TWO, positions, units: 5, ...over });
    assert.equal(out.action, 'EXEMPT');
    assert.equal(out.reason, 'not_live');
    assert.equal(out.units, 5);
    assert.deepEqual(mlWalletCountStamp(out), {});
  }
});

test('a morning with no list moves nothing', () => {
  for (const list of [new Map(), listOf({}, { untrusted: { dddddd: ['NBA'] } })]) {
    const out = run({ list, positions: [pos('dddddd', 'home')], units: 5 });
    assert.equal(out.action, 'EXEMPT');
    assert.equal(out.reason, 'no_list');
    assert.equal(out.units, 5);
  }
});

test('manual stake and an operator kill stay', () => {
  const one = [pos('aaaaaa', 'home')];
  const two = [pos('aaaaaa', 'home'), pos('bbbbbb', 'home')];
  const manualCap = run({ list: TWO, positions: one, units: 5, manual: true });
  assert.equal(manualCap.action, 'PASS');
  assert.equal(manualCap.reason, 'under_two_manual_stake');
  assert.equal(manualCap.units, 5);
  assert.equal(manualCap.unitsRule, 2);
  const manualFloor = run({ list: TWO, positions: two, units: 1, manual: true });
  assert.equal(manualFloor.reason, 'two_plus_manual_stake');
  assert.equal(manualFloor.units, 1);
  const killed = run({ list: TWO, positions: two, units: 1, killed: true });
  assert.equal(killed.reason, 'two_plus_operator_kill');
  assert.equal(killed.units, 1);
});

test('env ML_WALLET_COUNT_STAKES=0 stamps and moves nothing', () => {
  const prev = process.env.ML_WALLET_COUNT_STAKES;
  process.env.ML_WALLET_COUNT_STAKES = '0';
  try {
    const cap = run({ list: TWO, positions: [pos('aaaaaa', 'home')], units: 5 });
    assert.equal(cap.applied, false);
    assert.equal(cap.units, 5);
    assert.equal(cap.unitsRule, 2);
    assert.equal(cap.shadow, true);
    assert.equal(cap.reason, 'under_two_stamp_only');
    const floor = run({ list: TWO, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'home')], units: 1 });
    assert.equal(floor.applied, false);
    assert.equal(floor.units, 1);
    assert.equal(floor.unitsRule, 3);
    assert.equal(floor.reason, 'two_plus_stamp_only');
  } finally {
    if (prev == null) delete process.env.ML_WALLET_COUNT_STAKES;
    else process.env.ML_WALLET_COUNT_STAKES = prev;
  }
});

test('env ML_WALLET_COUNT_FROM moves the first date for a dry run', () => {
  const prev = process.env.ML_WALLET_COUNT_FROM;
  process.env.ML_WALLET_COUNT_FROM = '2026-12-01';
  try {
    const out = run({ list: TWO, positions: [pos('aaaaaa', 'home')], units: 5, pickDate: '2026-12-10' });
    assert.equal(out.action, 'CAP');
  } finally {
    if (prev == null) delete process.env.ML_WALLET_COUNT_FROM;
    else process.env.ML_WALLET_COUNT_FROM = prev;
  }
});

test('the stamp carries the count and both stakes', () => {
  const out = run({ list: TWO, positions: [pos('aaaaaa', 'home')], units: 4 });
  const stamp = mlWalletCountStamp(out);
  assert.deepEqual(Object.keys(stamp).sort(), [...ML_WALLET_COUNT_STAMP_FIELDS].sort());
  assert.equal(stamp.v8_mlWalletCountAction, 'CAP');
  assert.equal(stamp.v8_mlWalletCountReason, 'under_two');
  assert.equal(stamp.v8_mlWalletCountFor, 1);
  assert.equal(stamp.v8_mlWalletCountUnits, 2);
  assert.equal(stamp.v8_unitsPreMlWalletCount, 4);
});

test('stakes are off by default: the rule records and moves nothing', async () => {
  const mod = await import('./mlWalletCount.js');
  assert.equal(mod.ML_WALLET_COUNT_STAKES_DEFAULT, false);
  const prev = process.env.ML_WALLET_COUNT_STAKES;
  delete process.env.ML_WALLET_COUNT_STAKES;
  try {
    assert.equal(mod.mlWalletCountStakes(), false);
    process.env.ML_WALLET_COUNT_STAKES = '1';
    assert.equal(mod.mlWalletCountStakes(), true);
  } finally {
    process.env.ML_WALLET_COUNT_STAKES = prev;
  }
});
