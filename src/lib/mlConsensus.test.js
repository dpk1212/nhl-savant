import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ML_CONSENSUS_FROM,
  ML_CONSENSUS_HOLD_UNITS,
  ML_CONSENSUS_SPORTS,
  ML_CONSENSUS_STAMP_FIELDS,
  ML_CONSENSUS_TOP,
  ML_CONSENSUS_TOP_UNITS,
  applyMlConsensus,
  isMlConsensusLive,
  mlConsensusMoved,
  mlConsensusStamp,
  mlConsensusStampMoved,
  mlConsensusTopUnits,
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
    units: 2, ladderUnits: 2, pickDate: DAY, sport: 'NBA', market: 'ML', side: 'home', odds: -150, list: SIX, ...over,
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

test('the line is +4, the top tier is 4u and the hold is 3u', () => {
  assert.equal(ML_CONSENSUS_TOP, 4);
  assert.equal(ML_CONSENSUS_TOP_UNITS, 4);
  assert.equal(ML_CONSENSUS_HOLD_UNITS, 3);
});

test('UP: a staked side at +4 or more is at least 4u', () => {
  for (const [forN, againstN] of [[4, 0], [5, 0], [5, 1], [6, 0]]) {
    const positions = [...stack(forN, 'home'), ...stack(againstN, 'away', forN)];
    for (const units of [0.5, 1, 2, 2.5, 3, 3.5]) {
      const out = run({ positions, units, ladderUnits: units });
      assert.equal(out.action, 'UP', `${forN}-${againstN} at ${units}u`);
      assert.equal(out.applied, true);
      assert.equal(out.units, 4);
      assert.equal(out.unitsPre, units);
      assert.equal(out.unitsRule, 4);
      assert.equal(out.margin, forN - againstN);
      assert.equal(out.level, 'TOP');
      assert.equal(out.reason, 'four_plus');
      assert.equal(mlConsensusMoved(out), true);
    }
  }
});

test('UP does not depend on what the ladder set: a rescue or a lift at +4 goes up too', () => {
  const positions = stack(4);
  assert.equal(run({ positions, units: 3, ladderUnits: 0 }).units, 4);
  assert.equal(run({ positions, units: 2, ladderUnits: null }).units, 4);
});

test('+4 or more at 4u or above stays where it is: UP never lowers and never pushes past 4u', () => {
  const positions = stack(5);
  for (const units of [4, 4.5, 5]) {
    for (const ladderUnits of [0, 1, 3, 5]) {
      const out = run({ positions, units, ladderUnits });
      assert.equal(out.action, 'PASS');
      assert.equal(out.reason, 'four_plus_at_size');
      assert.equal(out.units, units);
      assert.equal(out.applied, false);
    }
  }
});

test('HOLD: under +4, at 4u or more, and the ladder staked it under 4u: 3u', () => {
  for (const [forN, againstN] of [[0, 0], [1, 0], [2, 0], [3, 0], [4, 1], [4, 2], [0, 2]]) {
    const positions = [...stack(forN, 'home'), ...stack(againstN, 'away', forN)];
    for (const units of [4, 4.5, 5]) {
      for (const ladderUnits of [0, 1, 2, 3, 3.5]) {
        const out = run({ positions, units, ladderUnits });
        assert.equal(out.action, 'HOLD', `${forN}-${againstN} at ${units}u from ${ladderUnits}u`);
        assert.equal(out.applied, true);
        assert.equal(out.units, 3);
        assert.equal(out.unitsPre, units);
        assert.equal(out.unitsRule, 3);
        assert.equal(out.ladderUnits, ladderUnits);
        assert.equal(out.level, 'UNDER');
        assert.equal(out.reason, 'under_four_lifted');
        assert.equal(mlConsensusMoved(out), true);
      }
    }
  }
});

test('a card the ladder itself sized at 4u or more is left, whatever the count', () => {
  for (const positions of [[], stack(1), stack(3), stack(2, 'away')]) {
    for (const [units, ladderUnits] of [[4, 4], [5, 5], [5, 4], [4.5, 4.5]]) {
      const out = run({ positions, units, ladderUnits });
      assert.equal(out.action, 'PASS');
      assert.equal(out.reason, 'under_four_ladder_sized');
      assert.equal(out.units, units);
      assert.equal(out.applied, false);
    }
  }
});

