import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ML_SORT_BOOST_MAX,
  ML_SORT_CANCEL_SPORTS,
  ML_SORT_FROM,
  ML_SORT_HEAVY_ODDS,
  ML_SORT_MAX_UNITS,
  ML_SORT_MIN_UNITS,
  ML_SORT_MUTED_BY,
  ML_SORT_STAMP_FIELDS,
  applyMlSort,
  isMlSortLive,
  mlSortBoostUnits,
  mlSortBoosted,
  mlSortCancelled,
  mlSortStamp,
  mlSortStampMoved,
} from './mlSort.js';
import { ML_STAR_HOLD_MUTED_BY, ML_STAR_MUTED_BY, applyMlStar } from './mlStar.js';

// The five add-on sizing rules record only by default from 2027-01-01.
// These tests exercise the rules switched on.
process.env.ML_WALLET_COUNT_STAKES = '1';
process.env.ML_AGREE_STAKES = '1';
process.env.ML_STAR_STAKES = '1';
process.env.ML_SORT_STAKES = '1';
process.env.ST_SORT_STAKES = '1';

const DAY = ML_SORT_FROM;

/**
 * A moneyline list. `trusted` are `{ id: ['CBB', ...] }`, the sports a
 * trusted wallet counts in. `levels` are `{ id: { CBB: 2.6 } }`, the star
 * level of any wallet, trusted or not.
 */
function listOf({ trusted = {}, levels = {} } = {}) {
  const index = new Map();
  const row = (isTrusted, sports) => ({
    trusted: isTrusted, standing: isTrusted ? 0.9 : null, score: null, n: 40, sports, played: sports,
    record: null, bySport: {},
  });
  for (const [id, sports] of Object.entries(trusted)) index.set(`ML|${id}`, row(true, sports));
  for (const [id, bySport] of Object.entries(levels)) {
    if (!index.has(`ML|${id}`)) index.set(`ML|${id}`, row(false, []));
    const star = {};
    for (const [sport, z] of Object.entries(bySport)) star[sport] = { z, n: 40 };
    index.get(`ML|${id}`).star = star;
  }
  return index;
}

function pos(id, side, invested = 100, marketType = 'ML', sport = 'CBB') {
  return { walletShort: id, side, invested, marketType, sport };
}

function run(over = {}) {
  return applyMlSort({
    units: 2, pickDate: DAY, sport: 'CBB', market: 'ML', side: 'home', odds: -130, list: LIST, ...over,
  });
}

/** `tttttt` is an ordinary trusted wallet, `ssssss` a trusted star; `aaaaaa` and `bbbbbb` are stars off the list. */
const LIST = listOf({
  trusted: {
    tttttt: ['CBB', 'NBA', 'CS2'], uuuuuu: ['CBB'], ssssss: ['CBB'],
  },
  levels: {
    aaaaaa: { CBB: 2.6, CS2: 2.4 },
    bbbbbb: { CBB: 3.4 },
    cccccc: { CBB: 1.9 },
    tttttt: { CBB: 0.8 },
    ssssss: { CBB: 2.2 },
    nnnnnn: { NBA: 2.9 },
  },
});

