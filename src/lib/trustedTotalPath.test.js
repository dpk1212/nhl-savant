import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRUSTED_TOTAL_ALONE_DEFAULT,
  TRUSTED_TOTAL_ALONE_FROM,
  TRUSTED_TOTAL_ALONE_REASON,
  TRUSTED_TOTAL_ALONE_UNITS,
  TRUSTED_TOTAL_FROM,
  TRUSTED_TOTAL_HEAVY_STAKES,
  TRUSTED_TOTAL_ONE_SIZE_DEFAULT,
  TRUSTED_TOTAL_ONE_SIZE_FROM,
  TRUSTED_TOTAL_ONE_SIZE_REASON,
  TRUSTED_TOTAL_ONE_SIZE_UNITS,
  TRUSTED_TOTAL_STAR_LADDER_DEFAULT,
  TRUSTED_TOTAL_STAR_LEVEL,
  TRUSTED_TOTAL_STAMP_FIELDS,
  applyTrustedTotalPath,
  firstSightSteam,
  trustedTotalAlone,
  trustedTotalAloneFrom,
  trustedTotalLive,
  trustedTotalOneSize,
  trustedTotalOneSizeFrom,
  trustedTotalOpensSide,
  trustedTotalRead,
  trustedTotalRung,
  trustedTotalStamp,
  trustedTotalStarLadder,
} from './trustedTotalPath.js';
import { splitFullGameTotalPositions } from '../../scripts/lib/totalMarketFilter.js';

const DAY = TRUSTED_TOTAL_FROM;

/**
 * A morning list. `up` wallets are on the NBA totals list; `down` wallets
 * have an NBA totals record and are not up; `z` sets a record by wallet.
 */
function listOf({ up = [], down = [], z = {}, sport = 'NBA' } = {}) {
  const index = new Map();
  // A moneyline name: the list built. It must never count on a total.
  index.set('ML|mlonly', { trusted: true, standing: 0.95, score: 0.03, n: 30, sports: ['NBA'], bySport: {} });
  for (const w of up) index.set(`TOTAL|${w}`, { trusted: false, bySport: { [sport]: { z: z[w] ?? 1.2, n: 14, up: true } } });
  for (const w of down) index.set(`TOTAL|${w}`, { trusted: false, bySport: { [sport]: { z: z[w] ?? -0.8, n: 14, up: false } } });
  return index;
}

/** A live position. `steam` is the percent since the open on its first sight; null is no tape. */
function pos(wallet, side, steam = 3, { invested = 500, hoursOut = 5, marketType = 'TOTAL', sport = 'NBA' } = {}) {
  return {
    wallet: `0x0000${wallet}`, walletShort: wallet, side, invested, marketType, sport,
    ticketTapeLog: steam == null ? null : [
      { gate: 'first', hoursOut, sinceOpenPct: steam, offer: -108, fair: -104 },
      { gate: 't60', hoursOut: 1, sinceOpenPct: steam + 2 },
    ],
  };
}

const LIST = listOf({ up: ['aaaaa1', 'aaaaa2', 'bbbbb1'], down: ['ccccc1', 'ccccc2'] });

function run(over = {}) {
  return applyTrustedTotalPath({
    units: 0, pickDate: DAY, sport: 'NBA', market: 'TOTAL', side: 'over',
    positions: [pos('aaaaa1', 'over')], odds: -110, list: LIST, ...over,
  });
}

test('live from its first day, and the 1u rung is stamped only', () => {
  assert.equal(TRUSTED_TOTAL_FROM, '2026-11-23');
  assert.equal(trustedTotalLive('2026-11-22'), false);
  assert.equal(trustedTotalLive('2026-11-23'), true);
  assert.equal(TRUSTED_TOTAL_HEAVY_STAKES, false);
});

test('3u: a list wallet, steam 1% up to 8%, and nobody on the other side', () => {
  const p = run();
  assert.equal(p.action, 'STAKE');
  assert.equal(p.reason, 'unopposed');
  assert.equal(p.units, 3);
  assert.equal(p.rung, 3);
  assert.equal(p.margin, 1);
  assert.equal(p.steam, 3);
  assert.equal(p.walletsAgainst, 0);
  assert.deepEqual(p.wallets, ['aaaaa1']);
});

test('3u replaces what the rungs before it wrote, up or down', () => {
  for (const units of [0, 1, 2, 3, 5]) {
    const p = run({ units });
    assert.equal(p.action, 'STAKE');
    assert.equal(p.units, 3);
    assert.equal(p.unitsPre, units);
  }
});

test('the steam band: 1% is in, 7.99% is in, under 1% and 8% are out of the 3u rung', () => {
  assert.equal(run({ positions: [pos('aaaaa1', 'over', 1)] }).units, 3);
  assert.equal(run({ positions: [pos('aaaaa1', 'over', 7.99)] }).units, 3);
  const flat = run({ positions: [pos('aaaaa1', 'over', 0.99)], units: 2 });
  assert.equal(flat.action, 'MUTE');
  assert.equal(flat.reason, 'not_shortened');
  assert.equal(flat.units, 0);
  const against = run({ positions: [pos('aaaaa1', 'over', -4)] });
  assert.equal(against.action, 'PASS');
  assert.equal(against.reason, 'not_shortened_no_stake');
  const heavy = run({ positions: [pos('aaaaa1', 'over', 8)] });
  assert.equal(heavy.rung, 1);
  assert.equal(heavy.units, 0);
  assert.equal(heavy.reason, 'heavy_steam_stamp_only_no_stake');
});

test('any tracked wallet on the other side ends the 3u rung, on the list or not', () => {
  // An unlisted wallet with no record at all against: records ahead by 1.2, so 2u.
  const p = run({ positions: [pos('aaaaa1', 'over'), pos('zzzzz9', 'under')] });
  assert.equal(p.walletsAgainst, 1);
  assert.equal(p.action, 'STAKE');
  assert.equal(p.units, 2);
  assert.equal(p.reason, 'opposed_records_ahead');
});

test('2u: opposed, and the sport records ahead by 1 or more', () => {
  // 1.2 for, −0.8 against: ahead by 2.0.
  const p = run({ positions: [pos('aaaaa1', 'over'), pos('ccccc1', 'under')] });
  assert.equal(p.action, 'STAKE');
  assert.equal(p.units, 2);
  assert.equal(p.rung, 2);
  assert.ok(Math.abs(p.recordLead - 2) < 1e-9);
  // Exactly 1 is in.
  const edge = run({
    positions: [pos('aaaaa1', 'over'), pos('ccccc1', 'under')],
    list: listOf({ up: ['aaaaa1'], down: ['ccccc1'], z: { aaaaa1: 1.5, ccccc1: 0.5 } }),
  });
  assert.equal(edge.units, 2);
});

