import assert from 'node:assert/strict';
import test from 'node:test';
import { BOARD_SCORE_TEAM_CAP_UNITS, boardStoredCard } from './boardScore.js';
import { ML_SORT_MUTED_BY } from './mlSort.js';
import {
  ST_SORT_BOOST_MAX,
  ST_SORT_BOOST_UNITS,
  ST_SORT_FROM,
  ST_SORT_LIST_TIERS,
  ST_SORT_MARKETS,
  ST_SORT_MUTED_BY,
  ST_SORT_STAMP_FIELDS,
  applyStSort,
  isStSortLive,
  stSortBoostUnits,
  stSortBoosted,
  stSortCancelled,
  stSortSideLevels,
  stSortStamp,
  stSortStampMoved,
} from './stSort.js';

// The five add-on sizing rules record only by default from 2027-01-01.
// These tests exercise the rules switched on.
process.env.ML_WALLET_COUNT_STAKES = '1';
process.env.ML_AGREE_STAKES = '1';
process.env.ML_STAR_STAKES = '1';
process.env.ML_SORT_STAKES = '1';
process.env.ST_SORT_STAKES = '1';

const DAY = ST_SORT_FROM;

/**
 * A moneyline list. `trusted` are `{ id: ['CBB', ...] }`. `levels` are
 * `{ id: { CBB: 2.6 } }`, the moneyline star level of any wallet.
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

function pos(id, side, marketType = 'SPREAD', sport = 'CBB', invested = 100) {
  return { walletShort: id, side, invested, marketType, sport };
}

/** `aaaaaa` and `bbbbbb` are CBB moneyline stars; `cccccc` is under the bar; `nnnnnn` is a star in the NBA only. */
const LIST = listOf({
  trusted: { tttttt: ['CBB', 'NBA'] },
  levels: {
    aaaaaa: { CBB: 2.6 },
    bbbbbb: { CBB: 3.4 },
    cccccc: { CBB: 1.9 },
    tttttt: { CBB: 0.8 },
    nnnnnn: { NBA: 2.9 },
  },
});

function spread(over = {}) {
  return applyStSort({
    units: 2, pickDate: DAY, sport: 'CBB', market: 'SPREAD', side: 'home', odds: -110,
    tier: 'LIST-SPREAD', list: LIST, ...over,
  });
}

function total(over = {}) {
  return applyStSort({
    units: 2, pickDate: DAY, sport: 'CBB', market: 'TOTAL', side: 'over', odds: -110,
    tier: 'LIST-TOTAL', list: LIST, ...over,
  });
}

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
  assert.equal(ST_SORT_FROM, '2026-12-29');
  assert.deepEqual([...ST_SORT_MARKETS], ['SPREAD', 'TOTAL']);
  assert.equal(ST_SORT_BOOST_UNITS, 1);
  assert.equal(ST_SORT_BOOST_MAX, 4);
  assert.equal(ST_SORT_LIST_TIERS.SPREAD, 'LIST-SPREAD');
  assert.equal(ST_SORT_LIST_TIERS.TOTAL, 'LIST-TOTAL');
  assert.notEqual(ST_SORT_MUTED_BY, ML_SORT_MUTED_BY);
});

test('live from its first day, on spreads and totals only', () => {
  assert.equal(isStSortLive('2026-12-28', 'SPREAD'), false);
  assert.equal(isStSortLive(DAY, 'SPREAD'), true);
  assert.equal(isStSortLive(DAY, 'TOTAL'), true);
  assert.equal(isStSortLive(DAY, 'ML'), false);
  assert.equal(spread({ pickDate: '2026-12-28', positions: [pos('aaaaaa', 'home')] }).action, 'EXEMPT');
  assert.equal(spread({ market: 'ML', positions: [pos('aaaaaa', 'home', 'ML')] }).action, 'EXEMPT');
  // A side that is not one of the market's two sides.
  assert.equal(spread({ side: 'over', positions: [pos('aaaaaa', 'home')] }).action, 'EXEMPT');
  assert.equal(total({ side: 'home', positions: [pos('aaaaaa', 'over', 'TOTAL')] }).action, 'EXEMPT');
});

