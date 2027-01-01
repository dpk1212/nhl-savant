import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ML_AGREE_FROM,
  ML_AGREE_STAMP_FIELDS,
  applyMlAgree,
  isMlAgreeLive,
  mlAgreeFirstSeen,
  mlAgreeMs,
  mlAgreePressUnits,
  mlAgreePressed,
  mlAgreeRead,
  mlAgreeStamp,
  mlAgreeStampMoved,
  mlAgreeTape,
} from './mlAgree.js';

// The five add-on sizing rules record only by default from 2027-01-01.
// These tests exercise the rules switched on.
process.env.ML_WALLET_COUNT_STAKES = '1';
process.env.ML_AGREE_STAKES = '1';
process.env.ML_STAR_STAKES = '1';
process.env.ML_SORT_STAKES = '1';
process.env.ST_SORT_STAKES = '1';

const DAY = ML_AGREE_FROM;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
/** The start of the game. Every time below is written as minutes before it. */
const START = Date.parse('2026-12-28T23:00:00Z');
const before = (mins) => START - mins * MIN;

/**
 * `trusted`: wallet ids on the moneyline list, up in the NHL there, so
 * they count toward "two or more". `elsewhere`: trusted on the list but
 * with no NHL record, so the confirmation counts them and the wallet
 * count does not. `skilled`: `{ id: ['NHL', ...] }`.
 */
function listOf({ trusted = [], elsewhere = [], skilled = {} } = {}) {
  const index = new Map();
  const blank = () => ({
    trusted: false, standing: null, score: null, n: 20, sports: [], played: [], record: null, bySport: {},
    skill: [], skillReads: {},
  });
  for (const id of trusted) {
    index.set(`ML|${id}`, {
      ...blank(), trusted: true, standing: 0.9, sports: ['NHL'], played: ['NHL'],
    });
  }
  for (const id of elsewhere) {
    index.set(`ML|${id}`, {
      ...blank(), trusted: true, standing: 0.9, sports: ['NBA'], played: ['NBA'],
    });
  }
  for (const [id, sports] of Object.entries(skilled)) {
    const info = index.get(`ML|${id}`) || blank();
    info.skill = sports;
    index.set(`ML|${id}`, info);
  }
  return index;
}

/** A list that is ready, with three trusted wallets to put on cards and two trusted in another sport only. */
const LIST = listOf({
  trusted: ['zzzzzz', 'aaaaaa', 'bbbbbb', 'cccccc'],
  elsewhere: ['dddddd', 'eeeeee'],
  skilled: { yyyyyy: ['NFL'] },
});

function pos(id, side, seenMinsBefore, marketType = 'ML') {
  return {
    walletShort: id, side, invested: 100, marketType, sport: 'NHL',
    firstSeen: seenMinsBefore == null ? null : new Date(before(seenMinsBefore)).toISOString(),
  };
}

/**
 * A tape from `[minutes before the start, home no-vig %]` prints. The
 * prices are American odds with no vig, so the no-vig read gives the
 * number back.
 */