test('0: opposed with the sport records ahead by under 1, and a stake that arrived is muted', () => {
  const list = listOf({ up: ['aaaaa1'], down: ['ccccc1'], z: { aaaaa1: 1.2, ccccc1: 0.4 } });
  const none = run({ positions: [pos('aaaaa1', 'over'), pos('ccccc1', 'under')], list });
  assert.equal(none.action, 'PASS');
  assert.equal(none.reason, 'opposed_records_short_no_stake');
  assert.equal(none.units, 0);
  const had = run({ positions: [pos('aaaaa1', 'over'), pos('ccccc1', 'under')], list, units: 3 });
  assert.equal(had.action, 'MUTE');
  assert.equal(had.reason, 'opposed_records_short');
  assert.equal(had.units, 0);
  assert.equal(had.unitsPre, 3);
});

test('the gate: list wallets for minus list wallets against has to be 1 or more', () => {
  // One list wallet each way.
  const even = run({ positions: [pos('aaaaa1', 'over'), pos('bbbbb1', 'under')], units: 2 });
  assert.equal(even.action, 'MUTE');
  assert.equal(even.reason, 'not_ahead');
  assert.equal(even.margin, 0);
  // Behind.
  const behind = run({ side: 'under', positions: [pos('aaaaa1', 'over'), pos('aaaaa2', 'over'), pos('bbbbb1', 'under')] });
  assert.equal(behind.reason, 'behind_no_stake');
  assert.equal(behind.margin, -1);
  // Wallets with a record that are not up do not make a list.
  const down = run({ positions: [pos('ccccc1', 'over'), pos('ccccc2', 'over')], units: 1 });
  assert.equal(down.action, 'MUTE');
  assert.equal(down.reason, 'no_list_wallet');
  // Two against one is ahead by 1.
  const two = run({ positions: [pos('aaaaa1', 'over'), pos('aaaaa2', 'over'), pos('bbbbb1', 'under')] });
  assert.equal(two.margin, 1);
  assert.deepEqual(two.against, ['bbbbb1']);
});

test('no stored steam read is 0: a side with no first-sight tape does not stake', () => {
  const p = run({ positions: [pos('aaaaa1', 'over', null)], units: 2 });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.reason, 'no_open_read');
  assert.equal(p.steam, null);
  assert.equal(p.steamReads, 0);
});

test('the first sight has to be before the start, and a string tape reads the same', () => {
  assert.equal(firstSightSteam(pos('aaaaa1', 'over', 4)), 4);
  assert.equal(firstSightSteam(pos('aaaaa1', 'over', 4, { hoursOut: 0 })), null);
  assert.equal(firstSightSteam(pos('aaaaa1', 'over', 4, { hoursOut: -0.5 })), null);
  assert.equal(firstSightSteam({ ticketTapeLog: [{ gate: 't60', hoursOut: 1, sinceOpenPct: 9 }] }), null);
  assert.equal(firstSightSteam({ ticketTapeLog: [{ gate: 'first', hoursOut: 3 }] }), null);
  assert.equal(firstSightSteam({ ticketTapeLog: JSON.stringify([{ gate: 'first', hoursOut: 3, sinceOpenPct: 2.5 }]) }), 2.5);
  assert.equal(firstSightSteam({ ticketTapeLog: 'not json' }), null);
  assert.equal(firstSightSteam({}), null);
});

test('steam is the middle wallet on the side, the lower one of two, listed or not', () => {
  // Three wallets on the side: 2, 6, 12 → 6.
  const three = trustedTotalRead({
    side: 'over', sport: 'NBA', list: LIST,
    positions: [pos('aaaaa1', 'over', 12), pos('zzzzz1', 'over', 2), pos('zzzzz2', 'over', 6)],
  });
  assert.equal(three.steam, 6);
  assert.equal(three.steamReads, 3);
  // Two wallets: 2 and 12 → 2, the lower.
  const two = trustedTotalRead({
    side: 'over', sport: 'NBA', list: LIST,
    positions: [pos('aaaaa1', 'over', 12), pos('zzzzz1', 'over', 2)],
  });
  assert.equal(two.steam, 2);
  // A wallet with no tape is left out of the middle; the other side's steam is not read.
  const gap = trustedTotalRead({
    side: 'over', sport: 'NBA', list: LIST,
    positions: [pos('aaaaa1', 'over', 5), pos('zzzzz1', 'over', null), pos('zzzzz2', 'under', 30)],
  });
  assert.equal(gap.steam, 5);
  assert.equal(gap.steamReads, 1);
  assert.equal(gap.walletsFor, 2);
});

test('a wallet on both sides counts once, on its larger ticket, with that ticket\'s tape', () => {
  const p = run({
    positions: [
      pos('aaaaa1', 'over', 3, { invested: 900 }),
      pos('aaaaa1', 'under', 20, { invested: 100 }),
      pos('aaaaa1', 'over', 6, { invested: 200 }),
    ],
  });
  assert.equal(p.walletsFor, 1);
  assert.equal(p.walletsAgainst, 0);
  assert.equal(p.steam, 3);
  assert.equal(p.units, 3);
  // The larger ticket is on the other side: the wallet is against.
  const flipped = run({
    positions: [pos('aaaaa1', 'over', 3, { invested: 100 }), pos('aaaaa1', 'under', 3, { invested: 900 })],
  });
  assert.equal(flipped.margin, -1);
  assert.equal(flipped.units, 0);
});

test('heavy steam, 8% or more: the 1u rung is stamped and not staked, and a list wallet against is 0', () => {
  const clear = run({ positions: [pos('aaaaa1', 'over', 11), pos('ccccc1', 'under')], units: 2 });
  assert.equal(clear.rung, 1);
  assert.equal(clear.action, 'MUTE');
  assert.equal(clear.reason, 'heavy_steam_stamp_only');
  assert.equal(clear.units, 0);
  const opposed = run({
    positions: [pos('aaaaa1', 'over', 11), pos('aaaaa2', 'over', 11), pos('bbbbb1', 'under')], units: 2,
  });
  assert.equal(opposed.rung, 0);
  assert.equal(opposed.reason, 'heavy_steam_opposed');
  assert.equal(opposed.units, 0);
  assert.deepEqual(trustedTotalRung({ margin: 1, listFor: ['a'], listAgainst: [], steam: 9, walletsAgainst: 0, recordLead: 0 }),
    { rung: 1, units: 0, reason: 'heavy_steam_stamp_only' });
});

test('the sport on the position decides the record: an NBA list wallet is nobody on an NHL total', () => {
  const p = run({ sport: 'NHL', positions: [pos('aaaaa1', 'over', 3, { sport: 'NHL' })], units: 1 });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.reason, 'no_list_wallet');
  // A position with no sport reads the sport of the pick.
  const bare = { ...pos('aaaaa1', 'over'), sport: undefined };
  assert.equal(run({ positions: [bare] }).units, 3);
});

test('rows from another market on the game are not read', () => {
  const p = run({ positions: [pos('aaaaa1', 'over'), pos('bbbbb1', 'under', 3, { marketType: 'SPREAD' })] });
  assert.equal(p.walletsAgainst, 0);
  assert.equal(p.units, 3);
});

