import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_SCORE_FROM,
  BOARD_SCORE_K,
  BOARD_SCORE_DOG_CAP,
  BOARD_SCORE_DOC_FIELDS,
  BOARD_SCORE_RESCUE_UNITS,
  BOARD_SCORE_RULE_VERSION,
  BOARD_SCORE_SPREAD_NO_RAISE_REASON,
  BOARD_SCORE_SPREAD_RAISE_DEFAULT,
  BOARD_SCORE_SPREAD_RAISE_OFF_FROM,
  applyBoardScore,
  boardGroup,
  boardHeldCard,
  boardImplied,
  boardOppositeSide,
  boardOppositeUnits,
  boardRuleGroup,
  boardScoreFrom,
  boardScoreMuted,
  boardScoreRescued,
  boardScoreStamp,
  boardSideRows,
  boardSpreadRaiseOffFrom,
  boardSpreadRaises,
  boardStampWallets,
  boardSplitLoser,
  boardStoredCard,
  boardTrustWallets,
  boardWalletScore,
  buildBoardScoreBook,
  hydrateBoardScoreBook,
  isBoardScoreLive,
  isBoardScoreSport,
  readBoardCard,
  serializeBoardScoreBook,
} from './boardScore.js';

const LIVE = BOARD_SCORE_FROM;
const row = (date, outcome, odds, wallets, extra = {}) => ({
  date, status: 'COMPLETED', superseded: false, outcome, odds, wallets, ...extra,
});
const ahead = { ready: true, score: 5, group: 'ahead', teamScore: 5, teamGroup: 'ahead', paired: false };
const level = { ready: true, score: 1, group: 'level', teamScore: 1, teamGroup: 'level', paired: false };
const behind = { ready: true, score: -2, group: 'behind', teamScore: -2, teamGroup: 'behind', paired: false };
const size = (over) => applyBoardScore({ pickDate: LIVE, sport: 'NHL', market: 'ML', units: 0, odds: -110, read: level, ...over });

test('the tested rule sizes dogs at any price', () => {
  assert.equal(BOARD_SCORE_DOG_CAP, false);
});

test('implied chance from an American price', () => {
  assert.equal(boardImplied(100), 0.5);
  assert.equal(boardImplied(-150), 0.6);
  assert.equal(boardImplied(300), 0.25);
  assert.equal(boardImplied(0), null);
  assert.equal(boardImplied(null), null);
});

test('the book reads graded wins and losses dated before the morning, once per wallet', () => {
  const rows = [
    row('2026-10-10', 'WIN', 100, ['0xAAAAAA', 'aaaaaa', 'bbbbbb']),
    row('2026-10-11', 'LOSS', -150, ['aaaaaa']),
    row('2026-10-12', 'PUSH', -110, ['aaaaaa']),
    row('2026-10-13', 'WIN', -110, ['aaaaaa'], { superseded: true }),
    row('2026-10-14', 'WIN', -110, ['aaaaaa'], { status: 'PENDING' }),
    row('2026-10-15', 'WIN', null, ['aaaaaa']),
    row('2026-10-05', 'WIN', -110, ['aaaaaa']),
    row('2026-10-20', 'WIN', -110, ['aaaaaa']),
  ];
  const book = buildBoardScoreBook(rows, '2026-10-20');
  assert.deepEqual(book.get('aaaaaa'), { sum: 50 - 60, n: 2 });
  assert.deepEqual(book.get('bbbbbb'), { sum: 50, n: 1 });
  assert.equal(boardWalletScore('0x1234AAAAAA', book), -10 / (2 + BOARD_SCORE_K));
  assert.equal(boardWalletScore('cccccc', book), null);
  assert.equal(buildBoardScoreBook(rows, null).size, 0);
});

test('the same-day side stays out and the next morning reads it', () => {
  const rows = [row('2026-10-20', 'WIN', 100, ['aaaaaa'])];
  assert.equal(buildBoardScoreBook(rows, '2026-10-20').size, 0);
  assert.equal(buildBoardScoreBook(rows, '2026-10-21').get('aaaaaa').n, 1);
});

test('a pick doc becomes one row per side, lock price before peak price', () => {
  const rows = boardSideRows({
    date: '2026-10-10',
    sides: {
      home: {
        status: 'COMPLETED', result: { outcome: 'WIN' }, lock: { odds: -120 }, peak: { odds: -105 },
        v8_trustFor: [{ wallet: 'aaaaaa', tier: 5 }, { wallet: 'bbbbbb' }],
      },
      away: { status: 'COMPLETED', result: { outcome: 'LOSS' }, peak: { odds: 110 }, superseded: true },
    },
  });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    date: '2026-10-10', status: 'COMPLETED', superseded: false, outcome: 'WIN', odds: -120, wallets: ['aaaaaa', 'bbbbbb'],
  });
  assert.equal(rows[1].odds, 110);
  assert.equal(rows[1].superseded, true);
  assert.deepEqual(boardSideRows({}), []);
  assert.ok(BOARD_SCORE_DOC_FIELDS.includes('sides.home.v8_trustFor'));
  assert.ok(BOARD_SCORE_DOC_FIELDS.includes('sides.under.lock.odds'));
});