function tapeOf(prints) {
  const american = (p) => (p >= 0.5 ? -Math.round((100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p));
  return {
    history: prints.map(([mins, home]) => ({
      t: Math.floor(before(mins) / 1000),
      home: american(home / 100),
      away: american(1 - home / 100),
      fairBook: 'pinnacle',
    })),
  };
}

function run(over = {}) {
  return applyMlAgree({
    units: 2, pickDate: DAY, sport: 'NHL', market: 'ML', side: 'home', list: LIST,
    commenceMs: START, nowMs: before(20), ...over,
  });
}

/** Two trusted wallets on the home side: two or more, and CONFIRMED. */
const TWO_EARLY = [pos('aaaaaa', 'home', 300), pos('bbbbbb', 'home', 300)];
/** Home up 1 point in the 30 minutes after the entry at 300, flat after. */
const ENTRY_UP = [[400, 55], [290, 56]];
/** Home up 1.5 points inside the last 3h15. */
const LINE_UP = [[400, 55], [100, 56.5]];

test('live on five-sport moneylines from the first date', () => {
  assert.equal(isMlAgreeLive(DAY, 'ML', 'NBA'), true);
  assert.equal(isMlAgreeLive(DAY, 'ML', 'NCAAB'), true);
  assert.equal(isMlAgreeLive('2026-12-27', 'ML', 'NBA'), false);
  assert.equal(isMlAgreeLive(DAY, 'SPREAD', 'NBA'), false);
  assert.equal(isMlAgreeLive(DAY, 'TOTAL', 'NBA'), false);
  assert.equal(isMlAgreeLive(DAY, 'ML', 'ATP'), false);
  assert.equal(isMlAgreeLive(DAY, 'ML', 'SOC'), false);
  assert.equal(run({ sport: 'ATP' }).action, 'EXEMPT');
  assert.equal(run({ market: 'SPREAD' }).action, 'EXEMPT');
  assert.equal(run({ side: 'draw' }).action, 'EXEMPT');
});

test('times read from seconds, milliseconds, ISO strings, dates, and Firestore timestamps', () => {
  const ms = 1798038438000;
  assert.equal(mlAgreeMs(ms), ms);
  assert.equal(mlAgreeMs(ms / 1000), ms);
  assert.equal(mlAgreeMs(new Date(ms).toISOString()), ms);
  assert.equal(mlAgreeMs(new Date(ms)), ms);
  assert.equal(mlAgreeMs({ toMillis: () => ms }), ms);
  assert.equal(mlAgreeMs({ _seconds: ms / 1000 }), ms);
  assert.equal(mlAgreeMs(null), null);
  assert.equal(mlAgreeMs('not a time'), null);
});

test('the tape is no-vig points in time order and skips a print with a missing price', () => {
  const tape = mlAgreeTape({
    history: [
      { t: 200, away: 100, home: -100 },
      { t: 100, away: 150, home: -170 },
      { t: 150, away: null, home: -170 },
    ],
  });
  assert.equal(tape.length, 2);
  assert.equal(tape[0].t, 100000);
  assert.equal(tape[1].home, 50);
  assert.ok(Math.abs(tape[0].home + tape[0].away - 100) < 1e-9);
  assert.deepEqual(mlAgreeTape(null), []);
});

test('entry and line together press a two-plus moneyline 1u', () => {
  const out = run({ positions: TWO_EARLY, pinnGame: tapeOf([[400, 55], [290, 56], [100, 57.5]]) });
  assert.equal(out.tier, 'CONFIRMED');
  assert.equal(out.count, 2);
  assert.equal(out.entry, 1);
  assert.equal(out.late, 0);
  assert.equal(out.line, 1);
  assert.equal(out.score, 2);
  assert.equal(out.action, 'PRESS');
  assert.equal(out.applied, true);
  assert.equal(out.units, 3);
  assert.equal(out.unitsPre, 2);
  assert.equal(out.entryN, 2);
  assert.equal(mlAgreePressed(out), true);
});

test('a trusted wallet arriving in the last hour is the late read', () => {
  const positions = [...TWO_EARLY, pos('cccccc', 'home', 40)];
  const out = run({ positions, pinnGame: tapeOf(LINE_UP) });
  assert.equal(out.late, 1);
  assert.deepEqual(out.lateFor, ['cccccc']);
  assert.equal(out.line, 1);
  assert.equal(out.entry, 0);
  assert.equal(out.action, 'PRESS');
  // Not yet seen at an earlier scan.
  const earlier = run({ positions, pinnGame: tapeOf(LINE_UP), nowMs: before(50) });
  assert.equal(earlier.late, 0);
  assert.equal(earlier.action, 'PASS');
  assert.equal(earlier.reason, 'below');
});

test('the late window is from 60 to 15 minutes before the start', () => {
  const read = (mins) => mlAgreeRead({
    side: 'home', tape: [], seenFor: new Map([['aaaaaa', before(mins)]]), seenAgainst: new Map(),
    commenceMs: START, nowMs: before(10),
  }).late;
  assert.equal(read(61), 0);
  assert.equal(read(60), 0);
  assert.equal(read(59), 1);
  assert.equal(read(15), 1);
  assert.equal(read(14), 0);
});

test('a late trusted wallet on the other side is −1, and one on each side is 0', () => {
  const against = run({
    positions: [...TWO_EARLY, pos('cccccc', 'away', 40)],
    pinnGame: tapeOf([[400, 55], [290, 56], [100, 57.5]]),
  });
  assert.equal(against.late, -1);
  assert.deepEqual(against.lateAgainst, ['cccccc']);
  assert.equal(against.score, 1);
  assert.equal(against.action, 'PASS');
  const both = mlAgreeRead({
    side: 'home', tape: [],
    seenFor: new Map([['aaaaaa', before(30)]]), seenAgainst: new Map([['cccccc', before(30)]]),
    commenceMs: START, nowMs: before(20),
  });
  assert.equal(both.late, 0);
});

test('an entry under 30 minutes old is not read', () => {
  const positions = [pos('aaaaaa', 'home', 45), pos('bbbbbb', 'home', 45)];
  const tape = tapeOf([[400, 55], [40, 57]]);
  const young = run({ positions, pinnGame: tape, nowMs: before(20) });
  assert.equal(young.entryN, 0);
  assert.equal(young.entryMove, null);
  assert.equal(young.entry, 0);
  const old = run({ positions, pinnGame: tape, nowMs: before(15) });
  assert.equal(old.entryN, 2);
  assert.equal(old.entry, 1);
});

test('the entry read is the average over the trusted wallets on the side', () => {
  const positions = [pos('aaaaaa', 'home', 300), pos('bbbbbb', 'home', 200)];
  // +1.0 after the first entry, −0.6 after the second: +0.2 on average.
  const out = run({ positions, pinnGame: tapeOf([[400, 55], [290, 56], [190, 55.4]]) });
  assert.equal(out.entryN, 2);
  assert.ok(Math.abs(out.entryMove - 0.2) < 0.05);
  assert.equal(out.entry, 0);
});

test('an entry with no print before it is not read', () => {
  const out = run({ positions: TWO_EARLY, pinnGame: tapeOf([[290, 56], [100, 57.5]]) });
  assert.equal(out.entryN, 0);
  assert.equal(out.entry, 0);
});

test('the entry and the line against the side read −1', () => {
  const out = run({ positions: TWO_EARLY, pinnGame: tapeOf([[400, 55], [290, 54.5], [100, 53]]) });
  assert.equal(out.entry, -1);
  assert.equal(out.line, -1);
  assert.equal(out.score, -2);
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'below');
  assert.equal(out.units, 2);
});

