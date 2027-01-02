import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ML_STAR_NET_REOPEN_DEFAULT,
  ML_STAR_NET_REOPEN_FROM,
  ML_STAR_NET_RESCUE_DEFAULT,
  ML_STAR_NET_RESCUE_FROM,
  ML_STAR_NET_RESCUE_MIN,
  ML_STAR_NET_RESCUE_SPORTS,
  ML_STAR_NET_RESCUE_UNITS,
  ML_STAR_STAKES_DEFAULT,
  ML_STAR_STAMP_FIELDS,
  applyMlStar,
  isMlStarNetReopenLive,
  isMlStarNetRescueLive,
  mlStarNetReopen,
  mlStarNetRescue,
  mlStarNetRescueUnits,
  mlStarRescued,
  mlStarStamp,
} from './mlStar.js';
import { applyMlConsensus } from './mlConsensus.js';
import { mlConfirmWouldCancel } from './mlConfirm.js';

// The star + net rescue is the one live move of the star rule while its
// stakes are off. These tests run with the defaults: ML_STAR_STAKES unset.
delete process.env.ML_STAR_STAKES;
delete process.env.ML_STAR_NET_RESCUE;
delete process.env.ML_STAR_NET_RESCUE_FROM;
delete process.env.ML_STAR_NET_REOPEN;
delete process.env.ML_STAR_NET_REOPEN_FROM;
delete process.env.ML_CONFIRM_STAKES;

const DAY = ML_STAR_NET_RESCUE_FROM;

/**
 * A moneyline list. `trusted` are `{ id: ['NBA', ...] }`, the sports a
 * trusted wallet counts in. `levels` are `{ id: { NBA: 2.6 } }`, the star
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

function pos(id, side, invested = 100, sport = 'NBA') {
  return { walletShort: id, side, invested, marketType: 'ML', sport };
}

function withEnv(vars, fn) {
  const prev = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v == null) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v == null) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

/**
 * `star11` is a star that is not trusted. `tr1111` to `tr4444` are
 * trusted in the NBA; `tr5555` is trusted in another sport only.
 * `starag` is a star. `lowlvl` has a level under the bar.
 */
const LIST = listOf({
  trusted: {
    tr1111: ['NBA'], tr2222: ['NBA'], tr3333: ['NBA'], tr4444: ['NBA'], tr5555: ['CBB'],
    tr6666: ['NBA'], tr7777: ['NBA'], tr8888: ['NBA'],
  },
  levels: {
    star11: { NBA: 2.6, NHL: 2.4, CBB: 2.8 },
    starag: { NBA: 3.1 },
    lowlvl: { NBA: 1.4 },
    tr1111: { NBA: 2.2 },
  },
});

function run(over = {}) {
  return applyMlStar({
    units: 0, ladderUnits: 0, pickDate: DAY, sport: 'NBA', market: 'ML', side: 'home', odds: -130, list: LIST, ...over,
  });
}

/** A star on the side and one trusted wallet for it: net +1. */
const STAR_NET_1 = [pos('star11', 'home'), pos('tr2222', 'home')];

test('the constants are the ones Dale set', () => {
  assert.equal(ML_STAR_NET_RESCUE_FROM, '2027-01-01');
  assert.equal(ML_STAR_NET_RESCUE_DEFAULT, true);
  assert.equal(ML_STAR_NET_RESCUE_MIN, 1);
  assert.equal(ML_STAR_NET_RESCUE_UNITS, 2);
  assert.deepEqual([...ML_STAR_NET_RESCUE_SPORTS], ['NHL', 'NBA', 'NFL', 'CFB', 'CS2']);
  assert.equal(ML_STAR_STAKES_DEFAULT, false);
  assert.equal(mlStarNetRescue(), true);
  assert.equal(isMlStarNetRescueLive(DAY), true);
  assert.equal(isMlStarNetRescueLive('2026-12-31'), false);
  assert.ok(ML_STAR_STAMP_FIELDS.includes('v8_mlStarNet'));
});

test('a star on the side and trusted wallets net for it: a card at 0 is 2u', () => {
  const out = run({ positions: STAR_NET_1 });
  assert.equal(out.action, 'RESCUE');
  assert.equal(out.reason, 'star_net');
  assert.equal(out.applied, true);
  assert.equal(out.units, 2);
  assert.equal(out.unitsPre, 0);
  assert.equal(out.cls, 'STRONG');
  assert.equal(out.net, 1);
  assert.equal(mlStarRescued(out), true);
  // More trusted wallets for it does not make it bigger.
  const four = run({
    positions: [pos('star11', 'home'), pos('tr2222', 'home'), pos('tr3333', 'home'), pos('tr4444', 'home'), pos('tr6666', 'home')],
  });
  assert.equal(four.action, 'RESCUE');
  assert.equal(four.units, 2);
  assert.equal(four.net, 4);
  // The star can be the trusted wallet itself.
  const own = run({ positions: [pos('tr1111', 'home')] });
  assert.equal(own.action, 'RESCUE');
  assert.equal(own.net, 1);
});

