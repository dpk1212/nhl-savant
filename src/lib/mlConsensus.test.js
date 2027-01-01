import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ML_CONSENSUS_CAP_UNITS,
  ML_CONSENSUS_FLOOR_UNITS,
  ML_CONSENSUS_FROM,
  ML_CONSENSUS_MIN,
  ML_CONSENSUS_SPORTS,
  ML_CONSENSUS_STAMP_FIELDS,
  ML_CONSENSUS_TOP,
  applyMlConsensus,
  isMlConsensusLive,
  mlConsensusFloor,
  mlConsensusMoved,
  mlConsensusStamp,
  mlConsensusStampMoved,
} from './mlConsensus.js';
import { trustedSideCount } from './trustedList.js';

const DAY = ML_CONSENSUS_FROM;
const IDS = ['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd', 'eeeeee', 'ffffff'];

/**
 * A moneyline list. `trusted` are trusted wallets and the sports they
 * have 10 or more moneyline bets in (none by default: the count has no
 * sport filter). `untrusted` are rated wallets under the bar. `door` are
 * untrusted wallets through the sport door in the sports given.
 */
function listOf(trusted, { untrusted = {}, door = {} } = {}) {
  const index = new Map();
  const row = (isTrusted, sports) => ({
    trusted: isTrusted, standing: isTrusted ? 0.9 : 0.5, score: null, n: 20, sports, played: sports, record: null, bySport: {},
  });
  for (const [id, sports] of Object.entries(trusted)) index.set(`ML|${id}`, row(true, sports));
  for (const [id, sports] of Object.entries(untrusted)) index.set(`ML|${id}`, row(false, sports));
  for (const [id, sports] of Object.entries(door)) index.set(`ML|${id}`, { ...row(false, sports), door: sports });
  return index;
}

function pos(id, side, invested = 100, marketType = 'ML', sport = 'NBA') {
  return { walletShort: id, side, invested, marketType, sport };
}

/** `n` trusted wallets on `side`, in order from IDS starting at `from`. */
function stack(n, side = 'home', from = 0, sport = 'NBA') {
  return IDS.slice(from, from + n).map((id) => pos(id, side, 100, 'ML', sport));
}

const SIX = listOf(Object.fromEntries(IDS.map((id) => [id, []])));

function run(over = {}) {
  return applyMlConsensus({
    units: 2, pickDate: DAY, sport: 'NBA', market: 'ML', side: 'home', odds: -150, list: SIX, ...over,
  });
}

test('the two lines are +3 and +4, the cap is 2u and the floor is 3u', () => {
  assert.equal(ML_CONSENSUS_MIN, 3);
  assert.equal(ML_CONSENSUS_TOP, 4);
  assert.equal(ML_CONSENSUS_CAP_UNITS, 2);
  assert.equal(ML_CONSENSUS_FLOOR_UNITS, 3);
});

test('a side under +3 is at most 2u', () => {
  for (const [forN, againstN] of [[0, 0], [1, 0], [2, 0], [3, 1], [4, 2], [0, 2]]) {
    const positions = [...stack(forN, 'home'), ...stack(againstN, 'away', forN)];
    for (const units of [2.5, 3, 4, 5]) {
      const out = run({ positions, units });
      assert.equal(out.action, 'CAP', `${forN}-${againstN} at ${units}u`);
      assert.equal(out.applied, true);
      assert.equal(out.units, ML_CONSENSUS_CAP_UNITS);
      assert.equal(out.unitsPre, units);
      assert.equal(out.margin, forN - againstN);
      assert.equal(out.level, 'UNDER');
      assert.equal(out.reason, 'under_three');
      assert.equal(mlConsensusMoved(out), true);
    }
  }
});

test('a stake already at or under 2u is not touched by the cap', () => {
  for (const units of [0.5, 1, 1.5, 2]) {
    const out = run({ positions: stack(1), units });
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'under_three_at_cap');
    assert.equal(out.units, units);
    assert.equal(mlConsensusMoved(out), false);
  }
});

test('a side at exactly +3 is left where it is, up or down', () => {
  for (const positions of [stack(3), [...stack(4, 'home'), ...stack(1, 'away', 4)]]) {
    for (const units of [0, 1, 2, 3, 4, 5]) {
      const out = run({ positions, units });
      assert.equal(out.action, 'PASS');
      assert.equal(out.reason, 'three_left');
      assert.equal(out.level, 'THREE');
      assert.equal(out.margin, 3);
      assert.equal(out.units, units);
      assert.equal(out.applied, false);
    }
  }
});

