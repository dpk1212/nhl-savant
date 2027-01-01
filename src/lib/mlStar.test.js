import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ML_STAR_BAR,
  ML_STAR_BOOST_MAX,
  ML_STAR_FROM,
  ML_STAR_HOLD_MUTED_BY,
  ML_STAR_MUTED_BY,
  ML_STAR_RESCUED_BY,
  ML_STAR_RESCUE_UNITS,
  ML_STAR_STAKE_TIER,
  ML_STAR_STAMP_FIELDS,
  ML_STAR_TWO_PLUS_MAX,
  ML_STAR_TWO_PLUS_UNITS,
  applyMlStar,
  isMlStarLive,
  mlStarBoosted,
  mlStarBoostUnits,
  mlStarCancelled,
  mlStarRescued,
  mlStarRescueUnits,
  mlStarStamp,
  mlStarStampMoved,
  mlStarTwoPlusUnits,
} from './mlStar.js';
import {
  ML_STAR_LIST_FROM,
  ML_STAR_MIN_BETS,
  buildTrustedList,
  hydrateTrustedList,
  isMlStarListLive,
  mlStarLevel,
  mlStarReady,
  mlStarSideLevels,
  mlStarSizes,
  serializeTrustedList,
  setTrustedList,
} from './trustedList.js';

// The five add-on sizing rules record only by default from 2027-01-01.
// These tests exercise the rules switched on.
process.env.ML_WALLET_COUNT_STAKES = '1';
process.env.ML_AGREE_STAKES = '1';
process.env.ML_STAR_STAKES = '1';
process.env.ML_SORT_STAKES = '1';
process.env.ST_SORT_STAKES = '1';

const DAY = ML_STAR_FROM;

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
  return applyMlStar({
    units: 0, pickDate: DAY, sport: 'CBB', market: 'ML', side: 'home', odds: -130, ...over,
  });
}

/** One trusted wallet (`tttttt`), and stars that are not on the list. */
const LIST = listOf({
  trusted: { tttttt: ['CBB', 'NBA'], uuuuuu: ['CBB'], wwwwww: ['CBB'], ssssss: ['CBB'] },
  levels: {
    aaaaaa: { CBB: 2.6 },
    bbbbbb: { CBB: 3.4 },
    cccccc: { CBB: 1.9 },
    tttttt: { CBB: 0.8 },
    wwwwww: { CBB: -0.6 },
    ssssss: { CBB: 2.2 },
    nnnnnn: { NBA: 2.9 },
  },
});

test('the constants are the ones Dale set', () => {
  assert.equal(ML_STAR_BAR, 2);
  assert.equal(ML_STAR_RESCUE_UNITS, 3);
  assert.equal(ML_STAR_BOOST_MAX, 3);
  assert.equal(ML_STAR_MIN_BETS, 30);
  assert.equal(ML_STAR_FROM, '2026-12-28');
  assert.equal(ML_STAR_LIST_FROM, '2026-12-28');
  assert.equal(ML_STAR_STAKE_TIER, 'V13-ML');
  assert.notEqual(ML_STAR_MUTED_BY, ML_STAR_HOLD_MUTED_BY);
  assert.equal(typeof ML_STAR_RESCUED_BY, 'string');
});

test('live from its first day, on moneylines only', () => {
  assert.equal(isMlStarLive('2026-12-27', 'ML'), false);
  assert.equal(isMlStarLive(DAY, 'ML'), true);
  assert.equal(isMlStarLive(DAY, 'SPREAD'), false);
  assert.equal(isMlStarListLive('2026-12-27'), false);
  assert.equal(isMlStarListLive(DAY), true);
  assert.equal(run({ list: LIST, pickDate: '2026-12-27', positions: [pos('aaaaaa', 'home')] }).action, 'EXEMPT');
  assert.equal(run({ list: LIST, market: 'SPREAD', positions: [pos('aaaaaa', 'home')] }).action, 'EXEMPT');
  assert.equal(run({ list: LIST, side: 'over', positions: [pos('aaaaaa', 'home')] }).action, 'EXEMPT');
});