test('trusted wallets level or against: not rescued (the Jan 1 Bruins card)', () => {
  const level = run({ positions: [pos('star11', 'home'), pos('tr2222', 'home'), pos('tr3333', 'away')] });
  assert.notEqual(level.action, 'RESCUE');
  assert.equal(level.units, 0);
  assert.equal(level.net, 0);
  const bruins = run({
    positions: [
      pos('star11', 'home'), pos('lowlvl', 'home'), pos('tr2222', 'home'),
      pos('tr3333', 'away'), pos('tr4444', 'away'), pos('tr6666', 'away'), pos('tr7777', 'away'),
      pos('tr8888', 'away'), pos('tr5555', 'away'), pos('tr1111', 'away'),
    ],
  });
  assert.notEqual(bruins.action, 'RESCUE');
  assert.equal(bruins.applied, false);
  assert.equal(bruins.units, 0);
  assert.equal(bruins.net, -6);
  const none = run({ positions: [pos('star11', 'home')] });
  assert.notEqual(none.action, 'RESCUE');
  assert.equal(none.net, 0);
  // The record-only rule still stamps what the old rescue would have done.
  assert.equal(none.reason, 'strong_stamp_only');
  assert.equal(none.shadow, true);
});

test('trusted wallets net for it and no star: not rescued', () => {
  const out = run({ positions: [pos('tr2222', 'home'), pos('tr3333', 'home'), pos('lowlvl', 'home')] });
  assert.notEqual(out.action, 'RESCUE');
  assert.equal(out.units, 0);
  assert.equal(out.net, 2);
});

test('a star against holds it', () => {
  const out = run({ positions: [...STAR_NET_1, pos('starag', 'away')] });
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'star_net_star_against');
  assert.equal(out.units, 0);
});

test('only a card the ladder left at 0', () => {
  const cut = run({ positions: STAR_NET_1, ladderUnits: 2 });
  assert.equal(cut.action, 'PASS');
  assert.equal(cut.reason, 'star_net_ladder_cut');
  assert.equal(cut.units, 0);
  const unknown = run({ positions: STAR_NET_1, ladderUnits: null });
  assert.equal(unknown.action, 'PASS');
  assert.equal(unknown.reason, 'star_net_no_ladder');
  assert.equal(unknown.units, 0);
});

test('a staked card is not read by the rescue', () => {
  for (const units of [1, 2, 3, 4]) {
    const out = run({ positions: STAR_NET_1, units });
    assert.notEqual(out.action, 'RESCUE');
    assert.equal(out.applied, false);
    assert.equal(out.units, units);
  }
});

test('the dog cap and the price band', () => {
  assert.equal(mlStarNetRescueUnits(-150), 2);
  assert.equal(mlStarNetRescueUnits(120), 2);
  assert.equal(mlStarNetRescueUnits(140), 2);
  assert.equal(mlStarNetRescueUnits(175), 1.5);
  assert.equal(mlStarNetRescueUnits(200), 1);
  assert.equal(mlStarNetRescueUnits(250), 0);
  assert.equal(run({ positions: STAR_NET_1, odds: 175 }).units, 1.5);
  assert.equal(run({ positions: STAR_NET_1, odds: 200 }).units, 1);
  assert.equal(run({ positions: STAR_NET_1, odds: -425 }).units, 2);
  for (const odds of [-426, -900, 201, 553]) {
    const out = run({ positions: STAR_NET_1, odds });
    assert.equal(out.action, 'PASS', `odds ${odds}`);
    assert.equal(out.reason, 'star_net_price_out', `odds ${odds}`);
    assert.equal(out.units, 0);
  }
  const none = run({ positions: STAR_NET_1, odds: null });
  assert.equal(none.reason, 'star_net_no_price');
  assert.equal(none.units, 0);
});

