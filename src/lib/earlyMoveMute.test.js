import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EARLY_MOVE_FROM,
  EARLY_MOVE_MUTED_BY,
  applyEarlyMoveMute,
  decideEarlyMove,
  earlyMoveMuted,
  earlyMoveRead,
  earlyMoveStamp,
  isEarlyMoveLive,
  isEarlyMoveRead,
} from './earlyMoveMute.js';

const DAY = EARLY_MOVE_FROM;
const T0 = 1_800_000_000; // seconds
const HOUR = 3600;
const COMMENCE_MS = (T0 + 30 * HOUR) * 1000;
const NOW_MS = (T0 + 20 * HOUR) * 1000;

function near(a, b, eps = 1e-9) {
  assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
}

/** A spread tape: [hours after T0, home line, home odds, away odds, limit]. */
function spreadGame(rows, extra = {}) {
  return {
    commence: new Date(COMMENCE_MS).toISOString(),
    spreadHistory: rows.map(([h, homeLine, homeOdds, awayOdds, max]) => ({
      t: T0 + h * HOUR, homeLine, awayLine: -homeLine, homeOdds, awayOdds, fairBook: 'pinnacle', max, isMain: true,
    })),
    ...extra,
  };
}

function totalGame(rows, extra = {}) {
  return {
    commence: new Date(COMMENCE_MS).toISOString(),
    totalHistory: rows.map(([h, line, overOdds, underOdds, max]) => ({
      t: T0 + h * HOUR, line, overOdds, underOdds, fairBook: 'pinnacle', max, isMain: true,
    })),
    ...extra,
  };
}

test('live on spreads and totals in the five sports, read only on moneylines', () => {
  assert.equal(isEarlyMoveLive(DAY, 'NBA', 'SPREAD'), true);
  assert.equal(isEarlyMoveLive(DAY, 'NHL', 'TOTAL'), true);
  assert.equal(isEarlyMoveLive(DAY, 'NCAAB', 'spreads'), true);
  assert.equal(isEarlyMoveLive(DAY, 'CFB', 'ML'), false);
  assert.equal(isEarlyMoveRead(DAY, 'CFB', 'ML'), true);
  assert.equal(isEarlyMoveLive(DAY, 'MLB', 'TOTAL'), false);
  assert.equal(isEarlyMoveLive(DAY, 'WNBA', 'SPREAD'), false);
  assert.equal(isEarlyMoveLive('2026-12-08', 'NBA', 'SPREAD'), false);
  assert.equal(isEarlyMoveLive(null, 'NBA', 'SPREAD'), false);
});

test('a line that moved a point against the side at low limits reads −3.3 in the NBA', () => {
  // Home opens −3 at a 1,000 limit and is −2 before the limit goes to 5,000.
  const g = spreadGame([
    [0, -3, -110, -110, 1000],
    [2, -2, -110, -110, 1000],
    [10, -2, -110, -110, 5000],
    [12, -2, -110, -110, 5000],
  ]);
  const home = earlyMoveRead(g, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: NOW_MS });
  near(home.lo, -3.3);
  near(home.hi, 0);
  assert.equal(home.n, 4);
  assert.equal(home.limit, 5000);
  const away = earlyMoveRead(g, { market: 'SPREAD', side: 'away', sport: 'NBA', nowMs: NOW_MS });
  near(away.lo, 3.3);
});

test('the same move after the limit is up is late, not early', () => {
  const g = spreadGame([
    [0, -3, -110, -110, 1000],
    [10, -3, -110, -110, 5000],
    [12, -2, -110, -110, 5000],
  ]);
  const home = earlyMoveRead(g, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: NOW_MS });
  near(home.lo, 0);
  near(home.hi, -3.3);
});

test('a limit at 80% of the newest one is already full', () => {
  const g = spreadGame([
    [0, -3, -110, -110, 4000],
    [2, -2, -110, -110, 4000],
    [10, -2, -110, -110, 5000],
  ]);
  const home = earlyMoveRead(g, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: NOW_MS });
  near(home.lo, 0);
  near(home.hi, -3.3);
});

test('before the limit goes up nothing is early', () => {
  const g = spreadGame([
    [0, -3, -110, -110, 1000],
    [2, -2, -110, -110, 1000],
    [4, -1.5, -110, -110, 1000],
  ]);
  const home = earlyMoveRead(g, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: NOW_MS });
  near(home.lo, 0);
  near(home.hi, -1.5 * 3.3);
});

test('price alone moves the read, and an NHL puck line is price only', () => {
  const g = spreadGame([
    [0, -1.5, 150, -170, 500],
    [2, -1.5, 170, -190, 500],
    [10, -1.5, 170, -190, 3000],
  ]);
  const home = earlyMoveRead(g, { market: 'SPREAD', side: 'home', sport: 'NHL', nowMs: NOW_MS });
  const p = (o) => (o < 0 ? -o / (-o + 100) : 100 / (o + 100));
  const share = (h, a) => 100 * p(h) / (p(h) + p(a));
  near(home.lo, share(170, -190) - share(150, -170));
  assert.ok(home.lo < -1);
});

