import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ML_SKILL_FROM,
  ML_SKILL_STAKES_DEFAULT,
  ML_SKILL_STAMP_FIELDS,
  applyMlSkillRung,
  isMlSkillLive,
  mlSkillStakes,
  mlSkillStamp,
} from './mlSkillRung.js';
import {
  ML_SKILL_BAR,
  TRUSTED_LIST_VERSION,
  buildTrustedList,
  hydrateTrustedList,
  mlSkillReady,
  mlSkillSideCount,
  mlSkillSizes,
  serializeTrustedList,
  trustedSideCount,
} from './trustedList.js';

const DAY = ML_SKILL_FROM;

// The stakes are off by default from 2026-12-27. These tests read the
// rule itself, so they run with the switch on.
process.env.ML_SKILL_STAKES = '1';

/** A list with skilled wallets: `{ id: ['NBA', ...] }`. */
function listOf(skilled, extra = {}) {
  const index = new Map();
  for (const [id, sports] of Object.entries(skilled)) {
    index.set(`ML|${id}`, {
      trusted: false, standing: null, score: null, n: 20, sports: [], played: [], record: null, bySport: {},
      skill: sports, skillReads: {},
    });
  }
  for (const [key, info] of Object.entries(extra)) index.set(key, info);
  return index;
}

function pos(id, side, invested = 100, marketType = 'ML', sport = 'NBA') {
  return { walletShort: id, side, invested, marketType, sport };
}

function run(over = {}) {
  return applyMlSkillRung({
    units: 2, pickDate: DAY, sport: 'NBA', market: 'ML', side: 'home', ...over,
  });
}

test('more skilled wallets for than against is 1u more', () => {
  const list = listOf({ aaaaaa: ['NBA'], bbbbbb: ['NBA'], cccccc: ['NBA'] });
  const out = run({ list, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'home'), pos('cccccc', 'away')] });
  assert.equal(out.action, 'ADD');
  assert.equal(out.applied, true);
  assert.equal(out.units, 3);
  assert.equal(out.unitsPre, 2);
  assert.equal(out.net, 1);
  assert.deepEqual(out.for, ['aaaaaa', 'bbbbbb']);
  assert.deepEqual(out.against, ['cccccc']);
});

test('the added unit stops at 5u', () => {
  const list = listOf({ aaaaaa: ['NBA'] });
  const positions = [pos('aaaaaa', 'home')];
  assert.equal(run({ list, positions, units: 4 }).units, 5);
  assert.equal(run({ list, positions, units: 4.5 }).units, 5);
  const top = run({ list, positions, units: 5 });
  assert.equal(top.action, 'PASS');
  assert.equal(top.reason, 'ahead_at_max');
  assert.equal(top.units, 5);
  assert.equal(run({ list, positions, units: 0.5 }).units, 1.5);
});

test('one or more against and none for is at most 1u', () => {
  const list = listOf({ aaaaaa: ['NBA'], bbbbbb: ['NBA'] });
  const out = run({ list, positions: [pos('aaaaaa', 'away'), pos('bbbbbb', 'away')], units: 3 });
  assert.equal(out.action, 'CAP');
  assert.equal(out.reason, 'unanswered');
  assert.equal(out.units, 1);
  assert.equal(out.net, -2);
  const small = run({ list, positions: [pos('aaaaaa', 'away')], units: 1 });
  assert.equal(small.action, 'PASS');
  assert.equal(small.reason, 'against_at_cap');
  assert.equal(small.units, 1);
  assert.equal(run({ list, positions: [pos('aaaaaa', 'away')], units: 0.5 }).units, 0.5);
});

test('against with a skilled wallet for stays, level stays, none stays', () => {
  const list = listOf({ aaaaaa: ['NBA'], bbbbbb: ['NBA'], cccccc: ['NBA'] });
  const level = run({ list, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'away')], units: 3 });
  assert.equal(level.action, 'PASS');
  assert.equal(level.reason, 'level');
  assert.equal(level.units, 3);
  const behind = run({ list, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'away'), pos('cccccc', 'away')], units: 3 });
  assert.equal(behind.action, 'PASS');
  assert.equal(behind.net, -1);
  assert.equal(behind.units, 3);
  const none = run({ list, positions: [pos('zzzzzz', 'home')], units: 3 });
  assert.equal(none.reason, 'none');
  assert.equal(none.units, 3);
});

test('it never opens a side or rescues a 0', () => {
  const list = listOf({ aaaaaa: ['NBA'] });
  const out = run({ list, positions: [pos('aaaaaa', 'home')], units: 0 });
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'ahead_no_stake');
  assert.equal(out.units, 0);
  assert.equal(out.applied, false);
});