test('the book survives the cache round trip', () => {
  const book = buildBoardScoreBook([
    row('2026-10-10', 'WIN', 100, ['aaaaaa']),
    row('2026-10-11', 'LOSS', -150, ['aaaaaa', 'bbbbbb']),
  ], '2026-10-20');
  const back = hydrateBoardScoreBook(JSON.parse(JSON.stringify(serializeBoardScoreBook(book, '2026-10-20'))));
  assert.equal(back.size, 2);
  assert.equal(boardWalletScore('aaaaaa', back), boardWalletScore('aaaaaa', book));
  assert.equal(hydrateBoardScoreBook(null).size, 0);
});

test('groups cut at -0.50 and +3.19', () => {
  assert.equal(boardGroup(-0.51), 'behind');
  assert.equal(boardGroup(-0.5), 'level');
  assert.equal(boardGroup(3.18), 'level');
  assert.equal(boardGroup(3.19), 'ahead');
  assert.equal(boardGroup(null), null);
  assert.equal(boardGroup(NaN), null);
});

test('a card reads the first six wallets it stamps, for and against', () => {
  const row = (i) => ({ wallet: `00000${i}`, tier: 4 });
  const trust = { for: [1, 2, 3, 4, 5, 6, 7, 8].map(row), ag: [row(9)] };
  assert.deepEqual(boardTrustWallets(trust), {
    for: ['000001', '000002', '000003', '000004', '000005', '000006'], ag: ['000009'],
  });
  assert.equal(boardTrustWallets(null), null);
  assert.deepEqual(boardTrustWallets({}), { for: [], ag: [] });
  assert.deepEqual(boardStampWallets({ v8_trustFor: [{ wallet: 'AAAAAA' }, { wallet: 'bbbbbb' }], v8_trustAg: null }), {
    for: ['aaaaaa', 'bbbbbb'], ag: [],
  });
  assert.deepEqual(boardStampWallets({}), { for: [], ag: [] });
  assert.equal(boardStampWallets({ superseded: true, v8_trustFor: [{ wallet: 'aaaaaa' }] }), null);
  assert.equal(boardStampWallets(null), null);
});

test('the read is best for minus best against, and the team pools the sister market', () => {
  const book = new Map([
    ['aaaaaa', { sum: 400, n: 20 }], // 10
    ['bbbbbb', { sum: 80, n: 20 }], // 2
    ['cccccc', { sum: -200, n: 20 }], // -5
    ['dddddd', { sum: 240, n: 20 }], // 6
  ]);
  const own = { for: ['bbbbbb', 'zzzzzz'], ag: ['cccccc'] };
  const solo = readBoardCard({ own, book });
  assert.equal(solo.score, 7);
  assert.equal(solo.group, 'ahead');
  assert.equal(solo.teamScore, 7);
  assert.equal(solo.paired, false);
  assert.deepEqual(solo.bestFor, { wallet: 'bbbbbb', score: 2, n: 20 });

  const withSame = readBoardCard({ own, same: { for: ['aaaaaa'], ag: [] }, book });
  assert.equal(withSame.score, 7);
  assert.equal(withSame.teamScore, 15);

  const withOther = readBoardCard({ own, other: { for: ['dddddd'], ag: ['aaaaaa'] }, book });
  assert.equal(withOther.teamScore, 10 - 6);
  assert.equal(withOther.paired, true);

  // One side unscored counts 0; neither side scored is no read.
  assert.equal(readBoardCard({ own: { for: ['zzzzzz'], ag: ['cccccc'] }, book }).score, 5);
  const none = readBoardCard({ own: { for: ['zzzzzz'], ag: [] }, book });
  assert.equal(none.score, null);
  assert.equal(none.group, null);
  assert.equal(none.ready, true);
  assert.equal(readBoardCard({ own, book: new Map() }).ready, false);
});

test('spreads read the team group, moneylines and totals their own', () => {
  const read = { group: 'behind', teamGroup: 'ahead' };
  assert.equal(boardRuleGroup('SPREAD', read), 'ahead');
  assert.equal(boardRuleGroup('ML', read), 'behind');
  assert.equal(boardRuleGroup('TOTAL', read), 'behind');
  assert.equal(boardRuleGroup('ML', null), null);
});

test('moneyline: ahead floors to 3u, level passes, behind is 0', () => {
  let p = size({ units: 1.5, read: ahead });
  assert.equal(p.action, 'FLOOR');
  assert.equal(p.units, 3);
  assert.equal(p.applied, true);
  p = size({ units: 4, read: ahead });
  assert.equal(p.action, 'PASS');
  assert.equal(p.units, 4);
  assert.equal(p.applied, false);
  p = size({ units: 2, read: level });
  assert.equal(p.action, 'PASS');
  assert.equal(p.units, 2);
  p = size({ units: 2, read: behind });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.units, 0);
  assert.equal(boardScoreMuted(p), true);
  p = size({ units: 0, read: behind });
  assert.equal(p.action, 'PASS');
  assert.equal(p.applied, false);
});

test('spread: reads the team; ahead floors, behind is 0', () => {
  const read = { ...behind, teamScore: 6, teamGroup: 'ahead' };
  let p = size({ market: 'SPREAD', units: 2, read });
  assert.equal(p.action, 'FLOOR');
  assert.equal(p.units, 3);
  p = size({ market: 'SPREAD', units: 3, read: { ...ahead, teamScore: -3, teamGroup: 'behind' } });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.reason, 'behind_mute');
  assert.equal(p.units, 0);
  assert.equal(boardScoreMuted(p), true);
  p = size({ market: 'SPREAD', units: 0.75, read: behind });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.units, 0);
  p = size({ market: 'SPREAD', units: 3, read: level });
  assert.equal(p.units, 3);
});