test('the line is read from 3h15 before the start, and a move before that does not count', () => {
  const early = run({ positions: TWO_EARLY, pinnGame: tapeOf([[400, 55], [200, 57]]) });
  assert.equal(early.lineMove, 0);
  assert.equal(early.line, 0);
  const inside = run({ positions: TWO_EARLY, pinnGame: tapeOf([[400, 55], [190, 57]]) });
  assert.equal(inside.line, 1);
  // A scan before the window opens has no line read.
  const tooSoon = run({ positions: TWO_EARLY, pinnGame: tapeOf([[400, 55], [190, 57]]), nowMs: before(200) });
  assert.equal(tooSoon.lineMove, null);
  assert.equal(tooSoon.line, 0);
});

test('the away side reads the same tape the other way', () => {
  const positions = [pos('aaaaaa', 'away', 300), pos('bbbbbb', 'away', 300)];
  const out = run({ side: 'away', positions, pinnGame: tapeOf([[400, 55], [290, 54], [100, 52.5]]) });
  assert.equal(out.tier, 'CONFIRMED');
  assert.equal(out.entry, 1);
  assert.equal(out.line, 1);
  assert.equal(out.action, 'PRESS');
});

test('a score of +2 with one trusted wallet on the side stays', () => {
  const out = run({
    positions: [pos('aaaaaa', 'home', 300)],
    pinnGame: tapeOf([[400, 55], [290, 56], [100, 57.5]]),
  });
  assert.equal(out.count, 1);
  assert.equal(out.score, 2);
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'agree_under_two');
  assert.equal(out.units, 2);
  assert.equal(out.unitsRule, 2);
});

test('a confirmed moneyline whose trusted wallets do not count in the sport stays', () => {
  // Trusted on the list, so the confirmation and the reads follow them, but
  // with no record in this sport the wallet count is 0.
  const out = run({
    positions: [pos('dddddd', 'home', 300), pos('eeeeee', 'home', 300)],
    pinnGame: tapeOf([[400, 55], [290, 56], [100, 57.5]]),
  });
  assert.equal(out.tier, 'CONFIRMED');
  assert.equal(out.count, 0);
  assert.equal(out.score, 2);
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'agree_under_two');
  assert.equal(out.units, 2);
});

