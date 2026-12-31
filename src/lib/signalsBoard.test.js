import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXCHANGE_GAP_MAX,
  FLOW_MIN_CASH,
  FLOW_MIN_TRADES,
  GROUP_KEEP,
  buildSignalRows,
  dayBucket,
  fmtLine,
  fmtOdds,
  fmtStart,
  liveTokens,
  planSignals,
  rowHeadline,
} from './signalsBoard.js';
import { fetchPolyMids } from './signalsLive.js';

const NOW = Date.parse('2026-12-31T16:30:00Z'); // 11:30 AM in the east
const at = (h) => new Date(NOW + h * 3600 * 1000).toISOString();

/** One NBA game with a moneyline, a spread and a total everywhere. */
function fixture(over = {}) {
  const game = {
    key: 'sas_cha', sport: 'NBA', away: 'San Antonio Spurs', home: 'Charlotte Hornets',
    awayProb: 60, homeProb: 40, drawProb: null, volume: 50000,
    awayTicketPct: 40, homeTicketPct: 60, awayMoneyPct: 70, homeMoneyPct: 30,
    totalTrades: 200, totalCash: 20000, whaleCount: 3, whaleCash: 6000,
    ticketDivergence: 30, priceChange: 3,
    allWhales: [
      { amount: 3000, side: 'BUY', outcome: 'Spurs', price: 60, ts: NOW - 3600000, marketType: 'ml' },
      { amount: 2000, side: 'BUY', outcome: 'Spurs', price: 59, ts: NOW - 7200000, marketType: 'ml' },
      { amount: 1000, side: 'BUY', outcome: 'Hornets', price: 41, ts: NOW - 7200000, marketType: 'ml' },
      { amount: 900, side: 'BUY', outcome: 'Over', price: 52, ts: NOW - 100000, marketType: 'total' },
    ],
    polySpread: { line: -3.5, outcomes: ['Spurs', 'Hornets'], probs: [52, 48], tokenIds: ['s0', 's1'], priceHistory: { points: [48, 50, 52], change: 4 } },
    polyTotal: { line: 207.5, outcomes: ['Over', 'Under'], probs: [49, 51], tokenIds: ['t0', 't1'], priceHistory: { points: [50, 49], change: -1 } },
    ...over.game,
  };
  const pinn = {
    awayTeam: 'San Antonio Spurs', homeTeam: 'Charlotte Hornets', commence: at(3), fairBook: 'pinnacle',
    opener: { away: -130, home: 110 }, current: { away: -150, home: 130 },
    history: [{ t: (NOW - 7200000) / 1000, away: -130, home: 110, max: 2000 }, { t: (NOW - 600000) / 1000, away: -150, home: 130, max: 6000 }],
    bestAway: -140, bestAwayBook: 'FanDuel', bestHome: 125, bestHomeBook: 'DraftKings',
    allBooks: { pinnacle: { away: -150, home: 130, name: 'Pinnacle' }, fanduel: { away: -140, home: 120, name: 'FanDuel' }, polymarket: { away: -150, home: 150, name: 'Polymarket' } },
    spreadOpener: { awayLine: -2.5, awayOdds: -110, homeLine: 2.5, homeOdds: -110 },
    spreadCurrent: { awayLine: -3.5, awayOdds: -108, homeLine: 3.5, homeOdds: -112 },
    spreadHistory: [{ t: 1, awayLine: -2.5, isMain: true }, { t: 2, awayLine: -3.5, isMain: true }],
    bestAwaySpread: { line: -3.5, odds: -105, book: 'FanDuel' }, bestHomeSpread: { line: 3.5, odds: -110, book: 'BetMGM' },
    allSpreadBooks: { pinnacle: { away: -108, home: -112, awayLine: -3.5, homeLine: 3.5, name: 'Pinnacle' } },
    totalOpener: { line: 208.5, overOdds: -110, underOdds: -110 },
    totalCurrent: { line: 207.5, overOdds: -110, underOdds: -110 },
    totalHistory: [{ t: 1, line: 208.5, isMain: true }, { t: 2, line: 207.5, isMain: true }],
    bestOver: { line: 207.5, odds: -108, book: 'FanDuel' }, bestUnder: { line: 207.5, odds: -105, book: 'DraftKings' },
    allTotalBooks: { pinnacle: { over: -110, under: -110, line: 207.5, name: 'Pinnacle' } },
    ...over.pinn,
  };
  const poly = {
    awayTeam: game.away, homeTeam: game.home, commence: pinn.commence,
    polyMl: { tokenIds: ['m0', 'm1'], token0IsAway: true },
    polySpread: game.polySpread, polyTotal: game.polyTotal,
    priceHistory: { points: [57, 58, 60] },
    ...over.poly,
  };
  return {
    games: [game],
    pinnacleHistory: { NBA: { sas_cha: pinn } },
    polyData: { NBA: { sas_cha: poly } },
    kalshiData: { NBA: { sas_cha: over.kalshi || {} } },
    now: NOW,
  };
}
const one = (over, extra = {}) => buildSignalRows({ ...fixture(over), ...extra })[0];