test('total: ahead passes, level and behind are 0', () => {
  let p = size({ market: 'TOTAL', units: 2, read: ahead });
  assert.equal(p.action, 'PASS');
  assert.equal(p.units, 2);
  p = size({ market: 'TOTAL', units: 3, read: level });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.reason, 'level_mute');
  assert.equal(p.units, 0);
  assert.equal(boardScoreMuted(p), true);
  p = size({ market: 'TOTAL', units: 0.5, read: behind });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.reason, 'behind_mute');
  assert.equal(p.units, 0);
});

test('a rescue is 2u on a moneyline and a total and 1u on a spread, on an ahead side the ladders left at 0', () => {
  assert.deepEqual({ ...BOARD_SCORE_RESCUE_UNITS }, { ML: 2, SPREAD: 1, TOTAL: 2 });
  for (const [market, units] of [['ML', 2], ['SPREAD', 1], ['TOTAL', 2]]) {
    const p = size({ market, read: ahead });
    assert.equal(p.action, 'RESCUE', market);
    assert.equal(p.units, units, market);
    assert.equal(p.rescue, true);
    assert.equal(boardScoreRescued(p), true);
  }
  assert.equal(size({ read: level }).action, 'PASS');
  assert.equal(size({ read: level }).units, 0);
});

test('a rescue skips heavy juice, no price, a pick against, and a side that cannot ship', () => {
  assert.equal(size({ read: ahead, odds: -426 }).reason, 'ahead_juice');
  assert.equal(size({ read: ahead, odds: -425 }).action, 'RESCUE');
  assert.equal(size({ read: ahead, odds: null }).reason, 'ahead_no_price');
  assert.equal(size({ read: ahead, oppositeUnits: 0.5 }).reason, 'ahead_pick_against');
  assert.equal(size({ read: ahead, canRescue: false }).reason, 'ahead_no_rescue');
  assert.equal(size({ read: ahead, canRescue: false }).units, 0);
  for (const o of [-426, null]) assert.equal(size({ read: ahead, odds: o }).units, 0);
});

test('dogs: as tested the floor and the rescue ignore the price; the house cap is one switch', () => {
  assert.equal(size({ read: ahead, odds: 260 }).units, 2);
  assert.equal(size({ read: ahead, units: 1, odds: 375 }).units, 3);
  let p = size({ read: ahead, odds: 260, dogCap: true });
  assert.equal(p.units, 0);
  assert.equal(p.reason, 'ahead_dog_cap');
  assert.equal(size({ read: ahead, odds: 200, dogCap: true }).units, 1);
  assert.equal(size({ read: ahead, odds: 160, dogCap: true }).units, 1.5);
  assert.equal(size({ read: ahead, odds: 130, dogCap: true }).units, 2);
  p = size({ read: ahead, units: 1, odds: 160, dogCap: true });
  assert.equal(p.units, 1.5);
  // The cap never shrinks the stake that arrived.
  p = size({ read: ahead, units: 2, odds: 260, dogCap: true });
  assert.equal(p.units, 2);
  assert.equal(p.action, 'PASS');
});

test('the other side counts as staked when the ladders staked it, even after this rule cut it', () => {
  assert.equal(boardOppositeUnits(null), 0);
  assert.equal(boardOppositeUnits({ units: 0, unitsPre: 2 }), 2);
  assert.equal(boardOppositeUnits({ units: 1, unitsPre: 0 }), 1);
});

test('exempt: before go-live, outside the pool, manual, killed', () => {
  assert.equal(isBoardScoreLive('2026-11-30'), false);
  assert.equal(isBoardScoreLive(LIVE), true);
  assert.equal(isBoardScoreSport('NCAAF'), true);
  assert.equal(isBoardScoreSport('CBB'), false);
  const cut = { units: 2, read: behind };
  assert.equal(size({ ...cut, pickDate: '2026-11-30' }).reason, 'not_live');
  assert.equal(size({ ...cut, sport: 'CBB' }).reason, 'not_pool');
  assert.equal(size({ ...cut, sport: 'MLB' }).reason, 'not_pool');
  assert.equal(size({ ...cut, manual: true }).reason, 'manual');
  assert.equal(size({ ...cut, killed: true }).reason, 'killed');
  assert.equal(size({ ...cut, market: 'PROP' }).reason, 'market');
  for (const over of [{ pickDate: '2026-11-30' }, { sport: 'CBB' }, { manual: true }, { killed: true }]) {
    const p = size({ ...cut, ...over });
    assert.equal(p.action, 'EXEMPT');
    assert.equal(p.units, 2);
    assert.equal(p.applied, false);
  }
  assert.equal(size({ ...cut, sport: 'NCAAF' }).action, 'MUTE');
});

test('a new card takes the cuts only: no floor and no rescue until the next scan', () => {
  let p = size({ read: ahead, created: true });
  assert.equal(p.units, 0);
  assert.equal(p.reason, 'ahead_new_card');
  p = size({ units: 1, read: ahead, created: true });
  assert.equal(p.units, 1);
  assert.equal(p.action, 'PASS');
  assert.equal(p.reason, 'ahead_new_card');
  p = size({ units: 2, read: behind, created: true });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.units, 0);
  p = size({ market: 'TOTAL', units: 3, read: level, created: true });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.units, 0);
});