test('the price: no number is 0, juicier than −425 is 0, −425 is in, a 0–1 price reads the same', () => {
  const none = run({ odds: null, units: 2 });
  assert.equal(none.action, 'MUTE');
  assert.equal(none.reason, 'no_price');
  assert.equal(none.rung, 3);
  const juiced = run({ odds: -430 });
  assert.equal(juiced.action, 'PASS');
  assert.equal(juiced.reason, 'juice_no_stake');
  assert.equal(run({ odds: -425 }).units, 3);
  assert.equal(run({ odds: 135 }).units, 3);
  assert.equal(run({ odds: null, price: 0.5 }).units, 3);
  assert.equal(run({ odds: null, price: 0.9 }).reason, 'juice_no_stake');
});

test('manual stake, operator kill, and an earlier date are left alone', () => {
  for (const [over, reason] of [[{ manual: true }, 'manual'], [{ killed: true }, 'killed'], [{ pickDate: '2026-11-22' }, 'not_live']]) {
    const p = run({ units: 5, ...over });
    assert.equal(p.action, 'EXEMPT');
    assert.equal(p.reason, reason);
    assert.equal(p.units, 5);
    assert.equal(p.fires, false);
  }
  const other = run({ market: 'SPREAD', units: 4 });
  assert.equal(other.action, 'PASS');
  assert.equal(other.reason, 'not_total');
  assert.equal(other.units, 4);
});

test('a manual stake on the other side is the bet: the ladder side is 0', () => {
  const p = run({ manualAgainst: true });
  assert.equal(p.action, 'PASS');
  assert.equal(p.reason, 'manual_against_no_stake');
  assert.equal(p.units, 0);
  assert.equal(p.rung, 3);
  assert.equal(run({ manualAgainst: true, units: 2 }).action, 'MUTE');
});

test('a morning with no list, or no totals sport records, is 0 on every total', () => {
  const empty = run({ list: new Map(), units: 3 });
  assert.equal(empty.action, 'MUTE');
  assert.equal(empty.reason, 'no_list');
  assert.equal(empty.units, 0);
  const noRecords = new Map([['ML|mlonly', { trusted: true, bySport: {} }]]);
  const p = run({ list: noRecords, units: 3 });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.reason, 'no_records');
  assert.equal(run({ list: noRecords }).action, 'PASS');
});

test('the side opens only when the ladder stakes it', () => {
  const base = { pickDate: DAY, sport: 'NBA', side: 'over', list: LIST };
  assert.equal(trustedTotalOpensSide({ ...base, positions: [pos('aaaaa1', 'over')] }), true);
  assert.equal(trustedTotalOpensSide({ ...base, positions: [pos('aaaaa1', 'over'), pos('ccccc1', 'under')] }), true);
  // The other side of the same game.
  assert.equal(trustedTotalOpensSide({ ...base, side: 'under', positions: [pos('aaaaa1', 'over')] }), false);
  // Stamp-only rung, no steam, an earlier date, another market, no list.
  assert.equal(trustedTotalOpensSide({ ...base, positions: [pos('aaaaa1', 'over', 12)] }), false);
  assert.equal(trustedTotalOpensSide({ ...base, positions: [pos('aaaaa1', 'over', 0)] }), false);
  assert.equal(trustedTotalOpensSide({ ...base, pickDate: '2026-11-22', positions: [pos('aaaaa1', 'over')] }), false);
  assert.equal(trustedTotalOpensSide({ ...base, market: 'ML', positions: [pos('aaaaa1', 'over')] }), false);
  assert.equal(trustedTotalOpensSide({ ...base, list: new Map(), positions: [pos('aaaaa1', 'over')] }), false);
});

test('only one side of a game can pass the gate', () => {
  const positions = [pos('aaaaa1', 'over'), pos('aaaaa2', 'over'), pos('bbbbb1', 'under'), pos('ccccc1', 'under')];
  const over = run({ positions });
  const under = run({ side: 'under', positions });
  assert.equal(over.margin, 1);
  assert.equal(under.margin, -1);
  assert.equal(under.units, 0);
});

test('the stamp carries every field on every total the path looked at, and nothing elsewhere', () => {
  const stake = trustedTotalStamp(run({ positions: [pos('aaaaa1', 'over', 3.456), pos('ccccc1', 'under')], units: 1 }));
  assert.deepEqual(Object.keys(stake).sort(), [...TRUSTED_TOTAL_STAMP_FIELDS].sort());
  assert.equal(stake.v8_trustedTotal, true);
  assert.equal(stake.v8_trustedTotalAction, 'STAKE');
  assert.equal(stake.v8_trustedTotalReason, 'opposed_records_ahead');
  assert.equal(stake.v8_trustedTotalUnits, 2);
  assert.equal(stake.v8_trustedTotalRung, 2);
  assert.equal(stake.v8_trustedTotalSteam, 3.46);
  assert.equal(stake.v8_trustedTotalRecordLead, 2);
  assert.equal(stake.v8_trustedTotalWalletsAgainst, 1);
  assert.equal(stake.v8_unitsPreTrustedTotal, 1);
  const pass = trustedTotalStamp(run({ positions: [pos('aaaaa1', 'over', 0)] }));
  assert.deepEqual(Object.keys(pass).sort(), [...TRUSTED_TOTAL_STAMP_FIELDS].sort());
  assert.equal(pass.v8_trustedTotal, false);
  assert.equal(pass.v8_trustedTotalUnits, 0);
  // The 1u rung while it is stamped only: the rung reads 1, the stake 0.
  const heavy = trustedTotalStamp(run({ positions: [pos('aaaaa1', 'over', 9)] }));
  assert.equal(heavy.v8_trustedTotalRung, 1);
  assert.equal(heavy.v8_trustedTotalUnits, 0);
  assert.deepEqual(trustedTotalStamp(run({ pickDate: '2026-11-22' })), {});
  assert.deepEqual(trustedTotalStamp(run({ market: 'ML' })), {});
  assert.deepEqual(trustedTotalStamp(null), {});
  // Manual and killed sides are stamped as looked at and left.
  assert.equal(trustedTotalStamp(run({ manual: true, units: 4 })).v8_trustedTotalAction, 'EXEMPT');
});

test('a side that carries the path\'s stake from an earlier scan and no longer earns it is muted', () => {
  // A wallet arrived on the other side and the records are short. The rungs before it left 0.
  const list = listOf({ up: ['aaaaa1'], down: ['ccccc1'], z: { aaaaa1: 1.2, ccccc1: 0.4 } });
  const positions = [pos('aaaaa1', 'over'), pos('ccccc1', 'under')];
  const fresh = run({ positions, list });
  assert.equal(fresh.action, 'PASS');
  const held = run({ positions, list, staked: true });
  assert.equal(held.action, 'MUTE');
  assert.equal(held.reason, 'opposed_records_short');
  assert.equal(held.units, 0);
  assert.equal(held.fires, true);
  // The same when the list is gone, or the price went past the juice line.
  assert.equal(run({ list: new Map(), staked: true }).action, 'MUTE');
  assert.equal(run({ odds: -500, staked: true }).reason, 'juice');
  // A side that still earns the stake keeps it; a wallet on the other side with the records ahead is 2u.
  assert.equal(run({ staked: true }).units, 3);
  assert.equal(run({ positions: [pos('aaaaa1', 'over'), pos('ccccc1', 'under')], staked: true }).units, 2);
  // Manual and killed sides are still left alone.
  assert.equal(run({ manual: true, staked: true, units: 3 }).action, 'EXEMPT');
});