function withEnv(vars, fn) {
  const before = {};
  for (const [k, v] of Object.entries(vars)) {
    before[k] = process.env[k];
    process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('the constants are the ones Dale set', () => {
  assert.equal(ML_SORT_FROM, '2026-12-29');
  assert.equal(ML_SORT_MIN_UNITS, 1);
  assert.equal(ML_SORT_MAX_UNITS, 3);
  assert.equal(ML_SORT_BOOST_MAX, 4);
  assert.equal(ML_SORT_HEAVY_ODDS, -201);
  assert.deepEqual([...ML_SORT_CANCEL_SPORTS], ['CS2']);
  assert.notEqual(ML_SORT_MUTED_BY, ML_STAR_MUTED_BY);
  assert.notEqual(ML_SORT_MUTED_BY, ML_STAR_HOLD_MUTED_BY);
});

test('live from its first day, on moneylines only', () => {
  assert.equal(isMlSortLive('2026-12-28', 'ML'), false);
  assert.equal(isMlSortLive(DAY, 'ML'), true);
  assert.equal(isMlSortLive(DAY, 'SPREAD'), false);
  assert.equal(run({ pickDate: '2026-12-28', positions: [pos('aaaaaa', 'home')] }).action, 'EXEMPT');
  assert.equal(run({ market: 'TOTAL', positions: [pos('aaaaaa', 'home')] }).action, 'EXEMPT');
  assert.equal(run({ side: 'over', positions: [pos('aaaaaa', 'home')] }).action, 'EXEMPT');
});

test('a morning with no list or no levels moves nothing and stamps nothing', () => {
  const none = run({ list: new Map(), units: 1, positions: [pos('zzzzzz', 'home')] });
  assert.equal(none.action, 'EXEMPT');
  assert.equal(none.reason, 'no_list');
  const noLevels = run({ list: listOf({ trusted: { tttttt: ['CBB'] } }), units: 1, positions: [pos('tttttt', 'home')] });
  assert.equal(noLevels.action, 'EXEMPT');
  assert.equal(noLevels.reason, 'no_levels');
  assert.equal(noLevels.units, 1);
  assert.deepEqual(mlSortStamp(noLevels), {});
});

test('boost: a star beside the one trusted wallet is 1u more', () => {
  const out = run({ units: 2, positions: [pos('tttttt', 'home'), pos('aaaaaa', 'home')] });
  assert.equal(out.action, 'BOOST');
  assert.equal(out.reason, 'second_star');
  assert.equal(out.group, 'SECOND_STAR');
  assert.equal(out.applied, true);
  assert.equal(out.units, 3);
  assert.equal(out.unitsPre, 2);
  assert.equal(out.trusted, 1);
  assert.deepEqual(out.second, ['aaaaaa']);
  assert.equal(mlSortBoosted(out), true);
  assert.equal(mlSortCancelled(out), false);
});

test('boost: a star with no trusted wallet on the side, so a 3u star rescue becomes 4u', () => {
  const rescue = applyMlStar({
    units: 0, pickDate: DAY, sport: 'CBB', market: 'ML', side: 'home', odds: -130, list: LIST,
    positions: [pos('aaaaaa', 'home'), pos('zzzzzz', 'away')],
  });
  assert.equal(rescue.action, 'RESCUE');
  assert.equal(rescue.units, 3);
  const out = run({ units: rescue.units, positions: [pos('aaaaaa', 'home'), pos('zzzzzz', 'away')] });
  assert.equal(out.action, 'BOOST');
  assert.equal(out.units, 4);
  assert.equal(out.trusted, 0);
});

test('boost: the one trusted wallet being a star counts when another star is beside it', () => {
  const out = run({ units: 3, positions: [pos('ssssss', 'home'), pos('bbbbbb', 'home')] });
  assert.equal(out.action, 'BOOST');
  assert.equal(out.units, 4);
  assert.deepEqual(out.second, ['bbbbbb']);
  assert.deepEqual(out.stars, ['bbbbbb', 'ssssss']);
});

test('boost: at most 4u, under the dog cap, and it never lowers a stake', () => {
  assert.equal(mlSortBoostUnits(1, -110), 2);
  assert.equal(mlSortBoostUnits(3, -110), 4);
  assert.equal(mlSortBoostUnits(4, -110), 4);
  assert.equal(mlSortBoostUnits(2, 130), 2.5);
  assert.equal(mlSortBoostUnits(3, 130), 3);
  assert.equal(mlSortBoostUnits(1, 160), 1.5);
  assert.equal(mlSortBoostUnits(1, 200), 1);
  const capped = run({ units: 3, odds: 140, positions: [pos('aaaaaa', 'home')] });
  assert.equal(capped.action, 'PASS');
  assert.equal(capped.reason, 'boost_at_cap');
  assert.equal(capped.units, 3);
  const dog = run({ units: 2, odds: 125, positions: [pos('aaaaaa', 'home')] });
  assert.equal(dog.action, 'BOOST');
  assert.equal(dog.units, 2.5);
});

test('boost: a star against holds it, a star on both sides counts on neither, a level under 2 is not a star', () => {
  const against = run({ units: 2, positions: [pos('tttttt', 'home'), pos('aaaaaa', 'home'), pos('bbbbbb', 'away')] });
  assert.equal(against.action, 'PASS');
  assert.equal(against.reason, 'boost_star_against');
  const both = run({ units: 2, positions: [pos('tttttt', 'home'), pos('aaaaaa', 'home'), pos('aaaaaa', 'away')] });
  assert.equal(both.group, 'NO_STAR');
  assert.equal(both.action, 'PASS');
  assert.equal(both.reason, 'no_star_left');
  const under = run({ units: 2, positions: [pos('tttttt', 'home'), pos('cccccc', 'home')] });
  assert.equal(under.group, 'NO_STAR');
  const otherSport = run({ units: 2, positions: [pos('tttttt', 'home'), pos('nnnnnn', 'home')] });
  assert.equal(otherSport.group, 'NO_STAR');
});

test('cancel: no star on the side at exactly 1u is 0', () => {
  const out = run({ units: 1, positions: [pos('tttttt', 'home'), pos('zzzzzz', 'home')] });
  assert.equal(out.action, 'CANCEL');
  assert.equal(out.reason, 'one_unit');
  assert.equal(out.group, 'NO_STAR');
  assert.equal(out.applied, true);
  assert.equal(out.units, 0);
  assert.equal(out.unitsPre, 1);
  assert.equal(mlSortCancelled(out), true);
  assert.equal(mlSortBoosted(out), false);
  const none = run({ units: 1, positions: [pos('zzzzzz', 'home')] });
  assert.equal(none.action, 'CANCEL');
  assert.equal(none.trusted, 0);
});

test('cancel: no star on the side in CS2 is 0 at any pile stake, and left in every other sport', () => {
  for (const units of [1.5, 2, 2.5, 3]) {
    const cs = run({ units, sport: 'CS2', positions: [pos('tttttt', 'home', 100, 'ML', 'CS2')] });
    assert.equal(cs.action, 'CANCEL');
    assert.equal(cs.reason, 'sport');
    assert.equal(cs.units, 0);
    const cbb = run({ units, positions: [pos('tttttt', 'home')] });
    assert.equal(cbb.action, 'PASS');
    assert.equal(cbb.reason, 'no_star_left');
    assert.equal(cbb.units, units);
  }
  const one = run({ units: 1, sport: 'CS2', positions: [pos('tttttt', 'home', 100, 'ML', 'CS2')] });
  assert.equal(one.reason, 'one_unit');
  const star = run({ units: 2, sport: 'CS2', positions: [pos('tttttt', 'home', 100, 'ML', 'CS2'), pos('aaaaaa', 'home', 100, 'ML', 'CS2')] });
  assert.equal(star.action, 'BOOST');
  assert.equal(star.units, 3);
});

test('left: the one trusted wallet being the star itself, at any pile stake', () => {
  for (const units of [1, 2, 3]) {
    const out = run({ units, positions: [pos('ssssss', 'home')] });
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'lone_star');
    assert.equal(out.group, 'LONE_STAR');
    assert.equal(out.units, units);
  }
});

test('left: two or more trusted wallets on the side', () => {
  const out = run({ units: 1, positions: [pos('tttttt', 'home'), pos('uuuuuu', 'home')] });
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'two_plus');
  assert.equal(out.units, 1);
  const star = run({ units: 3, positions: [pos('tttttt', 'home'), pos('uuuuuu', 'home'), pos('aaaaaa', 'home')] });
  assert.equal(star.action, 'PASS');
  assert.equal(star.reason, 'two_plus');
});