test('totals: a total that drops is against the over and for the under', () => {
  const g = totalGame([
    [0, 224.5, -110, -110, 500],
    [3, 223.5, -110, -110, 500],
    [9, 223.5, -110, -110, 3000],
  ]);
  const over = earlyMoveRead(g, { market: 'TOTAL', side: 'over', sport: 'NBA', nowMs: NOW_MS });
  const under = earlyMoveRead(g, { market: 'TOTAL', side: 'under', sport: 'NBA', nowMs: NOW_MS });
  near(over.lo, -2.2);
  near(under.lo, 2.2);
});

test('alt lines, later prints, and prints inside 15 minutes are not read', () => {
  const g = spreadGame([
    [0, -3, -110, -110, 1000],
    [2, -2, -110, -110, 1000],
    [10, -2, -110, -110, 5000],
    [25, -6, -110, -110, 5000], // after now
    [29.9, -9, -110, -110, 5000], // inside the freeze
  ]);
  g.spreadHistory.push({
    t: T0 + 3 * HOUR, homeLine: -7, awayLine: 7, homeOdds: 250, awayOdds: -300, fairBook: 'pinnacle', max: 1000, isMain: false,
  });
  const home = earlyMoveRead(g, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: NOW_MS });
  near(home.lo, -3.3);
  assert.equal(home.n, 3);
  // Read after the game started: the prints stop at the lock.
  const late = earlyMoveRead(g, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: COMMENCE_MS + HOUR * 1000 });
  assert.equal(late.n, 4);
});

test('the main line as it stands now is the newest print', () => {
  const g = spreadGame([
    [0, -3, -110, -110, 1000],
    [2, -2.5, -110, -110, 1000],
  ], { spreadCurrent: { homeLine: -2, awayLine: 2, homeOdds: -110, awayOdds: -110, max: 5000, isMain: true } });
  const home = earlyMoveRead(g, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: NOW_MS });
  assert.equal(home.n, 3);
  assert.equal(home.limit, 5000);
  near(home.lo, -3.3);
});

test('a print with no limit of its own takes the limit in force on the moneyline tape', () => {
  const g = spreadGame([
    [0, -3, -110, -110, null],
    [2, -2, -110, -110, null],
    [10, -2, -110, -110, null],
  ], {
    history: [
      { t: T0 - HOUR, away: 120, home: -140, maxSpread: 1000 },
      { t: T0 + 9 * HOUR, away: 120, home: -140, maxSpread: 5000 },
    ],
  });
  const home = earlyMoveRead(g, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: NOW_MS });
  near(home.lo, -3.3);
  assert.equal(home.limit, 5000);
});

test('no read: short tape, no limits, no game, unknown sport', () => {
  const two = spreadGame([[0, -3, -110, -110, 1000], [2, -2, -110, -110, 5000]]);
  assert.equal(earlyMoveRead(two, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: NOW_MS }), null);
  const noLimit = spreadGame([[0, -3, -110, -110, null], [2, -2, -110, -110, null], [4, -2, -110, -110, null]]);
  assert.equal(earlyMoveRead(noLimit, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: NOW_MS }), null);
  assert.equal(earlyMoveRead(null, { market: 'SPREAD', side: 'home', sport: 'NBA', nowMs: NOW_MS }), null);
  const g = spreadGame([[0, -3, -110, -110, 1000], [2, -2, -110, -110, 1000], [10, -2, -110, -110, 5000]]);
  assert.equal(earlyMoveRead(g, { market: 'SPREAD', side: 'home', sport: 'MLB', nowMs: NOW_MS }), null);
});

test('moneyline read is the no-vig share', () => {
  const g = {
    commence: new Date(COMMENCE_MS).toISOString(),
    history: [
      { t: T0, away: 100, home: -120, maxMoneyLine: 500 },
      { t: T0 + 2 * HOUR, away: -120, home: 100, maxMoneyLine: 500 },
      { t: T0 + 9 * HOUR, away: -120, home: 100, maxMoneyLine: 4000 },
    ],
  };
  const home = earlyMoveRead(g, { market: 'ML', side: 'home', sport: 'NFL', nowMs: NOW_MS });
  const away = earlyMoveRead(g, { market: 'ML', side: 'away', sport: 'NFL', nowMs: NOW_MS });
  assert.ok(home.lo < -4);
  near(home.lo, -away.lo);
});

test('1+ against on a staked spread or total goes to 0', () => {
  const p = applyEarlyMoveMute({
    units: 3, pickDate: DAY, sport: 'NBA', market: 'SPREAD', read: { lo: -1, hi: 0.4, n: 6 },
  });
  assert.equal(p.action, 'MUTE');
  assert.equal(p.units, 0);
  assert.equal(p.unitsPre, 3);
  assert.equal(p.mutedBy, EARLY_MOVE_MUTED_BY);
  assert.equal(earlyMoveMuted(p), true);
  const t = applyEarlyMoveMute({
    units: 1, pickDate: DAY, sport: 'NHL', market: 'TOTAL', read: { lo: -4.2, hi: 0, n: 9 },
  });
  assert.equal(t.units, 0);
});