test('a morning with no list or no levels moves nothing', () => {
  const none = run({ list: new Map(), positions: [pos('aaaaaa', 'home')] });
  assert.equal(none.action, 'EXEMPT');
  assert.equal(none.reason, 'no_list');
  const noLevels = run({ list: listOf({ trusted: { tttttt: ['CBB'] } }), positions: [pos('tttttt', 'home')] });
  assert.equal(noLevels.action, 'EXEMPT');
  assert.equal(noLevels.reason, 'no_levels');
  assert.equal(noLevels.applied, false);
  assert.deepEqual(mlStarStamp(noLevels), {});
});

test('rescue: a 0u card with a star on the side and none against is 3u', () => {
  const out = run({ list: LIST, positions: [pos('aaaaaa', 'home'), pos('zzzzzz', 'away')] });
  assert.equal(out.action, 'RESCUE');
  assert.equal(out.applied, true);
  assert.equal(out.cls, 'STRONG');
  assert.equal(out.units, 3);
  assert.equal(out.unitsPre, 0);
  assert.deepEqual(out.for, ['aaaaaa']);
  assert.equal(out.trusted, 0);
  assert.equal(mlStarRescued(out), true);
  assert.equal(mlStarBoosted(out), false);
  assert.equal(mlStarCancelled(out), false);
});

test('rescue: the star can be the one trusted wallet, or sit beside one', () => {
  const lone = run({ list: LIST, positions: [pos('ssssss', 'home')] });
  assert.equal(lone.action, 'RESCUE');
  assert.equal(lone.trusted, 1);
  assert.equal(lone.lone, 2.2);
  const beside = run({ list: LIST, positions: [pos('tttttt', 'home'), pos('bbbbbb', 'home')] });
  assert.equal(beside.action, 'RESCUE');
  assert.equal(beside.trusted, 1);
  assert.equal(beside.best, 3.4);
  assert.equal(beside.lone, 0.8);
});

test('rescue: a level under 2, or a star in another sport, is not a star', () => {
  const under = run({ list: LIST, positions: [pos('cccccc', 'home')] });
  assert.equal(under.action, 'PASS');
  assert.equal(under.reason, 'no_star');
  assert.equal(under.cls, null);
  const other = run({ list: LIST, positions: [pos('nnnnnn', 'home')] });
  assert.equal(other.reason, 'no_star');
  const nba = run({ list: LIST, sport: 'NBA', positions: [pos('nnnnnn', 'home', 100, 'ML', 'NBA')] });
  assert.equal(nba.action, 'RESCUE');
});

test('rescue: a star against holds it, and a star on both sides counts on neither', () => {
  const against = run({ list: LIST, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'away')] });
  assert.equal(against.action, 'PASS');
  assert.equal(against.reason, 'star_against');
  assert.deepEqual(against.against, ['bbbbbb']);
  const both = run({ list: LIST, positions: [pos('aaaaaa', 'home', 500), pos('aaaaaa', 'away', 50)] });
  assert.equal(both.reason, 'no_star');
  const bothAgainst = run({
    list: LIST, positions: [pos('aaaaaa', 'home'), pos('bbbbbb', 'away', 500), pos('bbbbbb', 'home', 50)],
  });
  assert.equal(bothAgainst.action, 'RESCUE');
});

test('rescue: two or more trusted wallets on the side is not this rule', () => {
  const out = run({ list: LIST, positions: [pos('tttttt', 'home'), pos('uuuuuu', 'home'), pos('aaaaaa', 'home')] });
  assert.equal(out.action, 'PASS');
  assert.equal(out.reason, 'two_plus');
  assert.equal(out.trusted, 2);
});