// ── Every line a wallet holds on the full game ─────────────────────────
// The sync takes tickets more than 2.5 points off the main line off the
// board and hands them back to this path, with the board's positions.

/** A position with a line and a market title, as the sync holds it. */
function lined(wallet, side, line, { steam = 3, title = null, invested = 500 } = {}) {
  return { ...pos(wallet, side, steam, { invested }), entryLine: line, title: title ?? `Thunder vs. Pacers: O/U ${line}` };
}

/** What the sync hands the path: the board's rows, then the far lines. */
function ladderRows(rows, mainLine) {
  const split = splitFullGameTotalPositions(rows, { mainLine, sport: 'NBA' });
  return { board: split.kept, everyLine: [...split.kept, ...split.farLine] };
}

test('every line: list wallets on a far line count for the side', () => {
  const { board, everyLine } = ladderRows([
    lined('aaaaa1', 'under', 224.5),
    lined('aaaaa2', 'under', 221.5),
    lined('bbbbb1', 'under', 221.5),
  ], 224.5);
  assert.equal(trustedTotalRead({ side: 'under', positions: board, sport: 'NBA', list: LIST }).margin, 1);
  const p = run({ side: 'under', positions: everyLine });
  assert.equal(p.margin, 3);
  assert.deepEqual(p.wallets, ['aaaaa1', 'aaaaa2', 'bbbbb1']);
  assert.equal(p.action, 'STAKE');
  assert.equal(p.units, 3);
});

test('every line: a side whose only list wallet is on a far line is staked', () => {
  const { board, everyLine } = ladderRows([lined('aaaaa1', 'over', 228.5)], 224.5);
  assert.equal(board.length, 0);
  assert.equal(run({ positions: board }).units, 0);
  assert.equal(trustedTotalOpensSide({ pickDate: DAY, sport: 'NBA', side: 'over', positions: everyLine, list: LIST }), true);
  const p = run({ positions: everyLine });
  assert.equal(p.action, 'STAKE');
  assert.equal(p.reason, 'unopposed');
  assert.equal(p.units, 3);
});

test('every line: a list wallet against on a far line takes the stake away', () => {
  const { board, everyLine } = ladderRows([
    lined('aaaaa1', 'over', 224.5),
    lined('bbbbb1', 'under', 228.5),
  ], 224.5);
  assert.equal(run({ positions: board }).units, 3);
  const p = run({ positions: everyLine });
  assert.equal(p.margin, 0);
  assert.equal(p.units, 0);
  assert.equal(p.reason, 'not_ahead_no_stake');
  // A side the path staked on an earlier scan is muted, not left standing.
  const muted = run({ positions: everyLine, units: 3, staked: true });
  assert.equal(muted.action, 'MUTE');
  assert.equal(muted.units, 0);
});

test('every line: a tracked wallet against on a far line takes 3u to the opposed rungs', () => {
  const { everyLine } = ladderRows([
    lined('aaaaa1', 'over', 224.5),
    lined('zzzzz9', 'under', 219.5),
  ], 224.5);
  const p = run({ positions: everyLine });
  assert.equal(p.walletsAgainst, 1);
  assert.equal(p.reason, 'opposed_records_ahead');
  assert.equal(p.units, 2);
});

test('every line: steam is read on the far-line ticket of the wallet that holds it', () => {
  const { everyLine } = ladderRows([
    lined('aaaaa1', 'over', 224.5, { steam: 0.2 }),
    lined('aaaaa2', 'over', 228.5, { steam: 4 }),
    lined('bbbbb1', 'over', 228.5, { steam: 5 }),
  ], 224.5);
  const p = run({ positions: everyLine });
  assert.equal(p.steamReads, 3);
  assert.equal(p.steam, 4);
  assert.equal(p.units, 3);
});

test('every line: a wallet on both sides across lines counts once, on its larger ticket', () => {
  const { everyLine } = ladderRows([
    lined('aaaaa1', 'over', 224.5, { invested: 200 }),
    lined('aaaaa1', 'under', 228.5, { invested: 900 }),
  ], 224.5);
  const over = trustedTotalRead({ side: 'over', positions: everyLine, sport: 'NBA', list: LIST });
  assert.equal(over.walletsFor, 0);
  assert.deepEqual(over.listAgainst, ['aaaaa1']);
  assert.equal(run({ side: 'under', positions: everyLine }).units, 3);
});

test('every line: a first-half or team total never reaches the path, near or far', () => {
  const { everyLine } = ladderRows([
    lined('aaaaa1', 'over', 112.5, { title: 'Thunder vs. Pacers: 1H O/U 112.5' }),
    lined('aaaaa2', 'over', 224.5, { title: 'Thunder vs. Pacers: 1st Half O/U 224.5' }),
    lined('bbbbb1', 'over', 115.5, { title: 'Thunder Team Total: O/U 115.5' }),
  ], 224.5);
  assert.equal(everyLine.length, 0);
  const p = run({ positions: everyLine });
  assert.equal(p.units, 0);
  assert.equal(p.reason, 'no_list_wallet_no_stake');
});

// ─── One size, from TRUSTED_TOTAL_ONE_SIZE_FROM ────────────────────────────

const ONE = TRUSTED_TOTAL_ONE_SIZE_FROM;
const ONE_ENV = ['TRUSTED_TOTAL_ONE_SIZE', 'TRUSTED_TOTAL_ONE_SIZE_FROM', 'TRUSTED_TOTAL_STAR_LADDER', 'TRUSTED_TOTAL_ALONE', 'TRUSTED_TOTAL_ALONE_FROM'];
const withEnv = (vars, fn) => {
  const saved = {};
  for (const k of ONE_ENV) { saved[k] = process.env[k]; delete process.env[k]; }
  for (const [k, v] of Object.entries(vars)) process.env[k] = v;
  try { return fn(); } finally {
    for (const k of ONE_ENV) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  }
};
const one = (over = {}) => run({ pickDate: ONE, ...over });

test('one size: the date, the default, and the day before', () => withEnv({}, () => {
  assert.equal(TRUSTED_TOTAL_ONE_SIZE_FROM, '2026-12-31');
  assert.equal(TRUSTED_TOTAL_ONE_SIZE_DEFAULT, true);
  assert.equal(TRUSTED_TOTAL_ONE_SIZE_UNITS, 2);
  assert.equal(trustedTotalOneSizeFrom(), '2026-12-31');
  assert.equal(trustedTotalOneSize('2026-12-30'), false);
  assert.equal(trustedTotalOneSize('2026-12-31'), true);
  assert.equal(trustedTotalOneSize('2027-01-04'), true);
  assert.equal(trustedTotalOneSize(null), false);
  assert.equal(trustedTotalOneSize(''), false);
  // The day before still sizes by the steam ladder.
  const before = run({ pickDate: '2026-12-30' });
  assert.equal(before.units, 3);
  assert.equal(before.reason, 'unopposed');
  assert.equal(run({ pickDate: '2026-12-30', positions: [pos('aaaaa1', 'over', 0.5)] }).reason, 'not_shortened_no_stake');
}));