test('formats read the way a bettor writes them', () => {
  assert.equal(fmtOdds(-150), '\u2212150');
  assert.equal(fmtOdds(130), '+130');
  assert.equal(fmtLine(-3.5), '\u22123.5');
  assert.equal(fmtLine(0), 'PK');
  assert.equal(fmtStart(Date.parse('2026-12-31T23:00:00Z'), NOW), '6:00 PM');
  assert.match(fmtStart(Date.parse('2027-01-01T23:00:00Z'), NOW), /^Fri 6:00 PM$/);
});

test('a game is sorted into its day in eastern time', () => {
  assert.equal(dayBucket(NOW + 3600000, NOW), 'today');
  assert.equal(dayBucket(NOW - 3600000, NOW), 'live');
  assert.equal(dayBucket(NOW - 7 * 3600000, NOW), 'past');
  assert.equal(dayBucket(NOW + 20 * 3600000, NOW), 'tomorrow');
  assert.equal(dayBucket(NOW + 80 * 3600000, NOW), 'later');
});

test('moneyline: money against the crowd, a moving sharp line, big bets and a better book all count', () => {
  const r = one();
  const ml = r.reads.ml;
  assert.equal(ml.lean, 'away');
  assert.equal(ml.leanSide.label, 'Spurs ML');
  assert.deepEqual(ml.checks.map((c) => [c.id, c.met]), [['split', true], ['line', true], ['big', true], ['price', true]]);
  assert.equal(ml.bucket, 'strong');
  assert.deepEqual(rowHeadline(ml), { big: '70%', cap: 'of the money' });
  assert.equal(ml.big.by.away.n, 2);
});

test('a thin market gets no money split and leans on the line instead', () => {
  const r = one({ game: { totalTrades: FLOW_MIN_TRADES - 1, totalCash: FLOW_MIN_CASH * 5 } });
  const ml = r.reads.ml;
  assert.equal(ml.flow, null);
  assert.equal(ml.leanSide.moneyPct, null);
  assert.equal(ml.checks.find((c) => c.id === 'split').can, false);
  assert.equal(ml.lean, 'away');
});

test('an exchange price far from the sharp line is treated as a bad record', () => {
  const r = one({ game: { awayProb: 60 - EXCHANGE_GAP_MAX - 10, homeProb: 40 + EXCHANGE_GAP_MAX + 10 } });
  const ml = r.reads.ml;
  assert.equal(ml.leanSide.ex, null);
  assert.equal(ml.flow, null);
  assert.equal(ml.big.n, 0);
});

test('spread: reads the line move, the exchange and the best book, with no money split', () => {
  const sp = one().reads.spread;
  assert.equal(sp.lean, 'away');
  assert.equal(sp.leanSide.label, 'Spurs \u22123.5');
  assert.equal(sp.flow, null);
  assert.deepEqual(sp.checks.map((c) => [c.id, c.met]), [['line', true], ['exchange', true], ['big', false], ['price', true]]);
  assert.deepEqual(rowHeadline(sp), { big: '\u22123.5', cap: 'from \u22122.5' });
});

test('spread: an exchange trading another number is shown and not compared', () => {
  const sp = one({ game: { polySpread: { line: 1.5, outcomes: ['Spurs', 'Hornets'], probs: [80, 20], tokenIds: ['s0', 's1'], priceHistory: { points: [70, 80], change: 10 } } } }).reads.spread;
  assert.equal(sp.leanSide.exNear, false);
  const ex = sp.checks.find((c) => c.id === 'exchange');
  assert.equal(ex.can, false);
  assert.match(ex.text, /different number/);
});