test('rescue: the price runs -425 through +200 and the dog cap sizes it', () => {
  const at = (odds) => run({ list: LIST, odds, positions: [pos('aaaaaa', 'home')] });
  assert.equal(at(-425).units, 3);
  assert.equal(at(-426).action, 'PASS');
  assert.equal(at(-426).reason, 'strong_price_out');
  assert.equal(at(120).units, 3);
  assert.equal(at(121).units, 2.5);
  assert.equal(at(151).units, 1.5);
  assert.equal(at(200).units, 1);
  assert.equal(at(201).action, 'PASS');
  assert.equal(at(null).reason, 'strong_no_price');
  assert.equal(at(null).units, 0);
  assert.equal(mlStarRescueUnits(-110), 3);
  assert.equal(mlStarRescueUnits(160), 1.5);
});

test('rescue: not beside a stake on the other side, not off the board, not on a new card', () => {
  const positions = [pos('aaaaaa', 'home')];
  const opp = run({ list: LIST, positions, opponentUnits: 2 });
  assert.equal(opp.action, 'PASS');
  assert.equal(opp.reason, 'strong_pick_against');
  assert.equal(opp.units, 0);
  const off = run({ list: LIST, positions, shipping: false });
  assert.equal(off.reason, 'strong_off_board');
  assert.equal(off.applied, false);
  const fresh = run({ list: LIST, positions, created: true });
  assert.equal(fresh.reason, 'strong_new_card');
  assert.equal(fresh.cls, 'STRONG');
  assert.equal(fresh.units, 0);
});

test('rescue: manual stake and an operator kill win', () => {
  const positions = [pos('aaaaaa', 'home')];
  assert.equal(run({ list: LIST, positions, manual: true }).reason, 'strong_manual_stake');
  assert.equal(run({ list: LIST, positions, killed: true }).reason, 'strong_operator_kill');
  assert.equal(run({ list: LIST, positions, killed: true }).units, 0);
});

test('boost: a staked card whose one trusted wallet is a star gets 1u more, to at most 3u', () => {
  const positions = [pos('ssssss', 'home')];
  const one = run({ list: LIST, positions, units: 1 });
  assert.equal(one.action, 'BOOST');
  assert.equal(one.cls, 'STRONG');
  assert.equal(one.units, 2);
  assert.equal(mlStarBoosted(one), true);
  assert.equal(run({ list: LIST, positions, units: 2 }).units, 3);
  assert.equal(run({ list: LIST, positions, units: 2.5 }).units, 3);
  const top = run({ list: LIST, positions, units: 3 });
  assert.equal(top.action, 'PASS');
  assert.equal(top.reason, 'strong_at_max');
  assert.equal(top.units, 3);
  assert.equal(run({ list: LIST, positions, units: 4 }).units, 4);
});

test('boost: under the dog cap, and it never lowers a stake', () => {
  const positions = [pos('ssssss', 'home')];
  assert.equal(run({ list: LIST, positions, units: 2, odds: 130 }).units, 2.5);
  const dog = run({ list: LIST, positions, units: 2, odds: 160 });
  assert.equal(dog.units, 2);
  assert.equal(dog.action, 'PASS');
  assert.equal(mlStarBoostUnits(1, 160), 1.5);
  assert.equal(mlStarBoostUnits(2, -150), 3);
  assert.equal(mlStarBoostUnits(3.5, -150), 3.5);
});

test('boost: a star beside an ordinary trusted wallet does not boost, and a star against holds it', () => {
  const beside = run({ list: LIST, units: 2, positions: [pos('tttttt', 'home'), pos('bbbbbb', 'home')] });
  assert.equal(beside.action, 'PASS');
  assert.equal(beside.cls, 'ORDINARY');
  assert.equal(beside.units, 2);
  const against = run({ list: LIST, units: 2, positions: [pos('ssssss', 'home'), pos('bbbbbb', 'away')] });
  assert.equal(against.action, 'PASS');
  assert.equal(against.reason, 'strong_star_against');
  assert.equal(against.units, 2);
});

