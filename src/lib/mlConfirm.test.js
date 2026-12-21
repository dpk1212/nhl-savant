import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ML_CONFIRM_FROM,
  ML_CONFIRM_MUTED_BY,
  ML_CONFIRM_STAMP_FIELDS,
  applyMlConfirm,
  isMlConfirmLive,
  mlConfirmMuted,
  mlConfirmStamp,
  mlConfirmTier,
} from './mlConfirm.js';
import { mlConfirmSideCount, mlSkillSideCount } from './trustedList.js';

const DAY = ML_CONFIRM_FROM;

/** `trusted`: wallet ids on the moneyline list. `skilled`: `{ id: ['NHL', ...] }`. */
function listOf({ trusted = [], skilled = {} } = {}) {
  const index = new Map();
  const blank = () => ({
    trusted: false, standing: null, score: null, n: 20, sports: [], played: [], record: null, bySport: {},
    skill: [], skillReads: {},
  });
  for (const id of trusted) index.set(`ML|${id}`, { ...blank(), trusted: true, standing: 0.9 });
  for (const [id, sports] of Object.entries(skilled)) {
    const info = index.get(`ML|${id}`) || blank();
    info.skill = sports;
    index.set(`ML|${id}`, info);
  }
  return index;
}

function pos(id, side, invested = 100, marketType = 'ML', sport = 'NHL') {
  return { walletShort: id, side, invested, marketType, sport };
}

/** A list that is ready: one trusted wallet and one sport read that are on no card. */
const READY = { trusted: ['zzzzzz'], skilled: { yyyyyy: ['NFL'] } };

function ready({ trusted = [], skilled = {} } = {}) {
  return listOf({ trusted: [...READY.trusted, ...trusted], skilled: { ...READY.skilled, ...skilled } });
}

function run(over = {}) {
  return applyMlConfirm({
    units: 2, pickDate: DAY, sport: 'NHL', market: 'ML', side: 'home', ...over,
  });
}

test('live on moneylines from the first date', () => {
  assert.equal(isMlConfirmLive(DAY, 'ML'), true);
  assert.equal(isMlConfirmLive('2026-12-21', 'ML'), false);
  assert.equal(isMlConfirmLive(DAY, 'SPREAD'), false);
  assert.equal(isMlConfirmLive(DAY, 'TOTAL'), false);
});

test('a moneyline with nothing for it and a ladder stake under 3.5u goes to 0', () => {
  const out = run({ list: ready(), positions: [pos('qqqqqq', 'home')] });
  assert.equal(out.action, 'CANCEL');
  assert.equal(out.applied, true);
  assert.equal(out.reason, 'plain');
  assert.equal(out.tier, 'PLAIN');
  assert.equal(out.units, 0);
  assert.equal(out.unitsPre, 2);
  assert.equal(mlConfirmMuted(out), true);
});

test('a trusted lead of 2 confirms and the stake stays', () => {
  const list = ready({ trusted: ['aaaaaa', 'bbbbbb', 'cccccc'] });
  const two = run({ list, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'home')] });
  assert.equal(two.action, 'PASS');
  assert.equal(two.reason, 'confirmed');
  assert.equal(two.tier, 'CONFIRMED');
  assert.equal(two.units, 2);
  assert.equal(two.lead, 2);
  const one = run({ list, positions: [pos('aaaaaa', 'home')] });
  assert.equal(one.action, 'CANCEL');
  assert.equal(one.lead, 1);
  const net = run({ list, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'home'), pos('cccccc', 'away')] });
  assert.equal(net.action, 'CANCEL');
  assert.equal(net.lead, 1);
});

test('a trusted wallet needs no record in the sport', () => {
  const list = ready({ trusted: ['aaaaaa', 'bbbbbb'] });
  const out = run({
    list, sport: 'CBB', positions: [pos('aaaaaa', 'home', 100, 'ML', 'CBB'), pos('bbbbbb', 'home', 100, 'ML', 'CBB')],
  });
  assert.equal(out.tier, 'CONFIRMED');
});

test('more skilled wallets for than against confirms', () => {
  const list = ready({ skilled: { aaaaaa: ['NHL'], bbbbbb: ['NHL'], cccccc: ['NHL'] } });
  const ahead = run({ list, positions: [pos('aaaaaa', 'home')] });
  assert.equal(ahead.tier, 'CONFIRMED');
  assert.equal(ahead.units, 2);
  const level = run({ list, positions: [pos('aaaaaa', 'home'), pos('cccccc', 'away')] });
  assert.equal(level.tier, 'PLAIN');
  assert.equal(level.action, 'CANCEL');
  const twoOne = run({ list, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'home'), pos('cccccc', 'away')] });
  assert.equal(twoOne.tier, 'CONFIRMED');
});

test('a sport read in another sport does not count', () => {
  const list = ready({ skilled: { aaaaaa: ['NBA'] } });
  const out = run({ list, positions: [pos('aaaaaa', 'home')] });
  assert.equal(out.tier, 'PLAIN');
  assert.equal(out.action, 'CANCEL');
});