test('a score of +1 on a two-plus moneyline stays', () => {
  const out = run({ positions: TWO_EARLY, pinnGame: tapeOf(LINE_UP) });
  assert.equal(out.count, 2);
  assert.equal(out.score, 1);
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'below');
});

test('the press is 1u more, at most 5u', () => {
  const at = (units) => run({ units, positions: TWO_EARLY, pinnGame: tapeOf([[400, 55], [290, 56], [100, 57.5]]) });
  assert.equal(at(1).units, 2);
  assert.equal(at(1.5).units, 2.5);
  assert.equal(at(2).units, 3);
  assert.equal(at(2.5).units, 3.5);
  assert.equal(at(3).units, 4);
  assert.equal(at(4).units, 5);
  assert.equal(at(4.5).units, 5);
  const max = at(5);
  assert.equal(max.units, 5);
  assert.equal(max.action, 'PASS');
  assert.equal(max.reason, 'agree_at_max');
});

test('the press is held under the dog cap and never lowers a stake', () => {
  const at = (units, odds) => run({
    units, odds, positions: TWO_EARLY, pinnGame: tapeOf([[400, 55], [290, 56], [100, 57.5]]),
  });
  // Favorites and dogs through +120 are not capped.
  assert.equal(at(3, -150).units, 4);
  assert.equal(at(3, 120).units, 4);
  assert.equal(at(3, null).units, 4);
  // +121 to +150: 2.5u at most.
  assert.equal(at(2, 130).units, 2.5);
  const held = at(2.5, 143);
  assert.equal(held.units, 2.5);
  assert.equal(held.action, 'PASS');
  assert.equal(held.reason, 'agree_dog_cap');
  assert.equal(held.unitsRule, 2.5);
  // +151 to +199: 1.5u at most. A stake already over the cap stays.
  assert.equal(at(1, 160).units, 1.5);
  const over = at(3, 160);
  assert.equal(over.units, 3);
  assert.equal(over.reason, 'agree_dog_cap');
  // +200: 1u at most. Longer does not press.
  assert.equal(at(1, 200).units, 1);
  assert.equal(at(1, 250).units, 1);
  assert.equal(mlAgreePressUnits(0, -150), 0);
  assert.equal(mlAgreePressUnits(5, -150), 5);
  assert.equal(mlAgreePressUnits(4.5, -150), 5);
});

test('it does not open a side: a 0 stays 0', () => {
  const out = run({ units: 0, positions: TWO_EARLY, pinnGame: tapeOf([[400, 55], [290, 56], [100, 57.5]]) });
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'agree_no_stake');
  assert.equal(out.units, 0);
});

test('manual stake and an operator kill stay', () => {
  const tape = tapeOf([[400, 55], [290, 56], [100, 57.5]]);
  const manual = run({ positions: TWO_EARLY, pinnGame: tape, manual: true });
  assert.equal(manual.action, 'PASS');
  assert.equal(manual.reason, 'agree_manual_stake');
  assert.equal(manual.units, 2);
  assert.equal(manual.unitsRule, 3);
  const killed = run({ positions: TWO_EARLY, pinnGame: tape, killed: true });
  assert.equal(killed.action, 'PASS');
  assert.equal(killed.reason, 'agree_operator_kill');
  assert.equal(killed.units, 2);
});

test('the off switch stamps the reads and moves no stake', () => {
  process.env.ML_AGREE_STAKES = '0';
  try {
    const out = run({ positions: TWO_EARLY, pinnGame: tapeOf([[400, 55], [290, 56], [100, 57.5]]) });
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'agree_stamp_only');
    assert.equal(out.shadow, true);
    assert.equal(out.units, 2);
    assert.equal(out.unitsRule, 3);
    assert.equal(mlAgreeStamp(out).v8_mlAgreeScore, 2);
  } finally {
    process.env.ML_AGREE_STAKES = '1';
  }
});