test('under +4 and under 4u is left: every add-on keeps what it did up to 3.5u', () => {
  for (const positions of [[], stack(1), stack(3), stack(2, 'away')]) {
    for (const units of [0.5, 1, 2, 2.5, 3, 3.5]) {
      const out = run({ positions, units, ladderUnits: 0 });
      assert.equal(out.action, 'PASS');
      assert.equal(out.reason, 'under_four_left');
      assert.equal(out.units, units);
      assert.equal(out.applied, false);
      assert.equal(out.unitsRule, units);
    }
  }
});

test('with no ladder number the hold does not act', () => {
  for (const ladderUnits of [null, undefined, '', 'x', NaN]) {
    const out = run({ positions: stack(1), units: 5, ladderUnits });
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'under_four_no_ladder');
    assert.equal(out.units, 5);
    assert.equal(out.ladderUnits, null);
  }
});

test('a 0 stays 0: the rule does not open or rescue a side', () => {
  const top = run({ positions: stack(6), units: 0, ladderUnits: 0 });
  assert.equal(top.action, 'PASS');
  assert.equal(top.reason, 'four_plus_no_stake');
  assert.equal(top.units, 0);
  assert.equal(top.unitsRule, 0);
  const under = run({ positions: [], units: 0, ladderUnits: 0 });
  assert.equal(under.action, 'PASS');
  assert.equal(under.reason, 'under_four_left');
  assert.equal(under.units, 0);
});

test('UP stays under the dog cap and never lowers a stake', () => {
  const positions = stack(4);
  assert.equal(mlConsensusTopUnits(-150), 4);
  assert.equal(mlConsensusTopUnits(120), 4);
  assert.equal(mlConsensusTopUnits(130), 2.5);
  assert.equal(mlConsensusTopUnits(175), 1.5);
  assert.equal(mlConsensusTopUnits(200), 1);
  assert.equal(mlConsensusTopUnits(250), 0);
  assert.equal(mlConsensusTopUnits(null), 4);
  const dog = run({ positions, units: 1, odds: 130 });
  assert.equal(dog.action, 'UP');
  assert.equal(dog.units, 2.5);
  // Already at the cap for the price: left.
  const atCap = run({ positions, units: 2.5, odds: 130 });
  assert.equal(atCap.action, 'PASS');
  assert.equal(atCap.reason, 'four_plus_at_size');
  assert.equal(atCap.units, 2.5);
  // Sized at a shorter price and now above the cap: the stake is not lowered.
  const above = run({ positions, units: 3, odds: 175 });
  assert.equal(above.action, 'PASS');
  assert.equal(above.units, 3);
  const longshot = run({ positions, units: 1, odds: 250 });
  assert.equal(longshot.action, 'PASS');
  assert.equal(longshot.units, 1);
});

test('the count has no sport filter: a trusted wallet with no bets in the sport counts', () => {
  // Four trusted wallets, none with 10 moneyline bets in the NBA.
  const list = listOf({ aaaaaa: ['NHL'], bbbbbb: [], cccccc: ['CBB'], dddddd: ['NFL'] });
  const positions = stack(4);
  const out = run({ list, positions, units: 2 });
  assert.equal(out.margin, 4);
  assert.equal(out.action, 'UP');
  assert.equal(out.units, 4);
  // The ladder's count and the list count see none of them.
  assert.equal(trustedSideCount({ market: 'ML', side: 'home', positions, sport: 'NBA', list, wide: true }).margin, 0);
  assert.equal(trustedSideCount({ market: 'ML', side: 'home', positions, sport: 'NBA', list }).margin, 0);
});

test('a wallet that is not trusted does not count, and a door wallet counts where its door is', () => {
  const list = listOf(
    { aaaaaa: [], bbbbbb: [], cccccc: [] },
    { untrusted: { dddddd: ['NBA'] }, door: { eeeeee: ['NBA'], ffffff: ['NHL'] } },
  );
  const three = run({ list, positions: [...stack(3), pos('dddddd', 'home')], units: 5, ladderUnits: 2 });
  assert.equal(three.margin, 3);
  assert.equal(three.action, 'HOLD');
  const four = run({ list, positions: [...stack(3), pos('eeeeee', 'home')], units: 2 });
  assert.equal(four.margin, 4);
  assert.equal(four.action, 'UP');
  // A door in another sport is not a door here.
  const other = run({ list, positions: [...stack(3), pos('ffffff', 'home')], units: 2 });
  assert.equal(other.margin, 3);
  assert.equal(other.action, 'PASS');
});