test('no book: nothing new is sized and what the rule already did holds', () => {
  const noBook = { ready: false, score: null, group: null, teamScore: null, teamGroup: null };
  let p = size({ units: 2, read: noBook });
  assert.equal(p.action, 'PASS');
  assert.equal(p.reason, 'no_book');
  assert.equal(p.units, 2);
  // A cut holds.
  p = size({ units: 2, read: noBook, held: { units: 0, unitsPre: 2, unitsRule: 0, rule: 'MUTE' } });
  assert.equal(p.action, 'HOLD');
  assert.equal(p.units, 0);
  assert.equal(p.applied, true);
  assert.equal(boardScoreMuted(p), true);
  p = size({ units: 3, read: null, held: { units: 1, unitsPre: 3, unitsRule: 1, rule: 'CAP' } });
  assert.equal(p.units, 1);
  // A held cut never raises a stake.
  p = size({ units: 0.5, read: null, held: { units: 1, unitsPre: 3, unitsRule: 1, rule: 'CAP' } });
  assert.equal(p.units, 0.5);
  assert.equal(p.action, 'PASS');
  // A rescue and a floor hold too, and never shrink a stake.
  p = size({ units: 0, read: noBook, held: { units: 1, unitsPre: 0, unitsRule: 1, rule: 'RESCUE' } });
  assert.equal(p.units, 1);
  assert.equal(p.rescue, true);
  assert.equal(boardScoreRescued(p), true);
  p = size({ units: 1.5, read: noBook, held: { units: 3, unitsPre: 1.5, unitsRule: 3, rule: 'FLOOR' } });
  assert.equal(p.units, 3);
  p = size({ units: 4, read: noBook, held: { units: 3, unitsPre: 1.5, unitsRule: 3, rule: 'FLOOR' } });
  assert.equal(p.units, 4);
  assert.equal(p.action, 'PASS');
  // A card with a book but no scored wallet passes.
  p = size({ units: 2, read: { ready: true, score: null, group: null, teamScore: null, teamGroup: null } });
  assert.equal(p.reason, 'no_read');
  assert.equal(p.units, 2);
});

test('the held card reads only what this rule changed', () => {
  assert.deepEqual(
    boardHeldCard({ v8_boardApplied: true, v8_boardRule: 'MUTE', v8_boardUnits: 0, v8_boardUnitsPre: 2, v8_boardUnitsRule: 0 }),
    { units: 0, unitsPre: 2, unitsRule: 0, rule: 'MUTE' },
  );
  assert.deepEqual(
    boardHeldCard({ v8_boardApplied: true, v8_boardRule: 'RESCUE', v8_boardUnits: 1, v8_boardUnitsPre: 0, v8_boardUnitsRule: 1 }),
    { units: 1, unitsPre: 0, unitsRule: 1, rule: 'RESCUE' },
  );
  assert.equal(boardHeldCard({ v8_boardApplied: false, v8_boardRule: 'MUTE', v8_boardUnits: 0, v8_boardUnitsPre: 2 }), null);
  assert.equal(boardHeldCard({ v8_boardApplied: true, v8_boardUnits: 2, v8_boardUnitsPre: 2 }), null);
  assert.equal(boardHeldCard(null), null);
});

test('split: a ladder stake beats a rescue, then the higher team score, then the moneyline', () => {
  assert.equal(boardSplitLoser({ market: 'ML', rescue: true, team: 9 }, { rescue: false, team: 1 }), 'me');
  assert.equal(boardSplitLoser({ market: 'ML', rescue: false, team: 1 }, { rescue: true, team: 9 }), 'peer');
  assert.equal(boardSplitLoser({ market: 'ML', rescue: false, team: 4 }, { rescue: false, team: 5 }), 'me');
  assert.equal(boardSplitLoser({ market: 'SPREAD', rescue: true, team: 6 }, { rescue: true, team: 5 }), 'peer');
  assert.equal(boardSplitLoser({ market: 'ML', rescue: false, team: 5 }, { rescue: false, team: 5 }), 'peer');
  assert.equal(boardSplitLoser({ market: 'SPREAD', rescue: false, team: 5 }, { rescue: false, team: 5 }), 'me');
  assert.equal(boardSplitLoser({ market: 'ML', rescue: false, team: 9 }, { rescue: true, team: 1, manual: true }), 'me');
});