test('a staked side at +4 or more is at least 3u', () => {
  for (const [forN, againstN] of [[4, 0], [5, 0], [5, 1], [6, 0]]) {
    const positions = [...stack(forN, 'home'), ...stack(againstN, 'away', forN)];
    for (const units of [0.5, 1, 2, 2.5]) {
      const out = run({ positions, units });
      assert.equal(out.action, 'FLOOR', `${forN}-${againstN} at ${units}u`);
      assert.equal(out.applied, true);
      assert.equal(out.units, ML_CONSENSUS_FLOOR_UNITS);
      assert.equal(out.unitsPre, units);
      assert.equal(out.level, 'TOP');
      assert.equal(out.reason, 'four_plus');
      assert.equal(out.margin, forN - againstN);
    }
  }
});

test('+4 or more at 3u or above stays where it is: the rule does not push past 3u', () => {
  for (const units of [3, 3.5, 4, 5]) {
    const out = run({ positions: stack(4), units });
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'four_plus_at_floor');
    assert.equal(out.units, units);
  }
});

test('a 0 stays 0: the floor is not a rescue and the cap is not a mute', () => {
  const top = run({ positions: stack(5), units: 0 });
  assert.equal(top.action, 'PASS');
  assert.equal(top.reason, 'four_plus_no_stake');
  assert.equal(top.units, 0);
  assert.equal(top.applied, false);
  const under = run({ positions: stack(1), units: 0 });
  assert.equal(under.reason, 'under_three_no_stake');
  assert.equal(under.units, 0);
  // The cap never takes a stake under 2u.
  for (const units of [2.5, 3, 4, 5, 8]) assert.equal(run({ positions: [], units }).units, 2);
});

test('the floor stays under the dog cap and never lowers a stake', () => {
  assert.equal(mlConsensusFloor(-150), 3);
  assert.equal(mlConsensusFloor(120), 3);
  assert.equal(mlConsensusFloor(130), 2.5);
  assert.equal(mlConsensusFloor(180), 1.5);
  assert.equal(mlConsensusFloor(200), 1);
  assert.equal(mlConsensusFloor(250), 0);
  assert.equal(mlConsensusFloor(null), 3);
  const positions = stack(4);
  const mid = run({ positions, units: 1, odds: 130 });
  assert.equal(mid.action, 'FLOOR');
  assert.equal(mid.units, 2.5);
  const long = run({ positions, units: 1.5, odds: 180 });
  assert.equal(long.action, 'PASS');
  assert.equal(long.reason, 'four_plus_at_floor');
  assert.equal(long.units, 1.5);
  assert.equal(run({ positions, units: 1, odds: 180 }).units, 1.5);
  // A stake the dog cap would not allow is not cut by this rule either.
  const past = run({ positions, units: 1, odds: 250 });
  assert.equal(past.action, 'PASS');
  assert.equal(past.units, 1);
});

test('the count has no sport filter: a trusted wallet with no bets in the sport counts', () => {
  // Trusted on the moneyline list, 10 or more bets only in the NFL.
  const list = listOf(Object.fromEntries(IDS.map((id) => [id, ['NFL']])));
  const positions = stack(4);
  const out = run({ list, positions, units: 1 });
  assert.equal(out.margin, 4);
  assert.equal(out.action, 'FLOOR');
  // The ladder's count and the list count see none of them in the NBA.
  const narrow = { market: 'ML', side: 'home', positions, sport: 'NBA', list };
  assert.equal(trustedSideCount({ ...narrow, wide: true }).margin, 0);
  assert.equal(trustedSideCount(narrow).margin, 0);
  assert.equal(trustedSideCount({ ...narrow, any: true }).margin, 4);
});

test('a wallet that is not trusted does not count, and a door wallet counts where its door is', () => {
  const list = listOf({ aaaaaa: [], bbbbbb: [], cccccc: [] }, {
    untrusted: { dddddd: ['NBA'] },
    door: { eeeeee: ['CS2'] },
  });
  const nba = run({ list, positions: stack(5), units: 4 });
  assert.equal(nba.margin, 3);
  assert.deepEqual(nba.for, ['aaaaaa', 'bbbbbb', 'cccccc']);
  assert.equal(nba.action, 'PASS');
  const cs2 = run({ list, sport: 'CS2', positions: stack(5, 'home', 0, 'CS2'), units: 1 });
  assert.equal(cs2.margin, 4);
  assert.deepEqual(cs2.for, ['aaaaaa', 'bbbbbb', 'cccccc', 'eeeeee']);
  assert.equal(cs2.action, 'FLOOR');
});