test('ordinary: a staked one-wallet card with no star and no weak wallet is left', () => {
  const out = run({ list: LIST, units: 2, positions: [pos('tttttt', 'home')] });
  assert.equal(out.action, 'PASS');
  assert.equal(out.cls, 'ORDINARY');
  assert.equal(out.reason, 'ordinary');
  assert.equal(out.units, 2);
  const noLevel = run({ list: LIST, units: 2, positions: [pos('uuuuuu', 'home')] });
  assert.equal(noLevel.cls, 'ORDINARY');
  assert.equal(noLevel.lone, null);
  const none = run({ list: LIST, units: 1.5, positions: [pos('zzzzzz', 'home')] });
  assert.equal(none.cls, 'ORDINARY');
  assert.equal(none.units, 1.5);
});

test('weak: a staked card whose one trusted wallet is below its own prices is 0', () => {
  const out = run({ list: LIST, units: 2, positions: [pos('wwwwww', 'home')] });
  assert.equal(out.action, 'CANCEL');
  assert.equal(out.cls, 'WEAK');
  assert.equal(out.units, 0);
  assert.equal(out.unitsPre, 2);
  assert.equal(mlStarCancelled(out), true);
  assert.equal(run({ list: LIST, units: 2, positions: [pos('wwwwww', 'home')], manual: true }).units, 2);
  assert.equal(run({ list: LIST, units: 2, positions: [pos('wwwwww', 'home')], killed: true }).action, 'PASS');
  // At 0 there is nothing to cancel, and a weak wallet is not a star.
  const zero = run({ list: LIST, units: 0, positions: [pos('wwwwww', 'home')] });
  assert.equal(zero.action, 'PASS');
  assert.equal(zero.reason, 'no_star');
});

test('weak: a second trusted wallet on the side takes the card out of the rule', () => {
  const out = run({ list: LIST, units: 3, positions: [pos('wwwwww', 'home'), pos('tttttt', 'home')] });
  assert.equal(out.reason, 'two_plus');
  assert.equal(out.units, 3);
});

test('the switch off stamps what the rule would do and moves nothing', () => {
  process.env.ML_STAR_STAKES = '0';
  try {
    const rescue = run({ list: LIST, positions: [pos('aaaaaa', 'home')] });
    assert.equal(rescue.action, 'PASS');
    assert.equal(rescue.reason, 'strong_stamp_only');
    assert.equal(rescue.shadow, true);
    assert.equal(rescue.units, 0);
    assert.equal(rescue.unitsRule, 3);
    const weak = run({ list: LIST, units: 2, positions: [pos('wwwwww', 'home')] });
    assert.equal(weak.units, 2);
    assert.equal(weak.unitsRule, 0);
    const boost = run({ list: LIST, units: 2, positions: [pos('ssssss', 'home')] });
    assert.equal(boost.units, 2);
    assert.equal(boost.unitsRule, 3);
  } finally {
    process.env.ML_STAR_STAKES = '1';
  }
});

test('the stamp carries the class, the levels, and what the rule did', () => {
  const out = run({ list: LIST, positions: [pos('tttttt', 'home'), pos('bbbbbb', 'home')] });
  const stamp = mlStarStamp(out);
  assert.deepEqual(Object.keys(stamp).sort(), [...ML_STAR_STAMP_FIELDS].sort());
  assert.equal(stamp.v8_mlStarAction, 'RESCUE');
  assert.equal(stamp.v8_mlStarClass, 'STRONG');
  assert.equal(stamp.v8_mlStarTrusted, 1);
  assert.equal(stamp.v8_mlStarLone, 0.8);
  assert.equal(stamp.v8_mlStarBest, 3.4);
  assert.deepEqual(stamp.v8_mlStarFor, ['bbbbbb']);
  assert.equal(stamp.v8_mlStarUnits, 3);
  assert.equal(stamp.v8_unitsPreMlStar, 0);
  assert.equal(mlStarStampMoved({}, out), true);
  assert.equal(mlStarStampMoved(stamp, out), false);
  assert.equal(mlStarStampMoved({ ...stamp, v8_mlStarClass: null }, out), true);
});

test('the rule reads the morning list set by the cache when no list is passed', () => {
  setTrustedList(LIST);
  try {
    assert.equal(run({ positions: [pos('aaaaaa', 'home')] }).action, 'RESCUE');
  } finally {
    setTrustedList(new Map());
  }
  assert.equal(run({ positions: [pos('aaaaaa', 'home')] }).action, 'EXEMPT');
});