test('left: heavy favorites from -201, and -200 is in the pile', () => {
  const heavy = run({ units: 1, odds: -201, positions: [pos('tttttt', 'home')] });
  assert.equal(heavy.action, 'PASS');
  assert.equal(heavy.reason, 'heavy_favorite');
  const heavyStar = run({ units: 3, odds: -350, positions: [pos('aaaaaa', 'home')] });
  assert.equal(heavyStar.action, 'PASS');
  assert.equal(heavyStar.reason, 'heavy_favorite');
  const edge = run({ units: 1, odds: -200, positions: [pos('tttttt', 'home')] });
  assert.equal(edge.action, 'CANCEL');
  const noPrice = run({ units: 1, odds: null, positions: [pos('tttttt', 'home')] });
  assert.equal(noPrice.action, 'PASS');
  assert.equal(noPrice.reason, 'no_price');
});

test('left: a stake outside 1u to 3u', () => {
  const zero = run({ units: 0, positions: [pos('tttttt', 'home')] });
  assert.equal(zero.reason, 'no_stake');
  const half = run({ units: 0.5, positions: [pos('tttttt', 'home')] });
  assert.equal(half.action, 'PASS');
  assert.equal(half.reason, 'under_pile');
  const big = run({ units: 3.5, positions: [pos('tttttt', 'home'), pos('aaaaaa', 'home')] });
  assert.equal(big.action, 'PASS');
  assert.equal(big.reason, 'over_pile');
  assert.equal(big.units, 3.5);
  const bigCs = run({ units: 4, sport: 'CS2', positions: [pos('tttttt', 'home', 100, 'ML', 'CS2')] });
  assert.equal(bigCs.reason, 'over_pile');
});