test('one size: count ahead and a read under 8% is 2u, shortened or not, opposed or not', () => withEnv({}, () => {
  // What was the 3u rung.
  const top = one();
  assert.equal(top.action, 'STAKE');
  assert.equal(top.units, 2);
  assert.equal(top.rung, 2);
  assert.equal(top.reason, TRUSTED_TOTAL_ONE_SIZE_REASON);
  // What the 1% floor kept out: flat, and moved against.
  for (const steam of [0.99, 0, -4, -20]) {
    const p = one({ positions: [pos('aaaaa1', 'over', steam)] });
    assert.equal(p.action, 'STAKE', `steam ${steam}`);
    assert.equal(p.units, 2);
    assert.equal(p.reason, 'ahead_read');
    assert.equal(p.steam, steam);
  }
  assert.equal(one({ positions: [pos('aaaaa1', 'over', 7.99)] }).units, 2);
  // Opposed with the records ahead (was 2u) and with the records short (was 0).
  const ahead = one({ positions: [pos('aaaaa1', 'over'), pos('ccccc1', 'under')] });
  assert.equal(ahead.units, 2);
  assert.equal(ahead.reason, 'ahead_read');
  const shortList = listOf({ up: ['aaaaa1'], down: ['ccccc1'], z: { aaaaa1: 0.4, ccccc1: 0.2 } });
  assert.equal(run({ list: shortList, positions: [pos('aaaaa1', 'over'), pos('ccccc1', 'under')] }).reason, 'opposed_records_short_no_stake');
  const short = one({ list: shortList, positions: [pos('aaaaa1', 'over'), pos('ccccc1', 'under')] });
  assert.equal(short.action, 'STAKE');
  assert.equal(short.units, 2);
  assert.ok(short.recordLead < 1);
  // It replaces what arrived, up or down.
  for (const units of [0, 1, 3, 5]) {
    const p = one({ units });
    assert.equal(p.units, 2);
    assert.equal(p.unitsPre, units);
  }
}));

test('one size: the count gate, no read, 8% steam, the price, and a manual stake against are unchanged', () => withEnv({}, () => {
  // Count level and behind.
  assert.equal(one({ positions: [pos('aaaaa1', 'over'), pos('bbbbb1', 'under')] }).reason, 'not_ahead_no_stake');
  assert.equal(one({ side: 'under', positions: [pos('aaaaa1', 'over')] }).reason, 'behind_no_stake');
  assert.equal(one({ positions: [pos('zzzzz9', 'over')] }).reason, 'no_list_wallet_no_stake');
  // No steam read is still 0, and a stake that arrived is muted.
  const noRead = one({ positions: [pos('aaaaa1', 'over', null)], units: 2 });
  assert.equal(noRead.action, 'MUTE');
  assert.equal(noRead.reason, 'no_open_read');
  assert.equal(noRead.units, 0);
  // 8% or more: stamped at the 1u rung, not staked.
  const heavy = one({ positions: [pos('aaaaa1', 'over', 8)] });
  assert.equal(heavy.rung, 1);
  assert.equal(heavy.units, 0);
  assert.equal(heavy.reason, 'heavy_steam_stamp_only_no_stake');
  assert.equal(one({ positions: [pos('aaaaa1', 'over', 9), pos('bbbbb1', 'under'), pos('aaaaa2', 'over', 9)] }).reason, 'heavy_steam_opposed_no_stake');
  // Price and manual.
  assert.equal(one({ odds: -430 }).reason, 'juice_no_stake');
  assert.equal(one({ odds: null }).reason, 'no_price_no_stake');
  assert.equal(one({ manualAgainst: true }).reason, 'manual_against_no_stake');
  assert.equal(one({ manual: true, units: 4 }).action, 'EXEMPT');
  assert.equal(one({ killed: true }).action, 'EXEMPT');
  assert.equal(one({ list: new Map(), units: 2 }).reason, 'no_list');
  // A side the path staked on an earlier scan and no longer stakes is muted.
  const pulled = one({ positions: [pos('aaaaa1', 'over'), pos('bbbbb1', 'under')], staked: true });
  assert.equal(pulled.action, 'MUTE');
  assert.equal(pulled.units, 0);
}));

test('one size: the side opens on a read under 1%, and only one side of a game', () => withEnv({}, () => {
  const base = { pickDate: ONE, sport: 'NBA', side: 'over', list: LIST };
  assert.equal(trustedTotalOpensSide({ ...base, positions: [pos('aaaaa1', 'over', 0)] }), true);
  assert.equal(trustedTotalOpensSide({ ...base, positions: [pos('aaaaa1', 'over', -3)] }), true);
  assert.equal(trustedTotalOpensSide({ ...base, pickDate: '2026-12-30', positions: [pos('aaaaa1', 'over', 0)] }), false);
  assert.equal(trustedTotalOpensSide({ ...base, positions: [pos('aaaaa1', 'over', 12)] }), false);
  assert.equal(trustedTotalOpensSide({ ...base, positions: [pos('aaaaa1', 'over', null)] }), false);
  assert.equal(trustedTotalOpensSide({ ...base, side: 'under', positions: [pos('aaaaa1', 'over', 0)] }), false);
  const positions = [pos('aaaaa1', 'over', 0), pos('aaaaa2', 'over', 0), pos('bbbbb1', 'under', 0), pos('ccccc1', 'under', 0)];
  assert.equal(one({ positions }).units, 2);
  assert.equal(one({ side: 'under', positions }).units, 0);
}));

test('one size: the rung function reads the date, and no date is the ladder', () => withEnv({}, () => {
  const read = { margin: 1, listFor: ['a'], listAgainst: [], steam: 0.2, walletsAgainst: 3, recordLead: -2 };
  assert.deepEqual(trustedTotalRung(read), { rung: 0, units: 0, reason: 'not_shortened' });
  assert.deepEqual(trustedTotalRung(read, '2026-12-30'), { rung: 0, units: 0, reason: 'not_shortened' });
  assert.deepEqual(trustedTotalRung(read, ONE), { rung: 2, units: 2, reason: 'ahead_read' });
  assert.deepEqual(trustedTotalRung({ ...read, steam: null }, ONE), { rung: 0, units: 0, reason: 'no_open_read' });
  assert.deepEqual(trustedTotalRung({ ...read, margin: 0 }, ONE), { rung: 0, units: 0, reason: 'not_ahead' });
  const stamp = trustedTotalStamp(one({ positions: [pos('aaaaa1', 'over', 0.44), pos('ccccc1', 'under')], units: 0 }));
  assert.deepEqual(Object.keys(stamp).sort(), [...TRUSTED_TOTAL_STAMP_FIELDS].sort());
  assert.equal(stamp.v8_trustedTotalAction, 'STAKE');
  assert.equal(stamp.v8_trustedTotalReason, 'ahead_read');
  assert.equal(stamp.v8_trustedTotalUnits, 2);
  assert.equal(stamp.v8_trustedTotalRung, 2);
  assert.equal(stamp.v8_trustedTotalSteam, 0.44);
}));