test('split guard, peer not yet sized this scan: the rule picks the one that stays', () => {
  const read = { ...level, teamScore: 2 };
  // The moneyline holds the higher team score: it stays.
  let p = size({ units: 2, read, peerOpp: { units: 2, unitsRule: 2, rescue: false, manual: false, fresh: false, team: 1 } });
  assert.equal(p.units, 2);
  // The spread on the other team holds the higher team score: the moneyline is 0.
  p = size({ units: 2, read, peerOpp: { units: 2, unitsRule: 2, rescue: false, manual: false, fresh: false, team: 3 } });
  assert.equal(p.action, 'SPLIT');
  assert.equal(p.units, 0);
  assert.equal(p.unitsRule, 2);
  assert.equal(p.reason, 'split_other_team');
  // A rescue loses to a ladder stake whatever the scores.
  p = size({ read: { ...ahead, teamScore: 9 }, peerOpp: { units: 1, unitsRule: 1, rescue: false, manual: false, fresh: false, team: -4 } });
  assert.equal(p.action, 'SPLIT');
  assert.equal(p.units, 0);
  assert.equal(p.unitsRule, 2);
  // The peer wanted nothing: no conflict.
  p = size({ units: 2, read, peerOpp: { units: 0, unitsRule: 0, rescue: false, manual: false, fresh: false, team: 9 } });
  assert.equal(p.units, 2);
  // The peer is at 0 only because it lost to us last scan, and still loses: we stay.
  p = size({ units: 2, read, peerOpp: { units: 0, unitsRule: 2, rescue: false, manual: false, fresh: false, team: 1 } });
  assert.equal(p.units, 2);
  // The peer is at 0 waiting on us, and wins: we go to 0 so it can ship next scan.
  p = size({ units: 2, read, peerOpp: { units: 0, unitsRule: 2, rescue: false, manual: false, fresh: false, team: 3 } });
  assert.equal(p.units, 0);
  // A manual stake on the other team wins.
  p = size({ units: 2, read: { ...level, teamScore: 9 }, peerOpp: { units: 1, unitsRule: 1, rescue: false, manual: true, fresh: false, team: -4 } });
  assert.equal(p.units, 0);
});

test('split guard, peer already sized this scan: never ship against a staked peer', () => {
  const read = { ...level, teamScore: 9 };
  let p = size({ market: 'SPREAD', units: 2, read, peerOpp: { units: 2, unitsRule: 2, rescue: false, manual: false, fresh: true, team: 1 } });
  assert.equal(p.action, 'SPLIT');
  assert.equal(p.reason, 'split_wait');
  assert.equal(p.units, 0);
  assert.equal(p.unitsRule, 2);
  p = size({ market: 'SPREAD', units: 2, read: { ...level, teamScore: 0 }, peerOpp: { units: 2, unitsRule: 2, rescue: false, manual: false, fresh: true, team: 1 } });
  assert.equal(p.reason, 'split_other_team');
  // The peer went to 0 this scan: we ship.
  p = size({ market: 'SPREAD', units: 2, read, peerOpp: { units: 0, unitsRule: 2, rescue: false, manual: false, fresh: true, team: 1 } });
  assert.equal(p.units, 2);
  // A card being created waits the same way.
  p = size({ units: 2, read, created: true, peerOpp: { units: 1, unitsRule: 1, rescue: true, manual: false, fresh: false, team: 1 } });
  assert.equal(p.units, 0);
  assert.equal(p.reason, 'split_wait');
});

test('a pair converges in two scans and is never staked on both teams', () => {
  // Moneyline (team 2) against a spread on the other team (team 5). Moneylines size first.
  const ml = { units: 2, unitsRule: 2, rescue: false, manual: false };
  const sp = { units: 2, unitsRule: 2, rescue: false, manual: false };
  const mlRead = { ...level, teamScore: 2 };
  const spRead = { ...level, teamScore: 5 };
  for (let scan = 0; scan < 3; scan += 1) {
    const m = size({ units: 2, read: mlRead, peerOpp: { ...sp, fresh: false, team: 5 } });
    Object.assign(ml, { units: m.units, unitsRule: m.unitsRule });
    const s = size({ market: 'SPREAD', units: 2, read: spRead, peerOpp: { ...ml, fresh: true, team: 2 } });
    Object.assign(sp, { units: s.units, unitsRule: s.unitsRule });
    assert.ok(!(ml.units > 0 && sp.units > 0));
  }
  assert.equal(ml.units, 0);
  assert.equal(sp.units, 2);
});

test('team cap: moneyline + spread on one team stop at 6u, the spread trims first', () => {
  let p = size({ market: 'SPREAD', units: 4, read: level, peerSame: { units: 4, manual: false, fresh: true } });
  assert.equal(p.action, 'TRIM');
  assert.equal(p.reason, 'team_cap');
  assert.equal(p.units, 2);
  p = size({ market: 'SPREAD', units: 2, read: level, peerSame: { units: 4, manual: false, fresh: true } });
  assert.equal(p.units, 2);
  p = size({ market: 'SPREAD', units: 2, read: level, peerSame: { units: 6, manual: false, fresh: false } });
  assert.equal(p.units, 0);
  // The floor is trimmed too.
  p = size({ market: 'SPREAD', units: 1, read: ahead, peerSame: { units: 4, manual: false, fresh: true } });
  assert.equal(p.unitsRule, 3);
  assert.equal(p.units, 2);
  // A moneyline does not trim for a spread still to be sized this scan.
  p = size({ units: 4, read: level, peerSame: { units: 4, manual: false, fresh: false } });
  assert.equal(p.units, 4);
  // It does for a manual spread, and when it is created after the spread.
  p = size({ units: 4, read: level, peerSame: { units: 4, manual: true, fresh: false } });
  assert.equal(p.units, 2);
  p = size({ units: 4, read: level, created: true, peerSame: { units: 4, manual: false, fresh: false } });
  assert.equal(p.units, 2);
  // Totals are outside the cap.
  p = size({ market: 'TOTAL', units: 4, read: ahead, peerSame: { units: 4, manual: false, fresh: true } });
  assert.equal(p.units, 4);
});