test('the count is net: wallets on the other side come off', () => {
  const out = run({ positions: [...stack(4, 'home'), ...stack(2, 'away', 4)], units: 5, ladderUnits: 3 });
  assert.deepEqual(out.for, ['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd']);
  assert.deepEqual(out.against, ['eeeeee', 'ffffff']);
  assert.equal(out.margin, 2);
  assert.equal(out.action, 'HOLD');
  // The same game from the other side.
  const away = run({ side: 'away', positions: [...stack(4, 'home'), ...stack(2, 'away', 4)], units: 2 });
  assert.equal(away.margin, -2);
  assert.equal(away.action, 'PASS');
});

test('a wallet on both sides counts on its larger ticket, and other markets are skipped', () => {
  const positions = [
    ...stack(3),
    pos('dddddd', 'home', 500), pos('dddddd', 'away', 100),
    pos('eeeeee', 'away', 100, 'SPREAD'), pos('ffffff', 'away', 100, 'TOTAL'),
  ];
  const out = run({ positions, units: 1 });
  assert.equal(out.margin, 4);
  assert.equal(out.action, 'UP');
  const flipped = run({ positions: [...stack(3), pos('dddddd', 'home', 100), pos('dddddd', 'away', 500)], units: 1 });
  assert.equal(flipped.margin, 2);
});

test('the five sports only: CBB, tennis, soccer, and UFC are read, stamped, and left', () => {
  for (const sport of ['CBB', 'ATP', 'WTA', 'SOC', 'UFC']) {
    const top = run({ sport, positions: stack(5, 'home', 0, sport), units: 1 });
    assert.equal(top.action, 'PASS');
    assert.equal(top.reason, 'four_plus_sport_left');
    assert.equal(top.units, 1);
    assert.equal(top.margin, 5);
    const under = run({ sport, positions: stack(1, 'home', 0, sport), units: 5, ladderUnits: 1 });
    assert.equal(under.action, 'PASS');
    assert.equal(under.reason, 'under_four_sport_left');
    assert.equal(under.units, 5);
    assert.equal(mlConsensusStamp(under).v8_mlConsensusMargin, 1);
  }
});

test('each of the five sports is sized, and NCAAF reads as CFB', () => {
  assert.deepEqual([...ML_CONSENSUS_SPORTS], ['NHL', 'NBA', 'NFL', 'CFB', 'CS2']);
  for (const sport of [...ML_CONSENSUS_SPORTS, 'NCAAF']) {
    const top = run({ sport, positions: stack(4, 'home', 0, sport), units: 2 });
    assert.equal(top.action, 'UP', sport);
    assert.equal(top.units, 4);
    const under = run({ sport, positions: stack(2, 'home', 0, sport), units: 4, ladderUnits: 2 });
    assert.equal(under.action, 'HOLD', sport);
    assert.equal(under.units, 3);
  }
});

test('spreads, totals, an earlier date, and a card with no side are not read', () => {
  const positions = stack(5);
  for (const over of [
    { market: 'SPREAD' }, { market: 'TOTAL' }, { pickDate: '2026-12-31' }, { side: 'over' }, { side: null }, { sport: null },
  ]) {
    const out = run({ positions, units: 2, ...over });
    assert.equal(out.action, 'EXEMPT');
    assert.equal(out.units, 2);
    assert.deepEqual(mlConsensusStamp(out), {});
    assert.equal(mlConsensusMoved(out), false);
  }
  assert.equal(isMlConsensusLive(DAY, 'ML'), true);
  assert.equal(isMlConsensusLive(DAY, 'SPREAD'), false);
  assert.equal(isMlConsensusLive('2026-12-31', 'ML'), false);
});

test('a morning with no list moves nothing', () => {
  const out = run({ list: new Map(), positions: stack(5), units: 5, ladderUnits: 1 });
  assert.equal(out.action, 'EXEMPT');
  assert.equal(out.reason, 'no_list');
  assert.equal(out.units, 5);
});

test('manual stake and an operator kill stay', () => {
  const up = stack(5);
  const manualUp = run({ positions: up, units: 1, manual: true });
  assert.equal(manualUp.action, 'PASS');
  assert.equal(manualUp.reason, 'four_plus_manual_stake');
  assert.equal(manualUp.units, 1);
  assert.equal(manualUp.unitsRule, 4);
  const killedUp = run({ positions: up, units: 1, killed: true });
  assert.equal(killedUp.reason, 'four_plus_operator_kill');
  assert.equal(killedUp.units, 1);
  const manualHold = run({ positions: stack(1), units: 5, ladderUnits: 2, manual: true });
  assert.equal(manualHold.action, 'PASS');
  assert.equal(manualHold.reason, 'under_four_manual_stake');
  assert.equal(manualHold.units, 5);
  assert.equal(manualHold.unitsRule, 3);
  const killedHold = run({ positions: stack(1), units: 5, ladderUnits: 2, killed: true });
  assert.equal(killedHold.reason, 'under_four_operator_kill');
  assert.equal(killedHold.units, 5);
});