test('one size: the rollback switch and the date override', () => {
  withEnv({ TRUSTED_TOTAL_ONE_SIZE: '0' }, () => {
    assert.equal(trustedTotalOneSize(ONE), false);
    assert.equal(one().units, 3);
    assert.equal(one().reason, 'unopposed');
    assert.equal(one({ positions: [pos('aaaaa1', 'over', 0.5)], units: 2 }).reason, 'not_shortened');
  });
  withEnv({ TRUSTED_TOTAL_ONE_SIZE: 'off' }, () => assert.equal(trustedTotalOneSize('2027-02-01'), false));
  withEnv({ TRUSTED_TOTAL_ONE_SIZE: '1' }, () => {
    assert.equal(trustedTotalOneSize(ONE), true);
    // The switch does not reach back before the first date.
    assert.equal(trustedTotalOneSize('2026-12-30'), false);
  });
  withEnv({ TRUSTED_TOTAL_ONE_SIZE_FROM: '2027-01-05' }, () => {
    assert.equal(trustedTotalOneSizeFrom(), '2027-01-05');
    assert.equal(trustedTotalOneSize('2027-01-04'), false);
    assert.equal(trustedTotalOneSize('2027-01-05'), true);
    assert.equal(one().units, 3);
  });
  withEnv({ TRUSTED_TOTAL_ONE_SIZE_FROM: 'soon' }, () => assert.equal(trustedTotalOneSizeFrom(), '2026-12-31'));
});

// ─── The star ladder on top of the one size ────────────────────────────────

// aaaaa1 and aaaaa2 are totals stars and on the list; bbbbb1 is on the list
// and ordinary; sssss1 is a star that is down in units (not on the list);
// ccccc1 is down and ordinary.
const STARS = listOf({
  up: ['aaaaa1', 'aaaaa2', 'bbbbb1'], down: ['ccccc1', 'sssss1'],
  z: { aaaaa1: 1.5, aaaaa2: 2.4, bbbbb1: 1.49, sssss1: 1.8, ccccc1: -0.8 },
});
const star = (over = {}) => run({ pickDate: ONE, list: STARS, ...over });

test('star ladder: the level, the default, and where it runs', () => withEnv({}, () => {
  assert.equal(TRUSTED_TOTAL_STAR_LEVEL, 1.5);
  assert.equal(TRUSTED_TOTAL_STAR_LADDER_DEFAULT, true);
  assert.equal(trustedTotalStarLadder(ONE), true);
  assert.equal(trustedTotalStarLadder('2026-12-30'), false);
  assert.equal(trustedTotalStarLadder(null), false);
}));

test('star ladder: 3u with one totals star, 4u with two or more, 2u with none', () => withEnv({}, () => {
  // Exactly 1.5 is a star.
  const one1 = star({ positions: [pos('aaaaa1', 'over')] });
  assert.equal(one1.action, 'STAKE');
  assert.equal(one1.units, 3);
  assert.equal(one1.rung, 3);
  assert.equal(one1.reason, 'ahead_read_star');
  assert.deepEqual(one1.stars, ['aaaaa1']);
  // 1.49 is not.
  const none = star({ positions: [pos('bbbbb1', 'over')] });
  assert.equal(none.units, 2);
  assert.equal(none.reason, 'ahead_read');
  assert.deepEqual(none.stars, []);
  // Two stars.
  const two = star({ positions: [pos('aaaaa1', 'over'), pos('aaaaa2', 'over')] });
  assert.equal(two.units, 4);
  assert.equal(two.rung, 4);
  assert.equal(two.reason, 'ahead_read_two_stars');
  assert.deepEqual(two.stars, ['aaaaa1', 'aaaaa2']);
  // A star that is not up in units counts as a star, not as a list wallet.
  const mixed = star({ positions: [pos('bbbbb1', 'over'), pos('sssss1', 'over')] });
  assert.equal(mixed.margin, 1);
  assert.deepEqual(mixed.stars, ['sssss1']);
  assert.equal(mixed.units, 3);
  const three = star({ positions: [pos('aaaaa1', 'over'), pos('aaaaa2', 'over'), pos('sssss1', 'over')] });
  assert.equal(three.units, 4);
  // Flat or moved against, opposed by an ordinary wallet: the star still sizes.
  const flat = star({ positions: [pos('aaaaa1', 'over', -2), pos('ccccc1', 'under', -2)] });
  assert.equal(flat.units, 3);
  // It replaces what arrived.
  assert.equal(star({ positions: [pos('aaaaa1', 'over'), pos('aaaaa2', 'over')], units: 1 }).unitsPre, 1);
}));

test('star ladder: a totals star on the other side leaves the one size', () => withEnv({}, () => {
  const p = star({ positions: [pos('aaaaa1', 'over'), pos('aaaaa2', 'over'), pos('sssss1', 'under')] });
  assert.equal(p.margin, 2);
  assert.deepEqual(p.stars, ['aaaaa1', 'aaaaa2']);
  assert.deepEqual(p.starsAgainst, ['sssss1']);
  assert.equal(p.units, 2);
  assert.equal(p.reason, 'ahead_read');
}));

test('star ladder: a star opens nothing the count and the read do not', () => withEnv({}, () => {
  // A star with no list wallet ahead.
  const alone = star({ positions: [pos('sssss1', 'over')] });
  assert.equal(alone.units, 0);
  assert.equal(alone.reason, 'no_list_wallet_no_stake');
  assert.deepEqual(alone.stars, ['sssss1']);
  // Count level.
  assert.equal(star({ positions: [pos('aaaaa1', 'over'), pos('bbbbb1', 'under')] }).reason, 'not_ahead_no_stake');
  // No read, 8% steam, juice, a manual stake against.
  assert.equal(star({ positions: [pos('aaaaa1', 'over', null), pos('aaaaa2', 'over', null)] }).units, 0);
  const heavy = star({ positions: [pos('aaaaa1', 'over', 9), pos('aaaaa2', 'over', 9)] });
  assert.equal(heavy.units, 0);
  assert.equal(heavy.rung, 1);
  assert.equal(star({ positions: [pos('aaaaa1', 'over'), pos('aaaaa2', 'over')], odds: -430 }).reason, 'juice_no_stake');
  assert.equal(star({ positions: [pos('aaaaa1', 'over')], manualAgainst: true }).reason, 'manual_against_no_stake');
  assert.equal(star({ positions: [pos('aaaaa1', 'over')], manual: true, units: 5 }).action, 'EXEMPT');
  const base = { pickDate: ONE, sport: 'NBA', side: 'over', list: STARS };
  assert.equal(trustedTotalOpensSide({ ...base, positions: [pos('sssss1', 'over')] }), false);
  assert.equal(trustedTotalOpensSide({ ...base, positions: [pos('aaaaa1', 'over')] }), true);
}));