test('a stored card reads back for its pair', () => {
  assert.equal(boardStoredCard(null), null);
  assert.equal(boardStoredCard({ superseded: true, finalUnits: 2 }), null);
  assert.deepEqual(boardStoredCard({ lockStage: 'LOCKED', finalUnits: 2, health: { status: 'ACTIVE' } }), {
    units: 2, unitsPre: 2, unitsRule: 2, rescue: false, manual: false, fresh: false, team: null,
  });
  assert.equal(boardStoredCard({ lockStage: 'LOCKED', finalUnits: 2, health: { status: 'MUTED' } }).units, 0);
  assert.equal(boardStoredCard({ lockStage: 'SHADOW', finalUnits: 2 }).units, 0);
  const lost = boardStoredCard({
    lockStage: 'LOCKED', finalUnits: 0, health: { status: 'MUTED' },
    v8_boardApplied: true, v8_boardUnitsPre: 2, v8_boardUnitsRule: 2, v8_boardRule: 'PASS', v8_boardTeamScore: 1.25,
  });
  assert.deepEqual(lost, { units: 0, unitsPre: 2, unitsRule: 2, rescue: false, manual: false, fresh: false, team: 1.25 });
  // A card the rule never sized (manual, killed, outside the pool) reads as it stands.
  const exempt = boardStoredCard({
    lockStage: 'LOCKED', finalUnits: 0, health: { status: 'MUTED' },
    v8_boardApplied: false, v8_boardAction: 'EXEMPT', v8_boardUnitsPre: 3, v8_boardUnitsRule: 3,
  });
  assert.equal(exempt.unitsRule, 0);
  assert.equal(exempt.unitsPre, 0);
  const rescued = boardStoredCard({
    lockStage: 'LOCKED', finalUnits: 1, health: { status: 'ACTIVE' },
    v8_boardApplied: true, v8_boardUnitsPre: 0, v8_boardUnitsRule: 1, v8_boardRule: 'RESCUE',
  });
  assert.equal(rescued.rescue, true);
  assert.equal(rescued.unitsPre, 0);
  assert.equal(boardStoredCard({ lockStage: 'LOCKED', finalUnits: 3, manualStake: 3 }).manual, true);
  // A stake the early move mute took to 0 wants nothing: the other team's card is free.
  const earlyCut = boardStoredCard({
    lockStage: 'LOCKED', finalUnits: 0, health: { status: 'MUTED' }, v8_earlyMoveAction: 'MUTE',
    v8_boardApplied: true, v8_boardUnitsPre: 0, v8_boardUnitsRule: 1, v8_boardRule: 'RESCUE',
  });
  assert.equal(earlyCut.unitsRule, 0);
  assert.equal(earlyCut.rescue, false);
  assert.equal(earlyCut.units, 0);
});

test('stamp carries the read and the action', () => {
  const read = {
    ready: true, score: 4.126, group: 'ahead', teamScore: 6.5, teamGroup: 'ahead', paired: true,
    bestFor: { wallet: 'aaaaaa', score: 5.1, n: 30 }, bestAg: { wallet: 'bbbbbb', score: 0.97, n: 12 },
  };
  const s = boardScoreStamp(size({ market: 'SPREAD', units: 1, read }));
  assert.equal(s.v8_boardScore, 4.13);
  assert.equal(s.v8_boardTeamScore, 6.5);
  assert.equal(s.v8_boardGroup, 'ahead');
  assert.equal(s.v8_boardAction, 'FLOOR');
  assert.equal(s.v8_boardUnitsPre, 1);
  assert.equal(s.v8_boardUnits, 3);
  assert.equal(s.v8_boardApplied, true);
  assert.equal(s.v8_boardShadow, null);
  assert.equal(s.v8_boardVersion, BOARD_SCORE_RULE_VERSION);
  assert.equal(BOARD_SCORE_RULE_VERSION, 2);
  assert.deepEqual(s.v8_boardBestFor, read.bestFor);
  assert.equal(s.v8_boardPaired, true);
  const solo = boardScoreStamp(size({ units: 1, read: level }));
  assert.equal(solo.v8_boardTeamScore, 1);
  assert.equal(solo.v8_boardPaired, false);
  assert.equal(solo.v8_boardApplied, false);
  for (const v of Object.values(boardScoreStamp(null))) assert.notEqual(v, undefined);
});

test('stakes off: the read is stamped and nothing is sized', () => {
  const env = globalThis.process.env;
  const was = env.BOARD_SCORE_STAKES;
  env.BOARD_SCORE_STAKES = '0';
  try {
    const p = size({ units: 2, read: behind });
    assert.equal(p.action, 'MUTE');
    assert.equal(p.units, 2);
    assert.equal(p.applied, false);
    assert.equal(p.shadow, true);
    assert.equal(boardScoreMuted(p), false);
    const r = size({ read: ahead });
    assert.equal(r.units, 0);
    assert.equal(boardScoreRescued(r), false);
    assert.equal(boardScoreStamp(r).v8_boardShadow, true);
  } finally {
    if (was == null) delete env.BOARD_SCORE_STAKES; else env.BOARD_SCORE_STAKES = was;
  }
});