test('a FOR with an AGAINST is not confirmed', () => {
  // Trusted lead of 2, and a skilled wallet against with none for.
  const list = ready({ trusted: ['aaaaaa', 'bbbbbb'], skilled: { cccccc: ['NHL'] } });
  const out = run({ list, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'home'), pos('cccccc', 'away')] });
  assert.equal(out.tier, 'PLAIN');
  assert.equal(out.action, 'CANCEL');
  // Skilled ahead, and the trusted lead under 0.
  const other = ready({ trusted: ['dddddd'], skilled: { aaaaaa: ['NHL'] } });
  const out2 = run({ list: other, positions: [pos('aaaaaa', 'home'), pos('dddddd', 'away')] });
  assert.equal(out2.tier, 'PLAIN');
  assert.equal(out2.action, 'CANCEL');
});

test('an AGAINST and no FOR is opposed and goes to 0', () => {
  const list = ready({ trusted: ['aaaaaa'] });
  const out = run({ list, positions: [pos('aaaaaa', 'away')] });
  assert.equal(out.tier, 'OPPOSED');
  assert.equal(out.action, 'CANCEL');
  assert.equal(out.reason, 'opposed');
  assert.equal(out.lead, -1);
});

test('a wallet on both sides counts on neither', () => {
  const list = ready({ trusted: ['aaaaaa', 'bbbbbb'], skilled: { aaaaaa: ['NHL'] } });
  const positions = [pos('aaaaaa', 'home', 900), pos('aaaaaa', 'away', 10), pos('bbbbbb', 'home')];
  const count = mlConfirmSideCount({ side: 'home', positions, sport: 'NHL', list });
  assert.deepEqual(count.trustedFor, ['bbbbbb']);
  assert.deepEqual(count.skillFor, []);
  assert.deepEqual(count.both, ['aaaaaa']);
  assert.equal(count.lead, 1);
  // The skill rule counts that wallet on its larger ticket.
  assert.deepEqual(mlSkillSideCount({ side: 'home', positions, sport: 'NHL', list }).for, ['aaaaaa']);
  assert.equal(run({ list, positions }).action, 'CANCEL');
});

test('spread and total rows, and a draw, are not counted', () => {
  const list = ready({ trusted: ['aaaaaa', 'bbbbbb', 'cccccc'] });
  const positions = [
    pos('aaaaaa', 'home'),
    pos('bbbbbb', 'home', 100, 'SPREAD'),
    pos('cccccc', 'draw', 100, 'ML', 'SOC'),
  ];
  const count = mlConfirmSideCount({ side: 'home', positions, sport: 'NHL', list });
  assert.deepEqual(count.trustedFor, ['aaaaaa']);
  assert.deepEqual(count.trustedAgainst, []);
});

test('the NBA is read and left', () => {
  const out = run({ list: ready(), sport: 'NBA', positions: [pos('qqqqqq', 'home', 100, 'ML', 'NBA')] });
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'plain_sport_left');
  assert.equal(out.tier, 'PLAIN');
  assert.equal(out.units, 2);
});

test('a ladder stake of 3.5u or more stays', () => {
  const list = ready();
  const positions = [pos('qqqqqq', 'home')];
  assert.equal(run({ list, positions, units: 3 }).action, 'CANCEL');
  const kept = run({ list, positions, units: 3.5 });
  assert.equal(kept.action, 'PASS');
  assert.equal(kept.reason, 'plain_ladder_stake');
  assert.equal(kept.units, 3.5);
  assert.equal(run({ list, positions, units: 5 }).units, 5);
});

test('the ladder stake is the stake before the skill rule', () => {
  const list = ready();
  const positions = [pos('qqqqqq', 'home')];
  // The skill rule capped a 4u ladder stake at 1u: the 1u stays.
  const capped = run({ list, positions, units: 1, ladderUnits: 4 });
  assert.equal(capped.action, 'PASS');
  assert.equal(capped.units, 1);
  // The skill rule added a unit to a 3u ladder stake: the 4u goes.
  const added = run({ list, positions, units: 4, ladderUnits: 3 });
  assert.equal(added.action, 'CANCEL');
  assert.equal(added.units, 0);
  assert.equal(added.unitsPre, 4);
  assert.equal(added.ladderUnits, 3);
});

test('manual stake and an operator kill stay', () => {
  const list = ready();
  const positions = [pos('qqqqqq', 'home')];
  const manual = run({ list, positions, manual: true });
  assert.equal(manual.action, 'PASS');
  assert.equal(manual.reason, 'plain_manual_stake');
  assert.equal(manual.units, 2);
  const killed = run({ list, positions, killed: true });
  assert.equal(killed.action, 'PASS');
  assert.equal(killed.reason, 'plain_operator_kill');
});

test('a side with no stake is stamped and not cancelled', () => {
  const out = run({ list: ready(), positions: [pos('qqqqqq', 'home')], units: 0 });
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'plain_no_stake');
  assert.equal(out.applied, false);
});