test('star ladder: the record is the sport on the position, and a wallet on both sides counts once', () => withEnv({}, () => {
  // An NBA star is nobody on an NHL total.
  const nhl = star({ sport: 'NHL', positions: [pos('aaaaa1', 'over', 3, { sport: 'NHL' })] });
  assert.equal(nhl.units, 0);
  assert.deepEqual(nhl.stars, []);
  // Its larger ticket is the under: a star against, none for.
  const p = star({
    positions: [pos('bbbbb1', 'over'), pos('aaaaa2', 'over'), pos('aaaaa1', 'over', 3, { invested: 100 }), pos('aaaaa1', 'under', 3, { invested: 900 })],
  });
  assert.deepEqual(p.stars, ['aaaaa2']);
  assert.deepEqual(p.starsAgainst, ['aaaaa1']);
  assert.equal(p.units, 2);
}));

test('star ladder: the day before reads the steam ladder, and the stars are still stamped', () => withEnv({}, () => {
  const before = run({ pickDate: '2026-12-30', list: STARS, positions: [pos('aaaaa1', 'over'), pos('aaaaa2', 'over')] });
  assert.equal(before.units, 3);
  assert.equal(before.reason, 'unopposed');
  assert.deepEqual(before.stars, ['aaaaa1', 'aaaaa2']);
  const stamp = trustedTotalStamp(star({ positions: [pos('aaaaa1', 'over'), pos('aaaaa2', 'over'), pos('ccccc1', 'under')] }));
  assert.deepEqual(Object.keys(stamp).sort(), [...TRUSTED_TOTAL_STAMP_FIELDS].sort());
  assert.equal(stamp.v8_trustedTotalReason, 'ahead_read_two_stars');
  assert.equal(stamp.v8_trustedTotalUnits, 4);
  assert.equal(stamp.v8_trustedTotalRung, 4);
  assert.deepEqual(stamp.v8_trustedTotalStars, ['aaaaa1', 'aaaaa2']);
  assert.deepEqual(stamp.v8_trustedTotalStarsAgainst, []);
  const pass = trustedTotalStamp(star({ positions: [pos('sssss1', 'under')] }));
  assert.deepEqual(pass.v8_trustedTotalStars, []);
  assert.deepEqual(pass.v8_trustedTotalStarsAgainst, ['sssss1']);
}));

test('star ladder: the rollback switch leaves the one size, and the one-size rollback ends both', () => {
  const positions = [pos('aaaaa1', 'over'), pos('aaaaa2', 'over')];
  withEnv({ TRUSTED_TOTAL_STAR_LADDER: '0' }, () => {
    assert.equal(trustedTotalStarLadder(ONE), false);
    const p = star({ positions });
    assert.equal(p.units, 2);
    assert.equal(p.reason, 'ahead_read');
    assert.deepEqual(p.stars, ['aaaaa1', 'aaaaa2']);
  });
  withEnv({ TRUSTED_TOTAL_ONE_SIZE: '0' }, () => {
    assert.equal(trustedTotalStarLadder(ONE), false);
    assert.equal(star({ positions }).reason, 'unopposed');
  });
  withEnv({ TRUSTED_TOTAL_ONE_SIZE: '0', TRUSTED_TOTAL_STAR_LADDER: '1' }, () => {
    assert.equal(trustedTotalStarLadder(ONE), false);
    assert.equal(star({ positions }).units, 3);
    assert.equal(star({ positions }).reason, 'unopposed');
  });
  withEnv({}, () => {
    const read = { margin: 1, listFor: ['a'], listAgainst: [], steam: 2, walletsAgainst: 0, recordLead: 0, starsFor: ['a', 'b'], starsAgainst: [] };
    assert.deepEqual(trustedTotalRung(read, ONE), { rung: 4, units: 4, reason: 'ahead_read_two_stars' });
    assert.deepEqual(trustedTotalRung({ ...read, starsFor: ['a'] }, ONE), { rung: 3, units: 3, reason: 'ahead_read_star' });
    assert.deepEqual(trustedTotalRung({ ...read, starsAgainst: ['z'] }, ONE), { rung: 2, units: 2, reason: 'ahead_read' });
    assert.deepEqual(trustedTotalRung(read), { rung: 3, units: 3, reason: 'unopposed' });
  });
});

// ─── One wallet, one unit, from TRUSTED_TOTAL_ALONE_FROM ───────────────────

const ALONE = TRUSTED_TOTAL_ALONE_FROM;
const alone = (over = {}) => run({ pickDate: ALONE, list: STARS, positions: [pos('bbbbb1', 'over')], ...over });

test('one wallet: the date, the default, and where it runs', () => withEnv({}, () => {
  assert.equal(TRUSTED_TOTAL_ALONE_FROM, '2027-01-02');
  assert.equal(TRUSTED_TOTAL_ALONE_DEFAULT, true);
  assert.equal(TRUSTED_TOTAL_ALONE_UNITS, 1);
  assert.equal(TRUSTED_TOTAL_ALONE_REASON, 'ahead_read_alone');
  assert.equal(trustedTotalAloneFrom(), '2027-01-02');
  assert.equal(trustedTotalAlone('2027-01-01'), false);
  assert.equal(trustedTotalAlone('2027-01-02'), true);
  assert.equal(trustedTotalAlone('2027-02-10'), true);
  assert.equal(trustedTotalAlone(ONE), false);
  assert.equal(trustedTotalAlone(null), false);
  assert.equal(trustedTotalAlone(''), false);
}));

test('one wallet: the list wallet alone on the side is 1u', () => withEnv({}, () => {
  const p = alone();
  assert.equal(p.action, 'STAKE');
  assert.equal(p.units, 1);
  assert.equal(p.rung, 1);
  assert.equal(p.reason, 'ahead_read_alone');
  assert.equal(p.walletsFor, 1);
  assert.equal(p.margin, 1);
  // Shortened or not, and whoever is on the other side.
  for (const steam of [7.99, 3, 0, -4, -20]) {
    assert.equal(alone({ positions: [pos('bbbbb1', 'over', steam)] }).units, 1, `steam ${steam}`);
  }
  const opposed = alone({ positions: [pos('bbbbb1', 'over'), pos('ccccc1', 'under'), pos('zzzzz9', 'under')] });
  assert.equal(opposed.units, 1);
  assert.equal(opposed.walletsAgainst, 2);
  // It replaces what arrived, up or down.
  for (const units of [0, 2, 3, 5]) {
    const q = alone({ units });
    assert.equal(q.units, 1);
    assert.equal(q.unitsPre, units);
  }
  // The day before is the one size.
  const before = alone({ pickDate: '2027-01-01' });
  assert.equal(before.units, 2);
  assert.equal(before.reason, 'ahead_read');
}));