test('a morning with no list or no levels moves nothing and stamps nothing', () => {
  const none = spread({ list: new Map(), tier: 'BOARD', positions: [pos('zzzzzz', 'home')] });
  assert.equal(none.action, 'EXEMPT');
  assert.equal(none.reason, 'no_list');
  const noLevels = spread({ list: listOf({ trusted: { tttttt: ['CBB'] } }), tier: 'BOARD', positions: [pos('tttttt', 'home')] });
  assert.equal(noLevels.action, 'EXEMPT');
  assert.equal(noLevels.reason, 'no_levels');
  assert.equal(noLevels.units, 2);
  assert.deepEqual(stSortStamp(noLevels), {});
});

test('the star read is on the card\'s own market and the card\'s sport', () => {
  const positions = [
    pos('aaaaaa', 'home'), // a star on this spread
    pos('bbbbbb', 'away', 'ML'), // a star on the moneyline only: not read
    pos('cccccc', 'home'), // under the bar
    pos('nnnnnn', 'away', 'SPREAD', 'CBB'), // a star in another sport: no level here
    pos('bbbbbb', 'over', 'TOTAL'), // another market
  ];
  const read = stSortSideLevels({ market: 'SPREAD', side: 'home', positions, sport: 'CBB', list: LIST });
  assert.deepEqual(read.for.map((r) => r.wallet), ['aaaaaa', 'cccccc']);
  assert.deepEqual(read.against, []);
  const onTotal = stSortSideLevels({ market: 'TOTAL', side: 'under', positions, sport: 'CBB', list: LIST });
  assert.deepEqual(onTotal.against.map((r) => r.wallet), ['bbbbbb']);
  // A wallet holding both sides counts on neither.
  const both = stSortSideLevels({
    market: 'TOTAL', side: 'over', sport: 'CBB', list: LIST,
    positions: [pos('aaaaaa', 'over', 'TOTAL'), pos('aaaaaa', 'under', 'TOTAL')],
  });
  assert.deepEqual(both.for, []);
  assert.deepEqual(both.both, ['aaaaaa']);
});

test('BOOST: a star on the side and none against takes 1u more, on either market and any path', () => {
  const s = spread({ units: 2, positions: [pos('aaaaaa', 'home'), pos('tttttt', 'away')] });
  assert.equal(s.action, 'BOOST');
  assert.equal(s.reason, 'star');
  assert.equal(s.group, 'STAR');
  assert.equal(s.units, 3);
  assert.equal(s.unitsPre, 2);
  assert.deepEqual(s.stars, ['aaaaaa']);
  assert.equal(stSortBoosted(s), true);
  assert.equal(stSortCancelled(s), false);
  const t = total({ units: 3, positions: [pos('bbbbbb', 'over', 'TOTAL')] });
  assert.equal(t.action, 'BOOST');
  assert.equal(t.units, 4);
  // A board score rescue with a star is boosted, not cancelled.
  const board = total({ units: 2, tier: 'BOARD', positions: [pos('aaaaaa', 'over', 'TOTAL')] });
  assert.equal(board.action, 'BOOST');
  assert.equal(board.units, 3);
  assert.equal(board.listPath, false);
});

test('BOOST stops at 4u, under the dog cap, and never lowers a stake', () => {
  assert.equal(stSortBoostUnits(1), 2);
  assert.equal(stSortBoostUnits(3.5), 4);
  assert.equal(stSortBoostUnits(4), 4);
  assert.equal(stSortBoostUnits(5), 5);
  assert.equal(stSortBoostUnits(2, 130), 2.5);
  assert.equal(stSortBoostUnits(2, 160), 2);
  assert.equal(stSortBoostUnits(0), 1);
  const atCap = spread({ units: 4, positions: [pos('aaaaaa', 'home')] });
  assert.equal(atCap.action, 'PASS');
  assert.equal(atCap.reason, 'boost_at_cap');
  assert.equal(atCap.units, 4);
  const dog = spread({ units: 2, odds: 160, positions: [pos('aaaaaa', 'home')] });
  assert.equal(dog.action, 'PASS');
  assert.equal(dog.reason, 'boost_at_cap');
});