test('the count is net: wallets on the other side come off', () => {
  const positions = [...stack(4, 'home'), ...stack(2, 'away', 4)];
  const out = run({ positions, units: 4 });
  assert.equal(out.margin, 2);
  assert.deepEqual(out.for, ['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd']);
  assert.deepEqual(out.against, ['eeeeee', 'ffffff']);
  assert.equal(out.action, 'CAP');
  assert.equal(out.units, 2);
  const other = run({ positions, side: 'away', units: 4 });
  assert.equal(other.margin, -2);
  assert.equal(other.action, 'CAP');
});

test('a wallet on both sides counts on its larger ticket, and other markets are skipped', () => {
  const positions = [
    ...stack(3, 'home'),
    pos('dddddd', 'home', 50), pos('dddddd', 'away', 500),
    pos('eeeeee', 'home', 100, 'SPREAD'), pos('ffffff', 'home', 100, 'TOTAL'),
  ];
  const out = run({ positions, units: 4 });
  assert.deepEqual(out.for, ['aaaaaa', 'bbbbbb', 'cccccc']);
  assert.deepEqual(out.against, ['dddddd']);
  assert.equal(out.margin, 2);
  assert.equal(out.action, 'CAP');
});

test('the five sports only: CBB, tennis, soccer, and UFC are read, stamped, and left', () => {
  assert.deepEqual([...ML_CONSENSUS_SPORTS], ['NHL', 'NBA', 'NFL', 'CFB', 'CS2']);
  for (const sport of ['CBB', 'ATP', 'SOC', 'UFC', 'LOL']) {
    const under = run({ sport, positions: stack(1, 'home', 0, sport), units: 5 });
    assert.equal(under.action, 'PASS');
    assert.equal(under.reason, 'under_three_sport_left');
    assert.equal(under.units, 5);
    assert.equal(under.margin, 1);
    const top = run({ sport, positions: stack(5, 'home', 0, sport), units: 1 });
    assert.equal(top.action, 'PASS');
    assert.equal(top.reason, 'four_plus_sport_left');
    assert.equal(top.units, 1);
    assert.equal(top.margin, 5);
    assert.equal(mlConsensusStamp(top).v8_mlConsensusMargin, 5);
  }
});

test('each of the five sports is sized, and NCAAF reads as CFB', () => {
  for (const sport of ['NHL', 'NBA', 'NFL', 'CFB', 'NCAAF', 'CS2']) {
    const top = run({ sport, positions: stack(4, 'home', 0, sport), units: 1 });
    assert.equal(top.action, 'FLOOR', sport);
    assert.equal(top.units, 3);
    const under = run({ sport, positions: stack(2, 'home', 0, sport), units: 4 });
    assert.equal(under.action, 'CAP', sport);
    assert.equal(under.units, 2);
  }
});

test('spreads, totals, an earlier date, and a card with no side are not read', () => {
  const positions = stack(5);
  for (const market of ['SPREAD', 'TOTAL']) {
    const out = run({ market, positions, units: 1 });
    assert.equal(out.action, 'EXEMPT');
    assert.equal(out.units, 1);
    assert.deepEqual(mlConsensusStamp(out), {});
  }
  assert.equal(run({ pickDate: '2026-12-31', positions, units: 1 }).action, 'EXEMPT');
  assert.equal(run({ side: 'over', positions, units: 1 }).action, 'EXEMPT');
  assert.equal(run({ side: null, positions, units: 1 }).action, 'EXEMPT');
  assert.equal(isMlConsensusLive(DAY, 'ML'), true);
  assert.equal(isMlConsensusLive(DAY, 'SPREAD'), false);
  assert.equal(isMlConsensusLive('2026-12-31', 'ML'), false);
});

test('a morning with no list moves nothing', () => {
  const out = run({ list: new Map(), positions: stack(5), units: 5 });
  assert.equal(out.action, 'EXEMPT');
  assert.equal(out.reason, 'no_list');
  assert.equal(out.units, 5);
  assert.deepEqual(mlConsensusStamp(out), {});
});