test('it never raises a stake', () => {
  const list = ready({ trusted: ['aaaaaa', 'bbbbbb'] });
  const positions = [pos('aaaaaa', 'home'), pos('bbbbbb', 'home')];
  for (const units of [0, 0.5, 1, 2, 3, 4, 5]) {
    assert.equal(run({ list, positions, units }).units, units);
  }
});

test('a list that did not build, or has no sport read, moves nothing', () => {
  const positions = [pos('qqqqqq', 'home')];
  const none = run({ list: new Map(), positions });
  assert.equal(none.action, 'EXEMPT');
  assert.equal(none.reason, 'no_list');
  assert.equal(none.units, 2);
  const noSkill = run({ list: listOf({ trusted: ['zzzzzz'] }), positions });
  assert.equal(noSkill.action, 'EXEMPT');
  const noTrusted = run({ list: listOf({ skilled: { yyyyyy: ['NFL'] } }), positions });
  assert.equal(noTrusted.action, 'EXEMPT');
  assert.deepEqual(mlConfirmStamp(none), {});
});

test('before the first date, spreads, totals, and a draw are not read', () => {
  const list = ready();
  const positions = [pos('qqqqqq', 'home')];
  assert.equal(run({ list, positions, pickDate: '2026-12-21' }).action, 'EXEMPT');
  assert.equal(run({ list, positions, market: 'SPREAD' }).action, 'EXEMPT');
  assert.equal(run({ list, positions, market: 'TOTAL', side: 'over' }).action, 'EXEMPT');
  assert.equal(run({ list, positions, sport: 'SOC', side: 'draw' }).action, 'EXEMPT');
});

test('the off switch stamps and moves nothing', () => {
  const prev = process.env.ML_CONFIRM_STAKES;
  process.env.ML_CONFIRM_STAKES = '0';
  try {
    const out = run({ list: ready(), positions: [pos('qqqqqq', 'home')] });
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'plain_stamp_only');
    assert.equal(out.shadow, true);
    assert.equal(out.units, 2);
    assert.equal(mlConfirmMuted(out), false);
  } finally {
    if (prev == null) delete process.env.ML_CONFIRM_STAKES;
    else process.env.ML_CONFIRM_STAKES = prev;
  }
});

test('the first date can be moved by env for a dry run', () => {
  const prev = process.env.ML_CONFIRM_FROM;
  process.env.ML_CONFIRM_FROM = '2026-12-01';
  try {
    assert.equal(isMlConfirmLive('2026-12-05', 'ML'), true);
  } finally {
    if (prev == null) delete process.env.ML_CONFIRM_FROM;
    else process.env.ML_CONFIRM_FROM = prev;
  }
  assert.equal(isMlConfirmLive('2026-12-05', 'ML'), false);
});

test('tiers', () => {
  const c = (lead, f, a) => mlConfirmTier({ lead, skillFor: Array(f).fill('x'), skillAgainst: Array(a).fill('y') });
  assert.equal(c(2, 0, 0), 'CONFIRMED');
  assert.equal(c(0, 1, 0), 'CONFIRMED');
  assert.equal(c(1, 0, 0), 'PLAIN');
  assert.equal(c(0, 0, 0), 'PLAIN');
  assert.equal(c(0, 1, 1), 'PLAIN');
  assert.equal(c(2, 0, 1), 'PLAIN');
  assert.equal(c(-1, 1, 0), 'PLAIN');
  assert.equal(c(-1, 0, 0), 'OPPOSED');
  assert.equal(c(0, 0, 1), 'OPPOSED');
  assert.equal(c(1, 0, 1), 'OPPOSED');
  assert.equal(c(-1, 2, 3), 'OPPOSED');
});

test('the stamp carries the counts and what the rule did', () => {
  const list = ready({ trusted: ['aaaaaa'], skilled: { cccccc: ['NHL'] } });
  const out = run({ list, positions: [pos('aaaaaa', 'home'), pos('cccccc', 'away')], units: 4, ladderUnits: 3 });
  const stamp = mlConfirmStamp(out);
  assert.deepEqual(Object.keys(stamp).sort(), [...ML_CONFIRM_STAMP_FIELDS].sort());
  assert.equal(stamp.v8_mlConfirmAction, 'CANCEL');
  assert.equal(stamp.v8_mlConfirmReason, 'opposed');
  assert.equal(stamp.v8_mlConfirmTier, 'OPPOSED');
  assert.deepEqual(stamp.v8_mlConfirmTrustedFor, ['aaaaaa']);
  assert.deepEqual(stamp.v8_mlConfirmSkillAgainst, ['cccccc']);
  assert.equal(stamp.v8_mlConfirmLead, 1);
  assert.equal(stamp.v8_mlConfirmLadderUnits, 3);
  assert.equal(stamp.v8_mlConfirmUnits, 0);
  assert.equal(stamp.v8_unitsPreMlConfirm, 4);
  assert.equal(ML_CONFIRM_MUTED_BY, 'ml-unconfirmed');
});