test('BOOST on a spread keeps the moneyline on the same team plus the spread at or under the team cap', () => {
  assert.equal(BOARD_SCORE_TEAM_CAP_UNITS, 6);
  assert.equal(stSortBoostUnits(2, -110, 3), 3);
  assert.equal(stSortBoostUnits(2, -110, 4), 2);
  assert.equal(stSortBoostUnits(3, -110, 5), 3);
  assert.equal(stSortBoostUnits(2, -110, 0), 3);
  const capped = spread({ units: 2, sisterUnits: 4, positions: [pos('aaaaaa', 'home')] });
  assert.equal(capped.action, 'PASS');
  assert.equal(capped.reason, 'boost_at_cap');
  assert.equal(capped.units, 2);
  const room = spread({ units: 2, sisterUnits: 3, positions: [pos('aaaaaa', 'home')] });
  assert.equal(room.action, 'BOOST');
  assert.equal(room.units, 3);
  // A total has no team: the number is not read.
  const onTotal = total({ units: 2, sisterUnits: 5, positions: [pos('aaaaaa', 'over', 'TOTAL')] });
  assert.equal(onTotal.units, 3);
});

test('a star never opens a card at 0', () => {
  const zero = spread({ units: 0, tier: 'MONITORING', positions: [pos('bbbbbb', 'home')] });
  assert.equal(zero.action, 'PASS');
  assert.equal(zero.reason, 'no_stake');
  assert.equal(zero.units, 0);
  assert.equal(zero.group, 'STAR');
});

test('a star on both sides is left, on any path', () => {
  const positions = [pos('aaaaaa', 'home'), pos('bbbbbb', 'away')];
  const list = spread({ positions });
  assert.equal(list.action, 'PASS');
  assert.equal(list.reason, 'star_both_sides');
  assert.equal(list.group, 'BOTH');
  const board = spread({ tier: 'BOARD', positions });
  assert.equal(board.action, 'PASS');
  assert.equal(board.units, 2);
});

test('CANCEL: a stake off the list path with no star on the side goes to 0', () => {
  const s = spread({ units: 1, tier: 'BOARD', positions: [pos('tttttt', 'home'), pos('cccccc', 'home')] });
  assert.equal(s.action, 'CANCEL');
  assert.equal(s.reason, 'no_star');
  assert.equal(s.group, 'NO_STAR');
  assert.equal(s.units, 0);
  assert.equal(s.unitsPre, 1);
  assert.equal(stSortCancelled(s), true);
  const t = total({ units: 2, tier: 'BOARD', positions: [] });
  assert.equal(t.action, 'CANCEL');
  assert.equal(t.units, 0);
  // A star against does not save it, and a star in another sport is not a star here.
  assert.equal(spread({ tier: 'BOARD', positions: [pos('aaaaaa', 'away')] }).action, 'CANCEL');
  assert.equal(spread({ tier: 'BOARD', positions: [pos('nnnnnn', 'home')] }).action, 'CANCEL');
  // Any tier that is not the list path, and no tier at all.
  assert.equal(spread({ tier: 'SPREAD-STEAM', positions: [] }).action, 'CANCEL');
  assert.equal(spread({ tier: null, positions: [] }).action, 'CANCEL');
  // The other market's list tier is not this market's list path.
  assert.equal(spread({ tier: 'LIST-TOTAL', positions: [] }).action, 'CANCEL');
});

test('a list-path stake with no star is left', () => {
  const s = spread({ units: 3, positions: [pos('tttttt', 'home')] });
  assert.equal(s.action, 'PASS');
  assert.equal(s.reason, 'list_path_left');
  assert.equal(s.units, 3);
  assert.equal(s.listPath, true);
  const t = total({ units: 3, positions: [] });
  assert.equal(t.action, 'PASS');
  assert.equal(t.reason, 'list_path_left');
  // The path staked it this scan, whatever tier a later step wrote.
  const staked = spread({ units: 3, tier: 'BOARD', listStaked: true, positions: [] });
  assert.equal(staked.action, 'PASS');
  assert.equal(staked.reason, 'list_path_left');
});