test('the guards of the old rescue hold: pick against, off the board, a new card, manual, kill', () => {
  const against = run({ positions: STAR_NET_1, opponentUnits: 1 });
  assert.equal(against.reason, 'star_net_pick_against');
  assert.equal(against.units, 0);
  const off = run({ positions: STAR_NET_1, shipping: false });
  assert.equal(off.reason, 'star_net_off_board');
  assert.equal(off.units, 0);
  const created = run({ positions: STAR_NET_1, created: true });
  assert.equal(created.reason, 'star_net_new_card');
  assert.equal(created.units, 0);
  assert.equal(created.unitsRule, 2);
  const manual = run({ positions: STAR_NET_1, manual: true });
  assert.equal(manual.reason, 'star_net_manual_stake');
  assert.equal(manual.units, 0);
  const killed = run({ positions: STAR_NET_1, killed: true });
  assert.equal(killed.reason, 'star_net_operator_kill');
  assert.equal(killed.units, 0);
});

test('the net has no sport filter, and a wallet that is not trusted does not count', () => {
  // tr5555 is trusted in CBB only: it still counts on an NBA card.
  const other = run({ positions: [pos('star11', 'home'), pos('tr5555', 'home')] });
  assert.equal(other.action, 'RESCUE');
  assert.equal(other.net, 1);
  // ...and it counts against too.
  const against = run({ positions: [pos('star11', 'home'), pos('tr2222', 'home'), pos('tr5555', 'away')] });
  assert.notEqual(against.action, 'RESCUE');
  assert.equal(against.net, 0);
  // Wallets that are not on the list as trusted move nothing.
  const crowd = run({ positions: [pos('star11', 'home'), pos('lowlvl', 'home'), pos('nobody', 'home'), pos('nobod2', 'home')] });
  assert.notEqual(crowd.action, 'RESCUE');
  assert.equal(crowd.net, 0);
});

test('five sports: NHL, NBA, NFL, CFB, CS2. CBB is left to the record-only rule', () => {
  const nhl = run({ sport: 'NHL', positions: [pos('star11', 'home', 100, 'NHL'), pos('tr2222', 'home', 100, 'NHL')] });
  assert.equal(nhl.action, 'RESCUE');
  assert.equal(nhl.units, 2);
  const cbb = run({ sport: 'CBB', positions: [pos('star11', 'home', 100, 'CBB'), pos('tr2222', 'home', 100, 'CBB')] });
  assert.notEqual(cbb.action, 'RESCUE');
  assert.equal(cbb.units, 0);
  assert.equal(cbb.reason, 'strong_stamp_only');
});

test('the switch: off stamps what it would do and opens nothing', () => {
  withEnv({ ML_STAR_NET_RESCUE: '0' }, () => {
    const out = run({ positions: STAR_NET_1 });
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'star_net_stamp_only');
    assert.equal(out.shadow, true);
    assert.equal(out.units, 0);
    assert.equal(out.unitsRule, 2);
  });
  assert.equal(run({ positions: STAR_NET_1 }).action, 'RESCUE');
});

test('not read before its first date, or while the full star rule is on', () => {
  withEnv({ ML_STAR_NET_RESCUE_FROM: '2027-02-01' }, () => {
    const out = run({ positions: STAR_NET_1 });
    assert.notEqual(out.action, 'RESCUE');
    assert.equal(out.reason, 'strong_stamp_only');
  });
  withEnv({ ML_STAR_STAKES: '1' }, () => {
    assert.equal(isMlStarNetRescueLive(DAY), false);
    // The old 3u rescue covers the card, and it needs at most one trusted wallet on the side.
    const out = run({ positions: STAR_NET_1 });
    assert.equal(out.action, 'RESCUE');
    assert.equal(out.reason, 'strong');
    assert.equal(out.units, 3);
  });
});

test('two or more trusted wallets on a card at 0 is read too', () => {
  const out = run({ positions: [pos('star11', 'home'), pos('tr2222', 'home'), pos('tr3333', 'home')] });
  assert.equal(out.trusted, 2);
  assert.equal(out.action, 'RESCUE');
  assert.equal(out.units, 2);
});

test('the stamp carries the net', () => {
  const stamp = mlStarStamp(run({ positions: STAR_NET_1 }));
  assert.equal(stamp.v8_mlStarAction, 'RESCUE');
  assert.equal(stamp.v8_mlStarReason, 'star_net');
  assert.equal(stamp.v8_mlStarNet, 1);
  assert.equal(stamp.v8_mlStarUnits, 2);
  assert.equal(stamp.v8_unitsPreMlStar, 0);
  for (const key of Object.keys(stamp)) assert.ok(ML_STAR_STAMP_FIELDS.includes(key), key);
});