test('total: leans with the line, and uses the exchange money split when there is one', () => {
  const plain = one().reads.total;
  assert.equal(plain.lean, 'under');
  assert.equal(plain.leanSide.label, 'Under 207.5');
  assert.equal(plain.checks.some((c) => c.id === 'split'), false);

  const flow = one({ kalshi: { totalTradeFlow: { overMoneyPct: 80, underMoneyPct: 20, overTicketPct: 45, underTicketPct: 55, tradeCount: 90, sampleCash: 9000 } } }).reads.total;
  assert.equal(flow.lean, 'over');
  assert.equal(flow.checks.find((c) => c.id === 'split').met, true);
  assert.equal(flow.flow.source, 'Kalshi');
});

test('a market nobody has posted is marked unavailable, not guessed', () => {
  const r = one({ game: { polySpread: null, polyTotal: null }, pinn: { spreadCurrent: null, spreadOpener: null, totalCurrent: null, totalOpener: null }, poly: { polySpread: null, polyTotal: null } });
  assert.equal(r.reads.spread.available, false);
  assert.equal(r.reads.total.available, false);
  assert.equal(r.reads.ml.available, true);
});

test('live exchange prices replace the published ones, on all three markets', () => {
  const f = fixture();
  const base = buildSignalRows(f)[0];
  assert.deepEqual(liveTokens([base]), ['m0', 's0', 't0']);
  const r = buildSignalRows({ ...f, live: { m0: 0.63, s0: 0.55, t0: 0.47 } })[0];
  assert.equal(r.reads.ml.leanSide.ex, 63);
  assert.equal(r.reads.ml.leanSide.exLive, true);
  assert.equal(r.reads.ml.books.find((b) => b.key === 'polymarket').live, true);
  assert.equal(r.reads.spread.leanSide.ex, 55);
  assert.equal(r.reads.total.sides.find((s) => s.key === 'over').ex, 47);
  // A live price never changes which side a game leans to or how strong it is.
  for (const m of ['ml', 'spread', 'total']) {
    assert.equal(r.reads[m].lean, base.reads[m].lean);
    assert.equal(r.reads[m].met, base.reads[m].met);
  }
});

test('the list filters by several sports at once and folds long groups', () => {
  const f = fixture();
  const rows = [];
  for (let i = 0; i < GROUP_KEEP + 5; i += 1) {
    const r = buildSignalRows(f)[0];
    rows.push({ ...r, key: `NBA_${i}`, startMs: r.startMs + i * 60000 });
  }
  const nhl = { ...rows[0], key: 'NHL_x', sport: 'NHL' };
  const cbb = { ...rows[0], key: 'CBB_x', sport: 'CBB' };
  const all = [...rows, nhl, cbb];

  const every = planSignals(all, { market: 'ml', day: 'today', now: NOW });
  assert.equal(every.summary.games, all.length);
  assert.deepEqual(every.sportCounts, { NBA: GROUP_KEEP + 5, NHL: 1, CBB: 1 });
  assert.equal(every.groups[0].id, 'strong');
  assert.equal(every.groups[0].rows.length, GROUP_KEEP);
  assert.equal(every.groups[0].folded.length, all.length - GROUP_KEEP);

  const two = planSignals(all, { market: 'ml', day: 'today', sports: new Set(['NHL', 'CBB']), now: NOW });
  assert.equal(two.summary.games, 2);
  assert.deepEqual(two.groups[0].rows.map((r) => r.sport).sort(), ['CBB', 'NHL']);
  // The chips still count every sport for the day.
  assert.equal(two.sportCounts.NBA, GROUP_KEEP + 5);

  const byTime = planSignals(all, { market: 'ml', day: 'today', sort: 'time', now: NOW });
  assert.deepEqual(byTime.groups.map((g) => g.id), ['rest']);
});

test('the live price request asks the exchange once for every token', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({ a: '0.61', b: 'nope', c: '1' }) };
  };
  const out = await fetchPolyMids(['a', 'b', 'a', 'c'], { fetchImpl });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, [{ token_id: 'a' }, { token_id: 'b' }, { token_id: 'c' }]);
  assert.deepEqual(out, { a: 0.61 });
});