test('manual stake and an operator kill stay', () => {
  const list = listOf({ aaaaaa: ['NBA'] });
  const positions = [pos('aaaaaa', 'home')];
  const manual = run({ list, positions, manual: true });
  assert.equal(manual.applied, false);
  assert.equal(manual.units, 2);
  assert.equal(manual.reason, 'ahead_manual_stake');
  const killed = run({ list, positions: [pos('aaaaaa', 'away')], units: 3, killed: true });
  assert.equal(killed.applied, false);
  assert.equal(killed.units, 3);
  assert.equal(killed.reason, 'against_operator_kill');
});

test('a wallet counts only in the sport where it is skilled', () => {
  const list = listOf({ aaaaaa: ['NHL'] });
  const nba = run({ list, positions: [pos('aaaaaa', 'home')] });
  assert.equal(nba.action, 'PASS');
  assert.equal(nba.units, 2);
  const nhl = run({ list, sport: 'NHL', positions: [pos('aaaaaa', 'home', 100, 'ML', 'NHL')] });
  assert.equal(nhl.action, 'ADD');
  const college = applyMlSkillRung({
    units: 2, pickDate: DAY, sport: 'NCAAB', market: 'ML', side: 'home',
    list: listOf({ aaaaaa: ['CBB'] }), positions: [pos('aaaaaa', 'home', 100, 'ML', 'NCAAB')],
  });
  assert.equal(college.action, 'ADD');
});

test('a wallet on both sides counts on its larger ticket, and spread rows are skipped', () => {
  const list = listOf({ aaaaaa: ['NBA'], bbbbbb: ['NBA'] });
  const count = mlSkillSideCount({
    side: 'home', sport: 'NBA', list,
    positions: [pos('aaaaaa', 'home', 50), pos('aaaaaa', 'away', 500), pos('bbbbbb', 'home', 100, 'SPREAD')],
  });
  assert.deepEqual(count.for, []);
  assert.deepEqual(count.against, ['aaaaaa']);
  assert.equal(count.net, -1);
});

test('spreads, totals, earlier dates, and a list with no sport read are exempt', () => {
  const list = listOf({ aaaaaa: ['NBA'] });
  const positions = [pos('aaaaaa', 'home')];
  assert.equal(run({ list, positions, market: 'SPREAD' }).action, 'EXEMPT');
  assert.equal(run({ list, positions, market: 'TOTAL' }).action, 'EXEMPT');
  assert.equal(run({ list, positions, pickDate: '2026-12-18' }).action, 'EXEMPT');
  assert.equal(isMlSkillLive('2026-12-18', 'ML'), false);
  assert.equal(isMlSkillLive(DAY, 'ML'), true);
  const empty = run({ list: new Map(), positions });
  assert.equal(empty.action, 'EXEMPT');
  assert.equal(empty.reason, 'no_list');
  assert.equal(empty.units, 2);
  assert.deepEqual(mlSkillStamp(empty), {});
});

test('env ML_SKILL_STAKES=0 stamps and moves nothing', () => {
  const list = listOf({ aaaaaa: ['NBA'] });
  process.env.ML_SKILL_STAKES = '0';
  try {
    const out = run({ list, positions: [pos('aaaaaa', 'home')] });
    assert.equal(out.applied, false);
    assert.equal(out.units, 2);
    assert.equal(out.unitsRule, 3);
    assert.equal(out.shadow, true);
    assert.equal(out.reason, 'ahead_stamp_only');
  } finally {
    process.env.ML_SKILL_STAKES = '1';
  }
});

test('with no env the stakes are off: the count stamps and no stake moves', () => {
  const list = listOf({ aaaaaa: ['NBA'], bbbbbb: ['NBA'] });
  delete process.env.ML_SKILL_STAKES;
  try {
    assert.equal(ML_SKILL_STAKES_DEFAULT, false);
    assert.equal(mlSkillStakes(), false);
    const add = run({ list, positions: [pos('aaaaaa', 'home')] });
    assert.equal(add.applied, false);
    assert.equal(add.action, 'PASS');
    assert.equal(add.units, 2);
    assert.equal(add.reason, 'ahead_stamp_only');
    const cap = run({ list, positions: [pos('aaaaaa', 'away'), pos('bbbbbb', 'away')], units: 3 });
    assert.equal(cap.applied, false);
    assert.equal(cap.units, 3);
    assert.equal(cap.unitsRule, 1);
    assert.equal(cap.reason, 'against_stamp_only');
    assert.equal(mlSkillStamp(add).v8_mlSkillAction, 'PASS');
  } finally {
    process.env.ML_SKILL_STAKES = '1';
  }
});

test('the stamp carries the count and both stakes', () => {
  const list = listOf({ aaaaaa: ['NBA'] });
  const stamp = mlSkillStamp(run({ list, positions: [pos('aaaaaa', 'home')] }));
  assert.deepEqual(Object.keys(stamp).sort(), [...ML_SKILL_STAMP_FIELDS].sort());
  assert.equal(stamp.v8_mlSkillAction, 'ADD');
  assert.deepEqual(stamp.v8_mlSkillFor, ['aaaaaa']);
  assert.equal(stamp.v8_mlSkillNet, 1);
  assert.equal(stamp.v8_mlSkillUnits, 3);
  assert.equal(stamp.v8_unitsPreMlSkill, 2);
});