// ── The level on the morning list ───────────────────────────────────────

function wallet(i) {
  return `0x${'0'.repeat(34)}${String(i).padStart(6, '0')}`;
}

function dayOf(n) {
  return new Date(Date.UTC(2026, 10, 1) + n * 86400000).toISOString().slice(0, 10);
}

function bet({ w, n, result, price = 0.5, sport = 'CBB', marketType = 'ML' }) {
  return {
    wallet: wallet(w),
    walletShort: wallet(w).slice(-6),
    date: dayOf(n),
    sport,
    marketType,
    gameKey: `${sport}-${marketType}-g${n}`,
    side: 'home',
    result,
    avgPrice: price,
    invested: 500,
  };
}

/**
 * Wallet 1: 40 CBB moneylines at 50 cents, 30 wins. Wallet 2: 40, 14
 * wins. Wallet 3: 29 bets, all wins. Wallet 4: 40 CBB spreads, all wins.
 */
function levelSeason() {
  const rows = [];
  for (let n = 0; n < 40; n += 1) {
    rows.push(bet({ w: 1, n, result: n < 30 ? 'WIN' : 'LOSS' }));
    rows.push(bet({ w: 2, n, result: n < 14 ? 'WIN' : 'LOSS' }));
    if (n < 29) rows.push(bet({ w: 3, n, result: 'WIN' }));
    rows.push(bet({ w: 4, n, result: 'WIN', marketType: 'SPREAD' }));
  }
  return rows;
}

test('the level is results over own prices in luck swings, on 30 or more moneylines in the sport', () => {
  const list = buildTrustedList(levelSeason(), '2026-12-28');
  const star = mlStarLevel('000001', 'CBB', list);
  // 30 wins against 20 implied, over the root of 40 x 0.25.
  assert.ok(Math.abs(star.z - 10 / Math.sqrt(10)) < 1e-9);
  assert.equal(star.n, 40);
  const weak = mlStarLevel('000002', 'CBB', list);
  assert.ok(Math.abs(weak.z - (-6 / Math.sqrt(10))) < 1e-9);
  assert.equal(mlStarLevel('000003', 'CBB', list), null);
  assert.equal(mlStarLevel('000004', 'CBB', list), null);
  assert.equal(mlStarLevel('000001', 'NBA', list), null);
  assert.equal(mlStarLevel('000001', 'NCAAB', list).n, 40);
  assert.equal(mlStarReady(list), true);
  assert.deepEqual(mlStarSizes(list), { wallets: 2, levels: 2, over: 1 });
});

test('the level reads only bets dated before the morning, and nothing before its first morning', () => {
  const rows = levelSeason();
  assert.equal(mlStarLevel('000001', 'CBB', buildTrustedList(rows, dayOf(29))), null);
  // Nov 1 + 30 days: 30 bets dated before it.
  const early = buildTrustedList(rows, '2026-12-27');
  assert.equal(mlStarReady(early), false);
  assert.equal(mlStarLevel('000001', 'CBB', early), null);
  const thirty = buildTrustedList(rows.filter((r) => r.date < dayOf(30)), '2026-12-28');
  assert.equal(mlStarLevel('000001', 'CBB', thirty).n, 30);
});

test('the stored morning carries the levels and reads back the same', () => {
  const list = buildTrustedList(levelSeason(), '2026-12-28');
  const payload = serializeTrustedList(list, '2026-12-28');
  assert.equal(payload.stars.length, 2);
  assert.deepEqual(payload.stars[0], { market: 'ML', wallet: '000001', levels: { CBB: { z: 3.162, n: 40 } } });
  const back = hydrateTrustedList(JSON.parse(JSON.stringify(payload)));
  assert.equal(mlStarLevel('000001', 'CBB', back).z, 3.162);
  assert.equal(mlStarLevel('000002', 'CBB', back).z, -1.897);
  assert.deepEqual(serializeTrustedList(back, '2026-12-28').stars, payload.stars);
  // A morning stored before the levels has none, and the rule moves nothing.
  const old = hydrateTrustedList({ ...payload, stars: undefined });
  assert.equal(mlStarReady(old), false);
});