test('the consensus tier leaves a card this rescue opened at its size', () => {
  const list = listOf({ trusted: { c1: [], c2: [], c3: [], c4: [], c5: [] } });
  const positions = ['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => pos(id, 'home'));
  const base = {
    units: 2, ladderUnits: 0, pickDate: DAY, sport: 'NBA', market: 'ML', side: 'home', positions, odds: -150, list,
  };
  const up = applyMlConsensus(base);
  assert.equal(up.action, 'UP');
  assert.equal(up.units, 4);
  const left = applyMlConsensus({ ...base, rescued: true });
  assert.equal(left.action, 'PASS');
  assert.equal(left.reason, 'four_plus_rescue_left');
  assert.equal(left.units, 2);
  assert.equal(left.applied, false);
});

// ─── Board-cut reopen, from 2027-01-02 ─────────────────────────────────
// The rescue also reads a card the ladder staked and the board score
// muted to 0. Same star, same net, same 2u.

const REOPEN_DAY = ML_STAR_NET_REOPEN_FROM;

/** A 3u ladder stake the board score muted this scan. */
function cut(over = {}) {
  return run({ positions: STAR_NET_1, ladderUnits: 3, boardCut: true, pickDate: REOPEN_DAY, ...over });
}

test('the reopen constants are the ones Dale set', () => {
  assert.equal(ML_STAR_NET_REOPEN_FROM, '2027-01-02');
  assert.equal(ML_STAR_NET_REOPEN_DEFAULT, true);
  assert.equal(mlStarNetReopen(), true);
  assert.equal(isMlStarNetReopenLive('2027-01-02'), true);
  assert.equal(isMlStarNetReopenLive('2027-01-01'), false);
});

test('a ladder stake the board score muted, a star and the net for it: 2u, not the ladder stake', () => {
  const out = cut();
  assert.equal(out.action, 'RESCUE');
  assert.equal(out.reason, 'star_net_board_cut');
  assert.equal(out.applied, true);
  assert.equal(out.units, 2);
  assert.equal(out.unitsPre, 0);
  assert.equal(out.net, 1);
  assert.equal(mlStarRescued(out), true);
  // Whatever the ladder had on it.
  for (const ladderUnits of [1, 2.5, 4, 5]) assert.equal(cut({ ladderUnits }).units, 2, `ladder ${ladderUnits}`);
  // The Jan 2 Blue Jackets card: NHL, -132, one star, two trusted for, none against.
  const cbj = cut({
    sport: 'NHL', odds: -132,
    positions: [pos('star11', 'home', 100, 'NHL'), pos('tr2222', 'home', 100, 'NHL'), pos('tr3333', 'home', 100, 'NHL')],
  });
  assert.equal(cbj.action, 'RESCUE');
  assert.equal(cbj.units, 2);
  assert.equal(cbj.net, 2);
  // A card the ladder left at 0 is still the plain rescue.
  assert.equal(run({ positions: STAR_NET_1, pickDate: REOPEN_DAY }).reason, 'star_net');
});

test('a ladder stake another step took to 0 stays there', () => {
  const other = cut({ boardCut: false });
  assert.equal(other.action, 'PASS');
  assert.equal(other.reason, 'star_net_ladder_cut');
  assert.equal(other.units, 0);
  // Not before its first date.
  const early = cut({ pickDate: '2027-01-01' });
  assert.equal(early.reason, 'star_net_ladder_cut');
  assert.equal(early.units, 0);
  // An unknown ladder stake is not read.
  assert.equal(cut({ ladderUnits: null }).reason, 'star_net_no_ladder');
});

test('the reopen needs the same star and the same net', () => {
  const noNet = cut({ positions: [pos('star11', 'home'), pos('tr2222', 'home'), pos('tr3333', 'away')] });
  assert.notEqual(noNet.action, 'RESCUE');
  assert.equal(noNet.units, 0);
  const against = cut({ positions: [pos('star11', 'home'), pos('tr2222', 'away'), pos('tr3333', 'away')] });
  assert.notEqual(against.action, 'RESCUE');
  assert.equal(against.units, 0);
  const noStar = cut({ positions: [pos('tr2222', 'home'), pos('tr3333', 'home'), pos('lowlvl', 'home')] });
  assert.notEqual(noStar.action, 'RESCUE');
  assert.equal(noStar.units, 0);
  const starAgainst = cut({ positions: [...STAR_NET_1, pos('starag', 'away')] });
  assert.equal(starAgainst.reason, 'star_net_star_against');
  assert.equal(starAgainst.units, 0);
  const cbb = cut({ sport: 'CBB', positions: [pos('star11', 'home', 100, 'CBB'), pos('tr2222', 'home', 100, 'CBB')] });
  assert.notEqual(cbb.action, 'RESCUE');
  assert.equal(cbb.units, 0);
});

test('the reopen keeps every guard and the dog cap', () => {
  assert.equal(cut({ odds: 175 }).units, 1.5);
  assert.equal(cut({ odds: 250 }).reason, 'star_net_price_out');
  assert.equal(cut({ odds: -500 }).reason, 'star_net_price_out');
  assert.equal(cut({ odds: null }).reason, 'star_net_no_price');
  for (const [over, reason] of [
    [{ opponentUnits: 2 }, 'star_net_pick_against'],
    [{ shipping: false }, 'star_net_off_board'],
    [{ created: true }, 'star_net_new_card'],
    [{ manual: true }, 'star_net_manual_stake'],
    [{ killed: true }, 'star_net_operator_kill'],
  ]) {
    const out = cut(over);
    assert.equal(out.action, 'PASS', reason);
    assert.equal(out.reason, reason);
    assert.equal(out.units, 0, reason);
    assert.equal(out.applied, false, reason);
  }
  // A card that still holds a stake is not read by the rescue at all.
  const staked = cut({ units: 3 });
  assert.notEqual(staked.action, 'RESCUE');
  assert.equal(staked.units, 3);
});

test('the reopen switch: off stamps what it would do, and the rescue switch covers both', () => {
  withEnv({ ML_STAR_NET_REOPEN: '0' }, () => {
    const out = cut();
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'star_net_board_cut_stamp_only');
    assert.equal(out.shadow, true);
    assert.equal(out.units, 0);
    assert.equal(out.unitsRule, 2);
    // The plain rescue is not touched by it.
    assert.equal(run({ positions: STAR_NET_1, pickDate: REOPEN_DAY }).action, 'RESCUE');
  });
  withEnv({ ML_STAR_NET_RESCUE: '0' }, () => {
    const out = cut();
    assert.equal(out.action, 'PASS');
    assert.equal(out.reason, 'star_net_stamp_only');
    assert.equal(out.units, 0);
  });
  withEnv({ ML_STAR_NET_REOPEN_FROM: '2027-02-01' }, () => {
    assert.equal(cut().reason, 'star_net_ladder_cut');
  });
  withEnv({ ML_STAR_STAKES: '1' }, () => {
    assert.equal(isMlStarNetReopenLive(REOPEN_DAY), false);
  });
  assert.equal(cut().action, 'RESCUE');
});