test('manual stake and an operator kill win', () => {
  const star = [pos('aaaaaa', 'home')];
  assert.equal(spread({ manual: true, positions: star }).reason, 'boost_manual_stake');
  assert.equal(spread({ killed: true, positions: star }).reason, 'boost_operator_kill');
  assert.equal(spread({ manual: true, positions: star }).units, 2);
  const manual = spread({ manual: true, tier: 'BOARD', positions: [] });
  assert.equal(manual.action, 'PASS');
  assert.equal(manual.reason, 'cancel_manual_stake');
  assert.equal(manual.units, 2);
  assert.equal(spread({ killed: true, tier: 'BOARD', positions: [] }).reason, 'cancel_operator_kill');
});

test('the switches leave the rule stamping and move no stake', () => {
  const star = [pos('aaaaaa', 'home')];
  withEnv({ ST_SORT_STAKES: '0' }, () => {
    const b = spread({ positions: star });
    assert.equal(b.action, 'PASS');
    assert.equal(b.reason, 'boost_stamp_only');
    assert.equal(b.shadow, true);
    assert.equal(b.units, 2);
    assert.equal(b.unitsRule, 3);
    const c = spread({ tier: 'BOARD', positions: [] });
    assert.equal(c.reason, 'cancel_stamp_only');
    assert.equal(c.units, 2);
    assert.equal(c.unitsRule, 0);
  });
  withEnv({ ST_SORT_BOOST: '0' }, () => {
    assert.equal(spread({ positions: star }).reason, 'boost_stamp_only');
    assert.equal(spread({ tier: 'BOARD', positions: [] }).action, 'CANCEL');
  });
  withEnv({ ST_SORT_CANCEL: '0' }, () => {
    assert.equal(spread({ positions: star }).action, 'BOOST');
    assert.equal(spread({ tier: 'BOARD', positions: [] }).reason, 'cancel_stamp_only');
  });
});

test('the stamp carries the group and what the rule did', () => {
  const boost = spread({ positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'home')] });
  const stamp = stSortStamp(boost);
  assert.deepEqual(Object.keys(stamp).sort(), [...ST_SORT_STAMP_FIELDS].sort());
  assert.equal(stamp.v8_stSortAction, 'BOOST');
  assert.equal(stamp.v8_stSortReason, 'star');
  assert.equal(stamp.v8_stSortGroup, 'STAR');
  assert.deepEqual(stamp.v8_stSortStars, ['bbbbbb', 'aaaaaa']);
  assert.equal(stamp.v8_stSortUnits, 3);
  assert.equal(stamp.v8_unitsPreStSort, 2);
  assert.equal(stSortStampMoved(stamp, boost), false);
  assert.equal(stSortStampMoved({}, boost), true);
  assert.equal(stSortStampMoved({ ...stamp, v8_stSortGroup: 'NO_STAR' }, boost), true);
  assert.equal(stSortStampMoved(stamp, { action: 'EXEMPT' }), false);
});

test('a rescue the rule cancelled does not hold the other team\'s card off the board', () => {
  const stored = {
    finalUnits: 0, lockStage: 'LOCKED', lock: { units: 0 }, health: { status: 'MUTED' },
    v8_boardApplied: true, v8_boardAction: 'RESCUE', v8_boardRule: 'RESCUE',
    v8_boardUnitsRule: 1, v8_boardUnitsPre: 0,
  };
  const live = boardStoredCard(stored);
  assert.equal(live.unitsRule, 1);
  assert.equal(live.rescue, true);
  const cut = boardStoredCard({ ...stored, v8_stSortAction: 'CANCEL' });
  assert.equal(cut.units, 0);
  assert.equal(cut.unitsRule, 0);
  assert.equal(cut.rescue, false);
});

test('stakes are off by default: the rule records and moves nothing', async () => {
  const mod = await import('./stSort.js');
  assert.equal(mod.ST_SORT_STAKES_DEFAULT, false);
  const prev = process.env.ST_SORT_STAKES;
  delete process.env.ST_SORT_STAKES;
  try {
    assert.equal(mod.stSortStakes(), false);
    process.env.ST_SORT_STAKES = '1';
    assert.equal(mod.stSortStakes(), true);
  } finally {
    process.env.ST_SORT_STAKES = prev;
  }
});