test('the side levels: home and away rows, moneylines only, both sides counts on neither', () => {
  const out = mlStarSideLevels({
    side: 'home',
    sport: 'CBB',
    list: LIST,
    positions: [
      pos('aaaaaa', 'home'),
      pos('bbbbbb', 'away'),
      pos('cccccc', 'home'),
      pos('ssssss', 'home', 100, 'SPREAD'),
      pos('wwwwww', 'home', 300),
      pos('wwwwww', 'away', 20),
      pos('nnnnnn', 'draw'),
      pos('zzzzzz', 'home'),
    ],
  });
  assert.deepEqual(out.for.map((r) => r.wallet), ['aaaaaa', 'cccccc']);
  assert.deepEqual(out.against.map((r) => r.wallet), ['bbbbbb']);
  assert.deepEqual(out.both, ['wwwwww']);
});

test('two-plus: a staked card with a star on the side is 1u up, to at most 5u, under the dog cap', () => {
  assert.equal(ML_STAR_TWO_PLUS_UNITS, 1);
  assert.equal(ML_STAR_TWO_PLUS_MAX, 5);
  const two = [pos('tttttt', 'home'), pos('uuuuuu', 'home')];
  // The star is a wallet that is not on the trusted list.
  const out = run({ list: LIST, units: 3, positions: [...two, pos('aaaaaa', 'home')] });
  assert.equal(out.action, 'BOOST');
  assert.equal(out.reason, 'two_plus_star');
  assert.equal(out.cls, 'STRONG');
  assert.equal(out.trusted, 2);
  assert.equal(out.units, 4);
  assert.equal(out.unitsPre, 3);
  assert.deepEqual(out.for, ['aaaaaa']);
  assert.equal(mlStarBoosted(out), true);
  // The star is one of the trusted wallets.
  const own = run({ list: LIST, units: 4, positions: [pos('tttttt', 'home'), pos('ssssss', 'home')] });
  assert.equal(own.action, 'BOOST');
  assert.equal(own.units, 5);
  // On top of a press that already reached 5u there is nothing to add.
  const top = run({ list: LIST, units: 5, positions: [...two, pos('aaaaaa', 'home')] });
  assert.equal(top.action, 'PASS');
  assert.equal(top.reason, 'two_plus_at_max');
  assert.equal(top.units, 5);
  assert.equal(run({ list: LIST, units: 4.5, positions: [...two, pos('aaaaaa', 'home')] }).units, 5);
  // The dog cap holds it, and it never lowers a stake.
  assert.equal(mlStarTwoPlusUnits(3, -150), 4);
  assert.equal(mlStarTwoPlusUnits(2.5, 130), 2.5);
  assert.equal(mlStarTwoPlusUnits(1.5, 160), 1.5);
  assert.equal(mlStarTwoPlusUnits(1, 130), 2);
  const dog = run({ list: LIST, units: 2.5, odds: 130, positions: [...two, pos('aaaaaa', 'home')] });
  assert.equal(dog.action, 'PASS');
  assert.equal(dog.reason, 'two_plus_at_max');
});

test('two-plus: no star, a level under 2, or a card at 0 is left as it was', () => {
  const two = [pos('tttttt', 'home'), pos('uuuuuu', 'home')];
  const none = run({ list: LIST, units: 3, positions: two });
  assert.equal(none.action, 'PASS');
  assert.equal(none.reason, 'two_plus');
  assert.equal(none.cls, null);
  assert.equal(none.units, 3);
  const near = run({ list: LIST, units: 3, positions: [...two, pos('cccccc', 'home')] });
  assert.equal(near.reason, 'two_plus');
  // A two-plus card at 0 is not rescued.
  const zero = run({ list: LIST, units: 0, positions: [...two, pos('aaaaaa', 'home')] });
  assert.equal(zero.action, 'PASS');
  assert.equal(zero.reason, 'two_plus');
  assert.equal(zero.units, 0);
  // The star is in another sport.
  const nba = run({ list: LIST, units: 3, positions: [...two, pos('nnnnnn', 'home')] });
  assert.equal(nba.reason, 'two_plus');
});