test('manual stake and an operator kill win', () => {
  const boostPos = [pos('tttttt', 'home'), pos('aaaaaa', 'home')];
  assert.equal(run({ units: 2, manual: true, positions: boostPos }).reason, 'boost_manual_stake');
  assert.equal(run({ units: 2, killed: true, positions: boostPos }).reason, 'boost_operator_kill');
  assert.equal(run({ units: 2, manual: true, positions: boostPos }).units, 2);
  const cancelPos = [pos('tttttt', 'home')];
  assert.equal(run({ units: 1, manual: true, positions: cancelPos }).reason, 'cancel_manual_stake');
  assert.equal(run({ units: 1, killed: true, positions: cancelPos }).reason, 'cancel_operator_kill');
  assert.equal(run({ units: 1, manual: true, positions: cancelPos }).units, 1);
});

test('the switches: all off, or one half off, stamps what the rule would do and moves nothing', () => {
  const boostPos = [pos('tttttt', 'home'), pos('aaaaaa', 'home')];
  const cancelPos = [pos('tttttt', 'home')];
  withEnv({ ML_SORT_STAKES: '0' }, () => {
    const b = run({ units: 2, positions: boostPos });
    assert.equal(b.action, 'PASS');
    assert.equal(b.reason, 'boost_stamp_only');
    assert.equal(b.shadow, true);
    assert.equal(b.units, 2);
    assert.equal(b.unitsRule, 3);
    const c = run({ units: 1, positions: cancelPos });
    assert.equal(c.reason, 'cancel_stamp_only');
    assert.equal(c.units, 1);
    assert.equal(c.unitsRule, 0);
  });
  withEnv({ ML_SORT_BOOST: '0' }, () => {
    assert.equal(run({ units: 2, positions: boostPos }).reason, 'boost_stamp_only');
    assert.equal(run({ units: 1, positions: cancelPos }).action, 'CANCEL');
  });
  withEnv({ ML_SORT_CANCEL: 'off' }, () => {
    assert.equal(run({ units: 2, positions: boostPos }).action, 'BOOST');
    assert.equal(run({ units: 1, positions: cancelPos }).reason, 'cancel_stamp_only');
  });
  withEnv({ ML_SORT_FROM: '2027-01-05' }, () => {
    assert.equal(run({ units: 1, positions: cancelPos }).action, 'EXEMPT');
  });
});

test('the stamp carries the group and what the rule did', () => {
  const out = run({ units: 2, positions: [pos('tttttt', 'home'), pos('aaaaaa', 'home')] });
  const stamp = mlSortStamp(out);
  assert.deepEqual(Object.keys(stamp).sort(), [...ML_SORT_STAMP_FIELDS].sort());
  assert.equal(stamp.v8_mlSortAction, 'BOOST');
  assert.equal(stamp.v8_mlSortReason, 'second_star');
  assert.equal(stamp.v8_mlSortGroup, 'SECOND_STAR');
  assert.deepEqual(stamp.v8_mlSortSecond, ['aaaaaa']);
  assert.equal(stamp.v8_mlSortUnits, 3);
  assert.equal(stamp.v8_unitsPreMlSort, 2);
  assert.equal(mlSortStampMoved(stamp, out), false);
  assert.equal(mlSortStampMoved({}, out), true);
  assert.equal(mlSortStampMoved({ ...stamp, v8_mlSortReason: 'boost_at_cap' }, out), true);
  assert.equal(mlSortStampMoved({}, { action: 'EXEMPT' }), false);
});

test('stakes are off by default: the rule records and moves nothing', async () => {
  const mod = await import('./mlSort.js');
  assert.equal(mod.ML_SORT_STAKES_DEFAULT, false);
  const prev = process.env.ML_SORT_STAKES;
  delete process.env.ML_SORT_STAKES;
  try {
    assert.equal(mod.mlSortStakes(), false);
    process.env.ML_SORT_STAKES = '1';
    assert.equal(mod.mlSortStakes(), true);
  } finally {
    process.env.ML_SORT_STAKES = prev;
  }
});