test('no list, no sport read, or no start time moves nothing', () => {
  const tape = tapeOf([[400, 55], [290, 56], [100, 57.5]]);
  assert.equal(run({ positions: TWO_EARLY, pinnGame: tape, list: new Map() }).action, 'EXEMPT');
  assert.equal(run({ positions: TWO_EARLY, pinnGame: tape, list: listOf({ trusted: ['aaaaaa', 'bbbbbb'] }) }).action, 'EXEMPT');
  const noStart = run({ positions: TWO_EARLY, pinnGame: tape, commenceMs: null });
  assert.equal(noStart.action, 'EXEMPT');
  assert.equal(noStart.reason, 'no_start');
  assert.deepEqual(mlAgreeStamp(noStart), {});
});

test('no tape is no read, and no read is not a press', () => {
  const out = run({ positions: [...TWO_EARLY, pos('cccccc', 'home', 40)], pinnGame: null });
  assert.equal(out.entry, 0);
  assert.equal(out.line, 0);
  assert.equal(out.late, 1);
  assert.equal(out.action, 'PASS');
});

test('a wallet on both sides, a spread row, and a row with no first-seen time are not read', () => {
  const positions = [
    ...TWO_EARLY,
    pos('cccccc', 'home', 40), pos('cccccc', 'away', 40),
    pos('zzzzzz', 'home', 40, 'SPREAD'),
  ];
  const out = run({ positions, pinnGame: tapeOf(LINE_UP) });
  assert.equal(out.late, 0);
  const seen = mlAgreeFirstSeen({
    wallets: ['aaaaaa', 'bbbbbb'], side: 'home',
    positions: [pos('aaaaaa', 'home', 300), pos('aaaaaa', 'home', 500), pos('bbbbbb', 'home', null)],
  });
  assert.equal(seen.get('aaaaaa'), before(500));
  assert.equal(seen.has('bbbbbb'), false);
});

test('a wallet seen after the freeze is not late and its entry is not read', () => {
  const read = mlAgreeRead({
    side: 'home', tape: mlAgreeTape(tapeOf(ENTRY_UP)),
    seenFor: new Map([['aaaaaa', before(5)]]), seenAgainst: new Map(),
    commenceMs: START, nowMs: START + HOUR,
  });
  assert.equal(read.late, 0);
  assert.equal(read.entryN, 0);
});

test('the stamp carries the reads, and moves only when a read, the tier, or the action moves', () => {
  const out = run({ positions: TWO_EARLY, pinnGame: tapeOf([[400, 55], [290, 56], [100, 57.5]]) });
  const stamp = mlAgreeStamp(out);
  assert.deepEqual(Object.keys(stamp).sort(), [...ML_AGREE_STAMP_FIELDS].sort());
  assert.equal(stamp.v8_mlAgreeAction, 'PRESS');
  assert.equal(stamp.v8_mlAgreeScore, 2);
  // American odds are whole numbers, so the tape is within a few hundredths.
  assert.ok(Math.abs(stamp.v8_mlAgreeEntryMove - 1) < 0.05);
  // The line is read from 3h15 out, when the tape was already at 56.
  assert.ok(Math.abs(stamp.v8_mlAgreeLineMove - 1.5) < 0.05);
  assert.equal(stamp.v8_mlAgreeEntryMove, Math.round(stamp.v8_mlAgreeEntryMove * 100) / 100);
  assert.equal(stamp.v8_mlAgreeFor, 2);
  assert.equal(stamp.v8_mlAgreeUnits, 3);
  assert.equal(stamp.v8_unitsPreMlAgree, 2);
  assert.equal(mlAgreeStampMoved(stamp, out), false);
  assert.equal(mlAgreeStampMoved({}, out), true);
  assert.equal(mlAgreeStampMoved({ ...stamp, v8_mlAgreeLine: 0 }, out), true);
  assert.equal(mlAgreeStampMoved({ ...stamp, v8_mlAgreeEntryMove: 1.3 }, out), false);
});

test('stakes are off by default: the rule records and moves nothing', async () => {
  const mod = await import('./mlAgree.js');
  assert.equal(mod.ML_AGREE_STAKES_DEFAULT, false);
  const prev = process.env.ML_AGREE_STAKES;
  delete process.env.ML_AGREE_STAKES;
  try {
    assert.equal(mod.mlAgreeStakes(), false);
    process.env.ML_AGREE_STAKES = '1';
    assert.equal(mod.mlAgreeStakes(), true);
  } finally {
    process.env.ML_AGREE_STAKES = prev;
  }
});