test('go-live date: the constant, or the env override for a dry run', () => {
  const env = globalThis.process.env;
  const was = env.BOARD_SCORE_FROM;
  try {
    delete env.BOARD_SCORE_FROM;
    assert.equal(boardScoreFrom(), BOARD_SCORE_FROM);
    env.BOARD_SCORE_FROM = '2026-11-30';
    assert.equal(boardScoreFrom(), '2026-11-30');
    assert.equal(isBoardScoreLive('2026-12-01'), true);
    env.BOARD_SCORE_FROM = 'soon';
    assert.equal(boardScoreFrom(), BOARD_SCORE_FROM);
  } finally {
    if (was == null) delete env.BOARD_SCORE_FROM; else env.BOARD_SCORE_FROM = was;
  }
});

test('opposite side', () => {
  assert.equal(boardOppositeSide('home'), 'away');
  assert.equal(boardOppositeSide('over'), 'under');
  assert.equal(boardOppositeSide('draw'), null);
});

// ── Spread raise off, from BOARD_SCORE_SPREAD_RAISE_OFF_FROM ─────────────

const OFF = BOARD_SCORE_SPREAD_RAISE_OFF_FROM;
const withEnv = (vars, fn) => {
  const env = globalThis.process.env;
  const was = Object.fromEntries(Object.keys(vars).map((k) => [k, env[k]]));
  try {
    for (const [k, v] of Object.entries(vars)) { if (v == null) delete env[k]; else env[k] = v; }
    fn();
  } finally {
    for (const [k, v] of Object.entries(was)) { if (v == null) delete env[k]; else env[k] = v; }
  }
};
const clean = { BOARD_SCORE_SPREAD_RAISE: null, BOARD_SCORE_SPREAD_RAISE_OFF_FROM: null };

test('spread raise off: the date, the default, and the day before', () => withEnv(clean, () => {
  assert.equal(OFF, '2026-12-31');
  assert.equal(BOARD_SCORE_SPREAD_RAISE_DEFAULT, false);
  assert.equal(boardSpreadRaiseOffFrom(), OFF);
  assert.equal(boardSpreadRaises('2026-12-30'), true);
  assert.equal(boardSpreadRaises(OFF), false);
  assert.equal(boardSpreadRaises('2027-01-15'), false);
  // The day before still rescues and floors a spread.
  let p = size({ pickDate: '2026-12-30', market: 'SPREAD', read: ahead });
  assert.equal(p.action, 'RESCUE');
  assert.equal(p.units, 1);
  p = size({ pickDate: '2026-12-30', market: 'SPREAD', units: 2, read: ahead });
  assert.equal(p.action, 'FLOOR');
  assert.equal(p.units, 3);
}));

test('spread raise off: an ahead spread is left as the ladder sized it', () => withEnv(clean, () => {
  // No rescue.
  let p = size({ pickDate: OFF, market: 'SPREAD', read: ahead });
  assert.equal(p.action, 'PASS');
  assert.equal(p.rule, 'PASS');
  assert.equal(p.reason, BOARD_SCORE_SPREAD_NO_RAISE_REASON);
  assert.equal(p.reason, 'ahead_no_raise');
  assert.equal(p.units, 0);
  assert.equal(p.unitsRule, 0);
  assert.equal(p.rescue, false);
  assert.equal(p.applied, false);
  assert.equal(boardScoreRescued(p), false);
  // No floor.
  for (const units of [0.75, 1, 2, 2.5]) {
    p = size({ pickDate: OFF, market: 'SPREAD', units, read: ahead });
    assert.equal(p.action, 'PASS', String(units));
    assert.equal(p.reason, 'ahead_no_raise', String(units));
    assert.equal(p.units, units, String(units));
    assert.equal(p.applied, false, String(units));
  }
  // A spread already at the floor reads as before.
  p = size({ pickDate: OFF, market: 'SPREAD', units: 3, read: ahead });
  assert.equal(p.reason, 'ahead');
  assert.equal(p.units, 3);
  p = size({ pickDate: OFF, market: 'SPREAD', units: 4, read: ahead });
  assert.equal(p.units, 4);
  // The team read still decides: own read behind, team ahead.
  p = size({ pickDate: OFF, market: 'SPREAD', units: 2, read: { ...behind, teamScore: 6, teamGroup: 'ahead' } });
  assert.equal(p.reason, 'ahead_no_raise');
  assert.equal(p.units, 2);
  // A new card reads the same way.
  p = size({ pickDate: OFF, market: 'SPREAD', read: ahead, created: true });
  assert.equal(p.reason, 'ahead_no_raise');
  assert.equal(p.units, 0);
  // The stamp says what happened.
  const s = boardScoreStamp(size({ pickDate: OFF, market: 'SPREAD', units: 1, read: ahead }));
  assert.equal(s.v8_boardAction, 'PASS');
  assert.equal(s.v8_boardReason, 'ahead_no_raise');
  assert.equal(s.v8_boardGroup, 'ahead');
  assert.equal(s.v8_boardUnitsPre, 1);
  assert.equal(s.v8_boardUnits, 1);
  assert.equal(s.v8_boardApplied, false);
}));