test('under a point against, flat, for us, and no read all stay', () => {
  for (const lo of [-0.99, 0, 2.5]) {
    const p = applyEarlyMoveMute({
      units: 3, pickDate: DAY, sport: 'NBA', market: 'SPREAD', read: { lo, hi: 0, n: 5 },
    });
    assert.equal(p.action, 'PASS');
    assert.equal(p.reason, 'not_against');
    assert.equal(p.units, 3);
  }
  const none = applyEarlyMoveMute({ units: 3, pickDate: DAY, sport: 'NBA', market: 'SPREAD', read: null });
  assert.equal(none.action, 'PASS');
  assert.equal(none.reason, 'no_tape');
  assert.equal(none.units, 3);
});

test('a moneyline is read and never changed', () => {
  const p = applyEarlyMoveMute({
    units: 4, pickDate: DAY, sport: 'NBA', market: 'ML', read: { lo: -5, hi: 0, n: 8 },
  });
  assert.equal(p.action, 'PASS');
  assert.equal(p.reason, 'moneyline_left');
  assert.equal(p.units, 4);
});

test('manual stake, operator kill, a 0u card, other sports, and earlier days stay', () => {
  const read = { lo: -3, hi: 0, n: 8 };
  const manual = applyEarlyMoveMute({ units: 5, pickDate: DAY, sport: 'NBA', market: 'SPREAD', read, manual: true });
  assert.equal(manual.units, 5);
  assert.equal(manual.reason, 'manual_stake');
  const killed = applyEarlyMoveMute({ units: 0, pickDate: DAY, sport: 'NBA', market: 'SPREAD', read, killed: true });
  assert.equal(killed.action, 'PASS');
  assert.equal(killed.reason, 'operator_kill');
  const zero = applyEarlyMoveMute({ units: 0, pickDate: DAY, sport: 'NBA', market: 'SPREAD', read });
  assert.equal(zero.action, 'PASS');
  assert.equal(zero.reason, 'against_no_stake');
  const mlb = applyEarlyMoveMute({ units: 3, pickDate: DAY, sport: 'MLB', market: 'TOTAL', read });
  assert.equal(mlb.action, 'EXEMPT');
  assert.equal(mlb.units, 3);
  const early = applyEarlyMoveMute({ units: 3, pickDate: '2026-12-08', sport: 'NBA', market: 'SPREAD', read });
  assert.equal(early.action, 'EXEMPT');
  assert.equal(early.units, 3);
});

test('EARLY_MOVE_STAKES=0 stamps and moves no stake', () => {
  const prev = process.env.EARLY_MOVE_STAKES;
  process.env.EARLY_MOVE_STAKES = '0';
  try {
    const p = applyEarlyMoveMute({
      units: 3, pickDate: DAY, sport: 'NBA', market: 'SPREAD', read: { lo: -2, hi: 0, n: 5 },
    });
    assert.equal(p.action, 'PASS');
    assert.equal(p.units, 3);
    assert.equal(p.shadow, true);
    assert.equal(earlyMoveStamp(p).v8_earlyMoveReason, 'against_stamp_only');
  } finally {
    if (prev == null) delete process.env.EARLY_MOVE_STAKES;
    else process.env.EARLY_MOVE_STAKES = prev;
  }
});

test('decide reads the tape and the stamp carries the read', () => {
  const g = spreadGame([
    [0, -3, -110, -110, 1000],
    [2, -2, -110, -110, 1000],
    [10, -2, -110, -110, 5000],
  ]);
  const home = decideEarlyMove({
    units: 3, pickDate: DAY, sport: 'NBA', market: 'SPREAD', side: 'home', pinnGame: g, nowMs: NOW_MS,
  });
  assert.equal(home.action, 'MUTE');
  assert.equal(home.units, 0);
  assert.deepEqual(earlyMoveStamp(home), {
    v8_earlyMoveAction: 'MUTE',
    v8_earlyMoveReason: 'against',
    v8_earlyMoveLo: -3.3,
    v8_earlyMoveHi: 0,
    v8_earlyMoveN: 3,
    v8_unitsPreEarlyMove: 3,
  });
  const away = decideEarlyMove({
    units: 3, pickDate: DAY, sport: 'NBA', market: 'SPREAD', side: 'away', pinnGame: g, nowMs: NOW_MS,
  });
  assert.equal(away.action, 'PASS');
  assert.equal(away.units, 3);
  const off = decideEarlyMove({
    units: 3, pickDate: DAY, sport: 'MLB', market: 'SPREAD', side: 'home', pinnGame: g, nowMs: NOW_MS,
  });
  assert.deepEqual(earlyMoveStamp(off), {});
});