test('manual stake and an operator kill stay', () => {
  for (const [flag, reason] of [['manual', 'manual_stake'], ['killed', 'operator_kill']]) {
    const under = run({ positions: stack(1), units: 5, [flag]: true });
    assert.equal(under.action, 'PASS');
    assert.equal(under.reason, `under_three_${reason}`);
    assert.equal(under.units, 5);
    assert.equal(under.unitsRule, 2);
    const top = run({ positions: stack(4), units: 1, [flag]: true });
    assert.equal(top.action, 'PASS');
    assert.equal(top.reason, `four_plus_${reason}`);
    assert.equal(top.units, 1);
    assert.equal(top.unitsRule, 3);
  }
});

function withEnv(vars, fn) {
  const had = {};
  for (const [k, v] of Object.entries(vars)) {
    had[k] = process.env[k];
    process.env[k] = v;
  }
  try {
    fn();
  } finally {
    for (const [k, v] of Object.entries(had)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('env ML_CONSENSUS_STAKES=0 stamps and moves nothing', () => {
  withEnv({ ML_CONSENSUS_STAKES: '0' }, () => {
    const under = run({ positions: stack(1), units: 4 });
    assert.equal(under.action, 'PASS');
    assert.equal(under.reason, 'under_three_stamp_only');
    assert.equal(under.shadow, true);
    assert.equal(under.units, 4);
    assert.equal(under.unitsRule, 2);
    const top = run({ positions: stack(4), units: 1 });
    assert.equal(top.reason, 'four_plus_stamp_only');
    assert.equal(top.units, 1);
    assert.equal(top.unitsRule, 3);
    assert.equal(mlConsensusStamp(top).v8_mlConsensusMargin, 4);
  });
});

test('each half turns off alone', () => {
  withEnv({ ML_CONSENSUS_CAP: '0' }, () => {
    assert.equal(run({ positions: stack(1), units: 4 }).units, 4);
    assert.equal(run({ positions: stack(1), units: 4 }).reason, 'under_three_stamp_only');
    assert.equal(run({ positions: stack(4), units: 1 }).units, 3);
  });
  withEnv({ ML_CONSENSUS_FLOOR: '0' }, () => {
    assert.equal(run({ positions: stack(1), units: 4 }).units, 2);
    assert.equal(run({ positions: stack(4), units: 1 }).units, 1);
    assert.equal(run({ positions: stack(4), units: 1 }).reason, 'four_plus_stamp_only');
  });
});

test('env ML_CONSENSUS_FROM moves the first date for a dry run', () => {
  withEnv({ ML_CONSENSUS_FROM: '2026-12-20' }, () => {
    assert.equal(run({ pickDate: '2026-12-20', positions: stack(1), units: 4 }).action, 'CAP');
    assert.equal(run({ pickDate: '2026-12-19', positions: stack(1), units: 4 }).action, 'EXEMPT');
  });
  withEnv({ ML_CONSENSUS_FROM: 'soon' }, () => {
    assert.equal(run({ pickDate: '2026-12-31', positions: stack(1), units: 4 }).action, 'EXEMPT');
    assert.equal(run({ pickDate: DAY, positions: stack(1), units: 4 }).action, 'CAP');
  });
});

test('the stamp carries the count, both sides, and both stakes', () => {
  const positions = [...stack(5, 'home'), ...stack(1, 'away', 5)];
  const out = run({ positions, units: 1.5 });
  const stamp = mlConsensusStamp(out);
  assert.deepEqual(Object.keys(stamp).sort(), [...ML_CONSENSUS_STAMP_FIELDS].sort());
  assert.deepEqual(stamp, {
    v8_mlConsensusAction: 'FLOOR',
    v8_mlConsensusReason: 'four_plus',
    v8_mlConsensusFor: ['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd', 'eeeeee'],
    v8_mlConsensusAgainst: ['ffffff'],
    v8_mlConsensusMargin: 4,
    v8_mlConsensusUnits: 3,
    v8_unitsPreMlConsensus: 1.5,
  });
});

test('the stamp moved when the action, the reason, or the count moved', () => {
  const out = run({ positions: stack(2), units: 2 });
  const sd = mlConsensusStamp(out);
  assert.equal(mlConsensusStampMoved(sd, out), false);
  assert.equal(mlConsensusStampMoved({}, out), true);
  assert.equal(mlConsensusStampMoved({ ...sd, v8_mlConsensusMargin: 1 }, out), true);
  assert.equal(mlConsensusStampMoved({ ...sd, v8_mlConsensusReason: 'under_three' }, out), true);
  assert.equal(mlConsensusStampMoved(sd, { action: 'EXEMPT' }), false);
});