test('two-plus: a star against does not hold it, a star on both sides does not count, a weak wallet does not cancel', () => {
  const two = [pos('tttttt', 'home'), pos('uuuuuu', 'home')];
  const against = run({ list: LIST, units: 3, positions: [...two, pos('aaaaaa', 'home'), pos('bbbbbb', 'away')] });
  assert.equal(against.action, 'BOOST');
  assert.equal(against.units, 4);
  assert.deepEqual(against.against, ['bbbbbb']);
  const both = run({ list: LIST, units: 3, positions: [...two, pos('aaaaaa', 'home', 500), pos('aaaaaa', 'away', 50)] });
  assert.equal(both.reason, 'two_plus');
  const weak = run({ list: LIST, units: 3, positions: [pos('tttttt', 'home'), pos('wwwwww', 'home')] });
  assert.equal(weak.action, 'PASS');
  assert.equal(weak.units, 3);
  const weakStar = run({ list: LIST, units: 3, positions: [pos('wwwwww', 'home'), pos('ssssss', 'home')] });
  assert.equal(weakStar.action, 'BOOST');
  assert.equal(weakStar.units, 4);
});

test('two-plus: manual stake, operator kill, and the switches', () => {
  const positions = [pos('tttttt', 'home'), pos('uuuuuu', 'home'), pos('aaaaaa', 'home')];
  const manual = run({ list: LIST, units: 3, positions, manual: true });
  assert.equal(manual.action, 'PASS');
  assert.equal(manual.reason, 'two_plus_manual_stake');
  assert.equal(manual.units, 3);
  assert.equal(manual.unitsRule, 4);
  const killed = run({ list: LIST, units: 3, positions, killed: true });
  assert.equal(killed.reason, 'two_plus_operator_kill');
  assert.equal(killed.units, 3);
  // A new card takes the boost on its first scan.
  assert.equal(run({ list: LIST, units: 3, positions, created: true }).units, 4);
  process.env.ML_STAR_STAKES = '0';
  try {
    const off = run({ list: LIST, units: 3, positions });
    assert.equal(off.action, 'PASS');
    assert.equal(off.reason, 'two_plus_stamp_only');
    assert.equal(off.shadow, true);
    assert.equal(off.units, 3);
    assert.equal(off.unitsRule, 4);
  } finally {
    process.env.ML_STAR_STAKES = '1';
  }
  process.env.ML_STAR_TWO_PLUS = '0';
  try {
    const off = run({ list: LIST, units: 3, positions });
    assert.equal(off.action, 'PASS');
    assert.equal(off.reason, 'two_plus');
    assert.equal(off.units, 3);
    // The single-wallet rule is not touched by that switch.
    assert.equal(run({ list: LIST, positions: [pos('aaaaaa', 'home')] }).action, 'RESCUE');
  } finally {
    delete process.env.ML_STAR_TWO_PLUS;
  }
  const stamp = mlStarStamp(run({ list: LIST, units: 3, positions }));
  assert.equal(stamp.v8_mlStarAction, 'BOOST');
  assert.equal(stamp.v8_mlStarReason, 'two_plus_star');
  assert.equal(stamp.v8_mlStarUnits, 4);
  assert.equal(stamp.v8_unitsPreMlStar, 3);
});

test('stakes are off by default: the rule records and moves nothing', async () => {
  const mod = await import('./mlStar.js');
  assert.equal(mod.ML_STAR_STAKES_DEFAULT, false);
  const prev = process.env.ML_STAR_STAKES;
  delete process.env.ML_STAR_STAKES;
  try {
    assert.equal(mod.mlStarStakes(), false);
    process.env.ML_STAR_STAKES = '1';
    assert.equal(mod.mlStarStakes(), true);
  } finally {
    process.env.ML_STAR_STAKES = prev;
  }
});