test('spread raise off: the spread cut, the guard, and the cap are unchanged', () => withEnv(clean, () => {
  let p = size({ pickDate: OFF, market: 'SPREAD', units: 3, read: behind });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.reason, 'behind_mute');
  assert.equal(p.units, 0);
  assert.equal(boardScoreMuted(p), true);
  p = size({ pickDate: OFF, market: 'SPREAD', units: 2, read: level });
  assert.equal(p.action, 'PASS');
  assert.equal(p.units, 2);
  // Team cap on a ladder spread.
  p = size({ pickDate: OFF, market: 'SPREAD', units: 4, read: ahead, peerSame: { units: 4, manual: false, fresh: true } });
  assert.equal(p.action, 'TRIM');
  assert.equal(p.units, 2);
  // Split guard on a ladder spread sized after a staked moneyline on the other team.
  p = size({
    pickDate: OFF, market: 'SPREAD', units: 2, read: { ...ahead, teamScore: 9 },
    peerOpp: { units: 2, unitsRule: 2, rescue: false, manual: false, fresh: true, team: 1 },
  });
  assert.equal(p.action, 'SPLIT');
  assert.equal(p.units, 0);
  // Manual and killed cards are still exempt.
  assert.equal(size({ pickDate: OFF, market: 'SPREAD', units: 1, read: ahead, manual: true }).reason, 'manual');
  assert.equal(size({ pickDate: OFF, market: 'SPREAD', units: 1, read: ahead, killed: true }).reason, 'killed');
}));

test('spread raise off: moneylines and totals are unchanged', () => withEnv(clean, () => {
  let p = size({ pickDate: OFF, market: 'ML', read: ahead });
  assert.equal(p.action, 'RESCUE');
  assert.equal(p.units, 2);
  p = size({ pickDate: OFF, market: 'ML', units: 1, read: ahead });
  assert.equal(p.action, 'FLOOR');
  assert.equal(p.units, 3);
  p = size({ pickDate: OFF, market: 'ML', units: 2, read: behind });
  assert.equal(p.action, 'MUTE');
  p = size({ pickDate: OFF, market: 'TOTAL', read: ahead });
  assert.equal(p.action, 'RESCUE');
  assert.equal(p.units, 2);
  p = size({ pickDate: OFF, market: 'TOTAL', units: 2, read: level });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.units, 0);
}));

test('spread raise off: with no book a spread raise from before does not hold, a cut does', () => withEnv(clean, () => {
  const noBook = { ready: false, score: null, group: null, teamScore: null, teamGroup: null };
  let p = size({ pickDate: OFF, market: 'SPREAD', units: 0, read: noBook, held: { units: 1, unitsPre: 0, unitsRule: 1, rule: 'RESCUE' } });
  assert.equal(p.action, 'PASS');
  assert.equal(p.reason, 'no_book');
  assert.equal(p.units, 0);
  assert.equal(boardScoreRescued(p), false);
  p = size({ pickDate: OFF, market: 'SPREAD', units: 2, read: null, held: { units: 3, unitsPre: 2, unitsRule: 3, rule: 'FLOOR' } });
  assert.equal(p.units, 2);
  assert.equal(p.action, 'PASS');
  // A held spread cut still holds.
  p = size({ pickDate: OFF, market: 'SPREAD', units: 2, read: noBook, held: { units: 0, unitsPre: 2, unitsRule: 0, rule: 'MUTE' } });
  assert.equal(p.action, 'HOLD');
  assert.equal(p.units, 0);
  // A held moneyline rescue still holds, and so does a spread raise dated before the off date.
  p = size({ pickDate: OFF, market: 'ML', units: 0, read: noBook, held: { units: 2, unitsPre: 0, unitsRule: 2, rule: 'RESCUE' } });
  assert.equal(p.units, 2);
  assert.equal(boardScoreRescued(p), true);
  p = size({ pickDate: '2026-12-30', market: 'SPREAD', units: 0, read: noBook, held: { units: 1, unitsPre: 0, unitsRule: 1, rule: 'RESCUE' } });
  assert.equal(p.units, 1);
}));

test('spread raise off: the rollback switch and the date override', () => {
  withEnv({ ...clean, BOARD_SCORE_SPREAD_RAISE: '1' }, () => {
    assert.equal(boardSpreadRaises(OFF), true);
    let p = size({ pickDate: OFF, market: 'SPREAD', read: ahead });
    assert.equal(p.action, 'RESCUE');
    assert.equal(p.units, 1);
    p = size({ pickDate: OFF, market: 'SPREAD', units: 2, read: ahead });
    assert.equal(p.action, 'FLOOR');
    assert.equal(p.units, 3);
  });
  withEnv({ ...clean, BOARD_SCORE_SPREAD_RAISE: '0' }, () => {
    assert.equal(boardSpreadRaises(OFF), false);
    assert.equal(boardSpreadRaises('2026-12-30'), true);
  });
  withEnv({ ...clean, BOARD_SCORE_SPREAD_RAISE_OFF_FROM: '2026-12-10' }, () => {
    assert.equal(boardSpreadRaiseOffFrom(), '2026-12-10');
    assert.equal(boardSpreadRaises('2026-12-09'), true);
    assert.equal(boardSpreadRaises('2026-12-10'), false);
    assert.equal(size({ pickDate: '2026-12-10', market: 'SPREAD', read: ahead }).units, 0);
  });
  withEnv({ ...clean, BOARD_SCORE_SPREAD_RAISE_OFF_FROM: 'soon' }, () => {
    assert.equal(boardSpreadRaiseOffFrom(), OFF);
  });
});