test('env ML_CONSENSUS_STAKES=0 stamps and moves nothing', () => {
  withEnv({ ML_CONSENSUS_STAKES: '0' }, () => {
    const up = run({ positions: stack(4), units: 2 });
    assert.equal(up.applied, false);
    assert.equal(up.units, 2);
    assert.equal(up.unitsRule, 4);
    assert.equal(up.shadow, true);
    assert.equal(up.reason, 'four_plus_stamp_only');
    const hold = run({ positions: stack(1), units: 5, ladderUnits: 1 });
    assert.equal(hold.applied, false);
    assert.equal(hold.units, 5);
    assert.equal(hold.unitsRule, 3);
    assert.equal(hold.reason, 'under_four_stamp_only');
    assert.equal(mlConsensusMoved(hold), false);
  });
});

test('each move turns off alone', () => {
  withEnv({ ML_CONSENSUS_HOLD: '0' }, () => {
    assert.equal(run({ positions: stack(1), units: 5, ladderUnits: 1 }).units, 5);
    assert.equal(run({ positions: stack(1), units: 5, ladderUnits: 1 }).shadow, true);
    assert.equal(run({ positions: stack(4), units: 2 }).units, 4);
  });
  withEnv({ ML_CONSENSUS_UP: '0' }, () => {
    assert.equal(run({ positions: stack(4), units: 2 }).units, 2);
    assert.equal(run({ positions: stack(4), units: 2 }).shadow, true);
    assert.equal(run({ positions: stack(1), units: 5, ladderUnits: 1 }).units, 3);
  });
});

test('env ML_CONSENSUS_FROM moves the first date for a dry run', () => {
  withEnv({ ML_CONSENSUS_FROM: '2026-12-20' }, () => {
    assert.equal(isMlConsensusLive('2026-12-20', 'ML'), true);
    assert.equal(run({ pickDate: '2026-12-25', positions: stack(4), units: 2 }).action, 'UP');
  });
  assert.equal(run({ pickDate: '2026-12-25', positions: stack(4), units: 2 }).action, 'EXEMPT');
});

test('the stamp carries the count, both sides, the ladder stake, and both stakes', () => {
  const out = run({ positions: [...stack(2, 'home'), ...stack(1, 'away', 2)], units: 5, ladderUnits: 2 });
  const stamp = mlConsensusStamp(out);
  assert.deepEqual(Object.keys(stamp).sort(), [...ML_CONSENSUS_STAMP_FIELDS].sort());
  assert.equal(stamp.v8_mlConsensusAction, 'HOLD');
  assert.equal(stamp.v8_mlConsensusReason, 'under_four_lifted');
  assert.deepEqual(stamp.v8_mlConsensusFor, ['aaaaaa', 'bbbbbb']);
  assert.deepEqual(stamp.v8_mlConsensusAgainst, ['cccccc']);
  assert.equal(stamp.v8_mlConsensusMargin, 1);
  assert.equal(stamp.v8_mlConsensusLadderUnits, 2);
  assert.equal(stamp.v8_mlConsensusUnits, 3);
  assert.equal(stamp.v8_unitsPreMlConsensus, 5);
  assert.deepEqual(mlConsensusStamp(null), {});
});

test('the stamp moved when the action, the reason, or the count moved', () => {
  const out = run({ positions: stack(2), units: 5, ladderUnits: 2 });
  const stamp = mlConsensusStamp(out);
  assert.equal(mlConsensusStampMoved(stamp, out), false);
  assert.equal(mlConsensusStampMoved({}, out), true);
  assert.equal(mlConsensusStampMoved({ ...stamp, v8_mlConsensusMargin: 1 }, out), true);
  assert.equal(mlConsensusStampMoved({ ...stamp, v8_mlConsensusAction: 'PASS' }, out), true);
  assert.equal(mlConsensusStampMoved({ ...stamp, v8_mlConsensusReason: 'under_four_left' }, out), true);
  assert.equal(mlConsensusStampMoved(stamp, { action: 'EXEMPT' }), false);
});