test('a skilled wallet that is not trusted does not join the trusted count', () => {
  const list = listOf({ aaaaaa: ['NBA'] });
  const count = trustedSideCount({
    market: 'ML', side: 'home', sport: 'NBA', list, positions: [pos('aaaaaa', 'home')], wide: true,
  });
  assert.deepEqual(count.for, []);
  assert.equal(mlSkillReady(list), true);
  assert.deepEqual(mlSkillSizes(list), { wallets: 1, sports: { NBA: 1 } });
});

// ---- the sport read, built from graded rows ----

function american(p) {
  return p >= 0.5 ? Math.round((-100 * p) / (1 - p)) : Math.round((100 * (1 - p)) / p);
}

function dayOf(n) {
  return new Date(Date.UTC(2026, 9, 1) + n * 86400000).toISOString().slice(0, 10);
}

/** One graded, taped moneyline: the fair line moves `lead` toward the wallet after first sight. */
function row(wallet, n, sport, lead, won = n % 2 === 0) {
  return {
    _id: `${wallet}-${sport}-${n}`,
    wallet: `0x${'0'.repeat(34)}${wallet}`,
    walletShort: wallet,
    date: dayOf(n),
    sport,
    marketType: 'ML',
    gameKey: `${sport}-game-${n}`,
    side: 'home',
    avgPrice: 0.5,
    invested: 100,
    result: won ? 'WIN' : 'LOSS',
    ticketTapeLog: [
      { gate: 'first', hoursOut: 10, offer: american(0.5), fair: american(0.5) },
      { gate: 'h1', hoursOut: 1, offer: american(0.5), fair: american(0.5 + lead) },
    ],
  };
}

function season() {
  const rows = [];
  // A field of flat wallets so the situation average stays near 0.
  for (let w = 0; w < 30; w += 1) {
    const id = `f${String(w).padStart(5, '0')}`;
    for (let n = 0; n < 12; n += 1) rows.push(row(id, n, n % 2 ? 'NBA' : 'NHL', 0));
  }
  // Skilled in the NBA on 12 bets, flat in the NHL on 12.
  for (let n = 0; n < 12; n += 1) rows.push(row('5k111a', 20 + n, 'NBA', 0.03));
  for (let n = 0; n < 12; n += 1) rows.push(row('5k111a', 40 + n, 'NHL', 0));
  // The same move on 7 NBA bets only: under the minimum.
  for (let n = 0; n < 7; n += 1) rows.push(row('5h0r7a', 20 + n, 'NBA', 0.03));
  // Against the line in the NBA.
  for (let n = 0; n < 12; n += 1) rows.push(row('bad111', 20 + n, 'NBA', -0.03));
  return rows;
}

test('the list stores the wallets whose sport read clears the bar, one sport at a time', () => {
  const list = buildTrustedList(season(), DAY);
  const info = list.get('ML|5k111a');
  assert.deepEqual(info.skill, ['NBA']);
  assert.equal(info.skillReads.NBA.n, 12);
  assert.ok(info.skillReads.NBA.read >= ML_SKILL_BAR);
  assert.equal(list.get('ML|5h0r7a')?.skill, undefined);
  assert.equal(list.get('ML|bad111')?.skill, undefined);
  const stored = serializeTrustedList(list, DAY);
  assert.equal(stored.listVersion, TRUSTED_LIST_VERSION);
  assert.equal(stored.skills.length, 1);
  assert.equal(stored.skills[0].wallet, '5k111a');
  assert.deepEqual(stored.skills[0].skill, ['NBA']);
  const back = hydrateTrustedList(JSON.parse(JSON.stringify(stored)));
  assert.deepEqual(back.get('ML|5k111a').skill, ['NBA']);
  assert.equal(mlSkillSizes(back).wallets, 1);
  const count = mlSkillSideCount({
    side: 'home', sport: 'NBA', list: back, positions: [pos('5k111a', 'home'), pos('bad111', 'away')],
  });
  assert.deepEqual(count.for, ['5k111a']);
  assert.deepEqual(count.against, []);
});

test('a bet dated this morning or later does not enter the read, and no read before the first date', () => {
  const rows = season().filter((r) => r.walletShort !== '5k111a');
  for (let n = 0; n < 12; n += 1) rows.push({ ...row('5k111a', n, 'NBA', 0.03), date: DAY });
  assert.equal(buildTrustedList(rows, DAY).get('ML|5k111a')?.skill, undefined);
  assert.equal(serializeTrustedList(buildTrustedList(season(), '2026-12-18'), '2026-12-18').skills.length, 0);
  assert.equal(mlSkillReady(hydrateTrustedList({ rows: [], skills: undefined })), false);
});