test('one wallet: a second tracked wallet on the side is 2u, on the list or not', () => withEnv({}, () => {
  // Two list wallets.
  const two = run({ pickDate: ALONE, positions: [pos('aaaaa1', 'over'), pos('bbbbb1', 'over')] });
  assert.equal(two.units, 2);
  assert.equal(two.reason, 'ahead_read');
  assert.equal(two.walletsFor, 2);
  // One list wallet and a wallet with a record that is not up.
  const down = alone({ positions: [pos('bbbbb1', 'over'), pos('ccccc1', 'over')] });
  assert.equal(down.margin, 1);
  assert.equal(down.walletsFor, 2);
  assert.equal(down.units, 2);
  // One list wallet and a tracked wallet the list has never seen.
  const stranger = alone({ positions: [pos('bbbbb1', 'over'), pos('zzzzz9', 'over')] });
  assert.equal(stranger.walletsFor, 2);
  assert.equal(stranger.units, 2);
  assert.equal(stranger.reason, 'ahead_read');
  // The same wallet on two lines is still one wallet.
  const twice = alone({ positions: [pos('bbbbb1', 'over', 3, { invested: 500 }), pos('bbbbb1', 'over', 3, { invested: 200 })] });
  assert.equal(twice.walletsFor, 1);
  assert.equal(twice.units, 1);
  // A wallet whose larger ticket is on the other side does not stand with it.
  const hedged = alone({ positions: [pos('bbbbb1', 'over'), pos('zzzzz9', 'over', 3, { invested: 100 }), pos('zzzzz9', 'under', 3, { invested: 900 })] });
  assert.equal(hedged.walletsFor, 1);
  assert.equal(hedged.units, 1);
}));

test('one wallet: the star rungs are above it', () => withEnv({}, () => {
  // A lone wallet that is a totals star keeps the 3u rung.
  const starAlone = alone({ positions: [pos('aaaaa1', 'over')] });
  assert.equal(starAlone.walletsFor, 1);
  assert.equal(starAlone.units, 3);
  assert.equal(starAlone.reason, 'ahead_read_star');
  const twoStars = alone({ positions: [pos('aaaaa1', 'over'), pos('aaaaa2', 'over')] });
  assert.equal(twoStars.units, 4);
  // A star on the other side ends the star rung, and the lone wallet is then 1u.
  const starAgainst = alone({ positions: [pos('aaaaa1', 'over'), pos('sssss1', 'under')] });
  assert.equal(starAgainst.margin, 1);
  assert.equal(starAgainst.units, 1);
  assert.equal(starAgainst.reason, 'ahead_read_alone');
  // With the star ladder off a lone star is a lone wallet.
  withEnv({ TRUSTED_TOTAL_STAR_LADDER: '0' }, () => {
    assert.equal(alone({ positions: [pos('aaaaa1', 'over')] }).units, 1);
  });
}));

test('one wallet: it opens nothing and zeroes nothing', () => withEnv({}, () => {
  // The count gate, the read, the 8% rung, the price and a manual stake against are as they were.
  assert.equal(alone({ positions: [pos('bbbbb1', 'over'), pos('aaaaa1', 'under')] }).reason, 'not_ahead_no_stake');
  assert.equal(alone({ positions: [pos('ccccc1', 'over')] }).reason, 'no_list_wallet_no_stake');
  assert.equal(alone({ positions: [pos('bbbbb1', 'over', null)] }).reason, 'no_open_read_no_stake');
  const heavy = alone({ positions: [pos('bbbbb1', 'over', 8)] });
  assert.equal(heavy.units, 0);
  assert.equal(heavy.reason, 'heavy_steam_stamp_only_no_stake');
  assert.equal(alone({ odds: -500 }).reason, 'juice_no_stake');
  assert.equal(alone({ odds: null }).reason, 'no_price_no_stake');
  assert.equal(alone({ manualAgainst: true }).reason, 'manual_against_no_stake');
  assert.equal(alone({ manual: true }).action, 'EXEMPT');
  assert.equal(alone({ killed: true }).action, 'EXEMPT');
  // The side still opens: 1u is a stake.
  assert.equal(trustedTotalOpensSide({ pickDate: ALONE, sport: 'NBA', side: 'over', positions: [pos('bbbbb1', 'over')], list: STARS }), true);
  // A side the path staked at 2u on an earlier scan goes to 1u, not to a mute.
  const down = alone({ units: 2, staked: true });
  assert.equal(down.action, 'STAKE');
  assert.equal(down.units, 1);
}));

test('one wallet: the stamp, the rung function, and the rollback', () => {
  withEnv({}, () => {
    const stamp = trustedTotalStamp(alone());
    assert.equal(stamp.v8_trustedTotalAction, 'STAKE');
    assert.equal(stamp.v8_trustedTotalReason, 'ahead_read_alone');
    assert.equal(stamp.v8_trustedTotalUnits, 1);
    assert.equal(stamp.v8_trustedTotalRung, 1);
    assert.equal(stamp.v8_trustedTotalWalletsFor, 1);
    for (const key of Object.keys(stamp)) assert.ok(TRUSTED_TOTAL_STAMP_FIELDS.includes(key), key);
    const read = { margin: 1, listFor: ['a'], listAgainst: [], steam: 2, walletsFor: 1, walletsAgainst: 0, recordLead: 0, starsFor: [], starsAgainst: [] };
    assert.deepEqual(trustedTotalRung(read, ALONE), { rung: 1, units: 1, reason: 'ahead_read_alone' });
    assert.deepEqual(trustedTotalRung({ ...read, walletsFor: 2 }, ALONE), { rung: 2, units: 2, reason: 'ahead_read' });
    assert.deepEqual(trustedTotalRung({ ...read, starsFor: ['a'] }, ALONE), { rung: 3, units: 3, reason: 'ahead_read_star' });
    assert.deepEqual(trustedTotalRung(read, ONE), { rung: 2, units: 2, reason: 'ahead_read' });
    // A read with no wallet count is not taken for a lone wallet.
    const { walletsFor: _drop, ...bare } = read;
    assert.deepEqual(trustedTotalRung(bare, ALONE), { rung: 2, units: 2, reason: 'ahead_read' });
  });
  withEnv({ TRUSTED_TOTAL_ALONE: '0' }, () => {
    assert.equal(trustedTotalAlone(ALONE), false);
    const p = alone();
    assert.equal(p.units, 2);
    assert.equal(p.reason, 'ahead_read');
  });
  withEnv({ TRUSTED_TOTAL_ALONE_FROM: '2027-02-01' }, () => {
    assert.equal(trustedTotalAloneFrom(), '2027-02-01');
    assert.equal(alone().units, 2);
    assert.equal(alone({ pickDate: '2027-02-01' }).units, 1);
  });
  withEnv({ TRUSTED_TOTAL_ONE_SIZE: '0' }, () => {
    assert.equal(trustedTotalAlone(ALONE), false);
    assert.equal(alone().reason, 'unopposed');
    assert.equal(alone().units, 3);
  });
  withEnv({ TRUSTED_TOTAL_ALONE: '1', TRUSTED_TOTAL_ALONE_FROM: '2027-02-01' }, () => {
    // The switch does not run it before its first date.
    assert.equal(trustedTotalAlone(ALONE), false);
  });
});