test('the reopen stamp and the consensus tier', () => {
  const stamp = mlStarStamp(cut());
  assert.equal(stamp.v8_mlStarAction, 'RESCUE');
  assert.equal(stamp.v8_mlStarReason, 'star_net_board_cut');
  assert.equal(stamp.v8_mlStarUnits, 2);
  assert.equal(stamp.v8_unitsPreMlStar, 0);
  for (const key of Object.keys(stamp)) assert.ok(ML_STAR_STAMP_FIELDS.includes(key), key);
  // Four more trusted wallets for than against: the consensus tier leaves the reopened card at 2u.
  const list = listOf({ trusted: { c1: [], c2: [], c3: [], c4: [], c5: [] } });
  const positions = ['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => pos(id, 'home'));
  const left = applyMlConsensus({
    units: 2, ladderUnits: 3, pickDate: REOPEN_DAY, sport: 'NBA', market: 'ML', side: 'home', positions, odds: -150, list,
    rescued: true,
  });
  assert.equal(left.action, 'PASS');
  assert.equal(left.units, 2);
});

test('the caller holds back a card the confirmation would cancel at a stake', () => {
  assert.equal(mlConfirmWouldCancel({ action: 'CANCEL', reason: 'plain' }), true);
  assert.equal(mlConfirmWouldCancel({ action: 'PASS', reason: 'plain_no_stake' }), true);
  assert.equal(mlConfirmWouldCancel({ action: 'PASS', reason: 'opposed_no_stake' }), true);
  assert.equal(mlConfirmWouldCancel({ action: 'PASS', reason: 'confirmed' }), false);
  assert.equal(mlConfirmWouldCancel({ action: 'PASS', reason: 'plain_sport_left' }), false);
  assert.equal(mlConfirmWouldCancel({ action: 'PASS', reason: 'plain_ladder_stake' }), false);
  assert.equal(mlConfirmWouldCancel({ action: 'EXEMPT', reason: 'no_list' }), false);
  assert.equal(mlConfirmWouldCancel(null), false);
  withEnv({ ML_CONFIRM_STAKES: '0' }, () => {
    assert.equal(mlConfirmWouldCancel({ action: 'PASS', reason: 'plain_no_stake' }), false);
  });
});
