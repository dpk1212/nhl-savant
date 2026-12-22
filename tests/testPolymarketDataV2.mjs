/**
 * Polymarket Data API v2 for the market fetch.
 * v1 trades and live volume went 410 on 2026-11-02, CLOB price history on
 * 2026-12-10, and the fetch wrote zeros without a failed run.
 * Run: node tests/testPolymarketDataV2.mjs
 */
import {
  TRADE_PAGE_SIZE,
  createV2Client,
  feedReport,
  fetchMarketTrades,
  lastHourRows,
  liveVolumeTotal,
  moneylineSplit,
  priceHistoryRows,
  soccerSplit,
  tradeFromV2,
  tradesFromV2,
  whaleMarketTags,
} from '../scripts/lib/polymarketDataV2.js';
import { polySteamForSide, polySteamPcts } from '../src/lib/polySteam.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const eq = (got, want, msg) => assert(
  JSON.stringify(got) === JSON.stringify(want),
  `${msg}: want ${JSON.stringify(want)} got ${JSON.stringify(got)}`,
);

const AWAY = '111';
const HOME = '222';
const v2Trade = (over = {}) => ({
  proxy_wallet: '0xAbC', side: 'BUY', token_id: AWAY, condition_id: '0xC0ND',
  size: 100, price: 0.5, timestamp: 1797959450, title: 'Raptors vs. Wizards',
  outcome: 'Raptors', outcome_index: 0, name: 'trader', pseudonym: 'Quiet-Fox', ...over,
});

// ── Price history ────────────────────────────────────────────────────────
{
  const body = {
    data: [
      { timestamp: 1000 + 7200, price: 0.6, resolution_seconds: 0 },
      { timestamp: 1000, price: 0.5, resolution_seconds: 60 },
      { timestamp: 1000 + 3000, price: 0.55, resolution_seconds: 60 },
      { timestamp: 1000 + 5000, price: 0.58, resolution_seconds: 60 },
      { timestamp: 1000 + 60, price: null },
      { timestamp: 1000 + 120, price: 0 },
      { timestamp: null, price: 0.5 },
    ],
    pagination: { has_more: false, next_cursor: null },
  };
  const rows = priceHistoryRows(body);
  eq(rows, [{ t: 1000, p: 0.5 }, { t: 4000, p: 0.55 }, { t: 6000, p: 0.58 }, { t: 8200, p: 0.6 }], 'price rows oldest first, bad rows dropped');
  eq(lastHourRows(rows), [{ t: 6000, p: 0.58 }, { t: 8200, p: 0.6 }], 'last hour cut from the day');
  eq(priceHistoryRows({ history: [{ t: 5, p: 0.4 }] }), [{ t: 5, p: 0.4 }], 'old CLOB shape still reads');
  eq(priceHistoryRows(null), [], 'no body is no rows');
  eq(lastHourRows([]), [], 'no rows is no hour');

  // The steam a tennis card reads: same numbers from v2 rows as from the
  // retired CLOB rows.
  const clobDay = [{ t: 1000, p: 0.5 }, { t: 4000, p: 0.55 }, { t: 6000, p: 0.58 }, { t: 8200, p: 0.6 }];
  const clobHour = [{ t: 6000, p: 0.58 }, { t: 8200, p: 0.6 }];
  const want = polySteamPcts(clobDay, clobHour);
  const got = polySteamPcts(rows, lastHourRows(rows));
  eq(got, want, 'steam from v2 rows matches the old series');
  assert(got && got.sinceOpenPct > 0 && got.lastHourPct > 0, 'a price that rose is a shorten on that side');
  const other = polySteamPcts(rows, lastHourRows(rows), { complement: true });
  assert(other.sinceOpenPct < 0, 'and a move against on the other side');
  assert(polySteamForSide({ away: got, home: other }, 'home').sinceOpenPct < 0, 'the side reads its own row');
  assert(polySteamPcts(priceHistoryRows({ data: [] }), []) === null, 'no history is a missing steam, not a move');
}

// ── Trade rows ───────────────────────────────────────────────────────────
{
  const t = tradeFromV2(v2Trade());
  eq(t, {
    proxyWallet: '0xAbC', side: 'BUY', size: 100, price: 0.5, timestamp: 1797959450,
    title: 'Raptors vs. Wizards', outcome: 'Raptors', outcomeIndex: 0, name: 'trader',
    pseudonym: 'Quiet-Fox', conditionId: '0xc0nd', tokenId: AWAY,
  }, 'v2 trade in the old field names');
  assert(tradeFromV2({ side: 'BUY', price: 0.5 }) === null, 'a row with no size is dropped');
  eq(tradesFromV2({ data: [v2Trade(), null, { size: 'x' }] }).length, 1, 'bad rows dropped');
  eq(tradesFromV2({ error: 'Data API v1 has been retired' }), [], 'an error body is no trades');
}

// ── Trade paging ─────────────────────────────────────────────────────────
{
  const seen = [];
  const pages = {
    '': { data: [v2Trade(), v2Trade()], pagination: { has_more: true, next_cursor: 'c1' } },
    c1: { data: [v2Trade()], pagination: { has_more: true, next_cursor: 'c2' } },
    c2: { data: [v2Trade({ side: 'SELL' })], pagination: { has_more: false, next_cursor: null } },
  };
  const getJson = async (path) => {
    seen.push(path);
    const q = new URLSearchParams(path.split('?')[1]);
    return pages[q.get('cursor') || ''];
  };
  const got = await fetchMarketTrades(getJson, '0xC0ND');
  eq(got.trades.length, 4, 'all pages read');
  eq([got.capped, got.partial], [false, false], 'walk ended on a null cursor');
  assert(seen.length === 3, `three calls, got ${seen.length}`);
  assert(seen.every((p) => p.startsWith('/trades?') && new URLSearchParams(p.split('?')[1]).get('condition') === '0xC0ND'),
    'the market filter is sent on every page');
  assert(new URLSearchParams(seen[0].split('?')[1]).get('limit') === String(TRADE_PAGE_SIZE), 'full page size asked');
  assert(!seen.some((p) => /offset=|eventId=/.test(p)), 'no offset and no event filter with a market filter');

  // A short page with a cursor still has more: has_more is exact, length is not.
  const cappedGet = async () => ({ data: [v2Trade()], pagination: { has_more: true, next_cursor: 'again' } });
  const capped = await fetchMarketTrades(cappedGet, '0xC0ND', { maxPages: 3 });
  eq([capped.trades.length, capped.capped], [3, true], 'page cap stops the walk and says so');

  // A later page that fails keeps what was read.
  let n = 0;
  const flaky = async () => {
    n += 1;
    if (n === 2) throw new Error('HTTP 408');
    return { data: [v2Trade()], pagination: { has_more: true, next_cursor: 'x' } };
  };
  const part = await fetchMarketTrades(flaky, '0xC0ND');
  eq([part.trades.length, part.partial], [1, true], 'a failed later page keeps the first');

  // A first page that fails is a failure, not an empty market.
  let threw = false;
  try {
    await fetchMarketTrades(async () => { throw new Error('HTTP 410'); }, '0xC0ND');
  } catch { threw = true; }
  assert(threw, 'first page failure throws');
}

// ── Moneyline split ──────────────────────────────────────────────────────
{
  const trades = tradesFromV2({
    data: [
      v2Trade({ token_id: AWAY, size: 100, price: 0.5 }),              // $50 away
      v2Trade({ token_id: AWAY, size: 100, price: 0.5 }),              // $50 away
      v2Trade({ token_id: HOME, size: 1000, price: 0.3, outcome: 'Wizards' }), // $300 home
      v2Trade({ token_id: AWAY, size: 5000, price: 0.5, side: 'SELL' }), // a sale is not a ticket
      v2Trade({ token_id: '999', size: 5000, price: 0.5, outcome: 'Over' }), // another market's token
      v2Trade({ token_id: HOME, size: 0, price: 0.3 }),                 // nothing traded
    ],
  });
  const split = moneylineSplit(trades, { awayToken: AWAY, homeToken: HOME });
  eq(split, {
    totalCash: 400, awayMoneyPct: 25, homeMoneyPct: 75,
    awayTicketPct: 66.7, homeTicketPct: 33.3, ticketCount: 3,
  }, 'tickets and money from taker buys of the two sides only');
  const flipped = moneylineSplit(trades, { awayToken: HOME, homeToken: AWAY });
  eq([flipped.awayMoneyPct, flipped.homeTicketPct], [75, 66.7], 'the away token decides the side, not the outcome name');
  const none = moneylineSplit([], { awayToken: AWAY, homeToken: HOME });
  eq(none, {
    totalCash: 0, awayMoneyPct: null, homeMoneyPct: null, awayTicketPct: null, homeTicketPct: null, ticketCount: 0,
  }, 'no trades is no split, not 0% each');
  eq(moneylineSplit(trades, { awayToken: AWAY, homeToken: null }).ticketCount, 0, 'no token pair is no split');
  eq(moneylineSplit(trades, { awayToken: AWAY, homeToken: AWAY }).ticketCount, 0, 'one token twice is no split');
}

// ── Soccer split ─────────────────────────────────────────────────────────
{
  const yes = (size, price) => tradeFromV2(v2Trade({ outcome: 'Yes', outcome_index: 0, size, price }));
  const no = (size, price) => tradeFromV2(v2Trade({ outcome: 'No', outcome_index: 1, size, price }));
  const split = soccerSplit({
    away: [yes(100, 0.5), no(1000, 0.5)],
    home: [yes(100, 0.25), yes(100, 0.25)],
    draw: [yes(100, 1 / 4)],
  });
  eq(split, {
    totalCash: 125, awayMoneyPct: 40, homeMoneyPct: 40, drawMoneyPct: 20,
    awayTicketPct: 25, homeTicketPct: 50, drawTicketPct: 25, ticketCount: 4,
  }, 'a buy of Yes is a ticket on that result; a buy of No is left out');
  eq(soccerSplit({}).ticketCount, 0, 'no trades is no split');
  assert(soccerSplit({}).drawMoneyPct === null, 'draw percent is null with no trades');
}

// ── Live volume ──────────────────────────────────────────────────────────
{
  eq(liveVolumeTotal({ data: { taker_volume_total: 163458.16, conditions: [] } }), 163458.16, 'v2 live volume');
  eq(liveVolumeTotal([{ total: 12 }]), 12, 'v1 shape still reads');
  eq(liveVolumeTotal({ error: 'retired' }), null, 'an error body is no volume');
  eq(liveVolumeTotal(null), null, 'no body is no volume');
}

// ── Whale market tags ────────────────────────────────────────────────────
{
  const markets = [
    { conditionId: '0xML', sportsMarketType: 'moneyline', question: 'Raptors vs. Wizards' },
    { conditionId: '0xSP', sportsMarketType: 'spreads', groupItemTitle: 'Spread -1.5' },
    { conditionId: '0xTO', sportsMarketType: 'totals', groupItemTitle: 'O/U 221.5' },
    { conditionId: '0xPR', sportsMarketType: 'assists', groupItemTitle: 'Jamal Shead: Assists O/U 5.5' },
    { conditionId: '0x1H', sportsMarketType: 'first_half_spreads', groupItemTitle: '1H Spread -0.5' },
    { conditionId: '0xTT', sportsMarketType: 'team_totals', groupItemTitle: 'Wizards O/U 110.5' },
    { conditionId: '0x2M', sportsMarketType: 'first_half_moneyline', groupItemTitle: '1H Moneyline' },
    // No market type on the row: read the title.
    { conditionId: '0xS2', groupItemTitle: 'Spread: Wizards (-1.5)' },
    { conditionId: '0xS3', groupItemTitle: '1Q Spread: Wizards (-0.5)', slug: 'nba-tor-was-1q-spread' },
    { conditionId: '0xT2', question: 'Raptors vs. Wizards: O/U 221.5' },
    { conditionId: '0xXX', question: 'Will the fight go the distance?' },
    { question: 'no condition id' },
  ];
  const tags = whaleMarketTags(markets, ['0xml', null]);
  eq([...tags.entries()], [
    ['0xml', 'ml'], ['0xsp', 'spread'], ['0xto', 'total'], ['0xpr', 'other'], ['0x1h', 'other'],
    ['0xtt', 'other'], ['0x2m', 'other'], ['0xs2', 'spread'], ['0xs3', 'other'], ['0xt2', 'total'], ['0xxx', 'other'],
  ], 'each market named; props, halves and team totals are other');
  // Soccer: three match-result markets, all moneyline.
  const soc = whaleMarketTags([{ conditionId: '0xA' }, { conditionId: '0xH' }, { conditionId: '0xD' }], ['0xA', '0xH', '0xD']);
  eq([...soc.values()], ['ml', 'ml', 'ml'], 'the picked match-winner markets are ml');
  assert(whaleMarketTags(markets, ['0xml']).get('0xnotlisted') === undefined, 'an unknown market has no tag');
}

// ── The client: pacing, rate limit, tally, report ────────────────────────
function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { t += ms; } };
}
const res = (status, body, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
  json: async () => {
    if (body === undefined) throw new Error('not json');
    return body;
  },
});

{
  // Starts in one bucket stay a gap apart; buckets do not wait on each other.
  const clock = fakeClock();
  const starts = [];
  const client = createV2Client(async (url) => { starts.push([url.split('/v2')[1].split('?')[0], clock.now()]); return res(200, { data: [] }); }, clock);
  await client.get('prices', '/prices-history?token_id=1');
  await client.get('prices', '/prices-history?token_id=2');
  await client.get('prices', '/prices-history?token_id=3');
  await client.get('trades', '/trades?condition=0x1');
  await client.get('whales', '/trades?eventId=1');
  const at = (path) => starts.filter(([p]) => p === path).map(([, t]) => t);
  eq(at('/prices-history'), [0, 60, 120], 'price calls start 60ms apart');
  eq(at('/trades'), [120, 160], 'the trade bucket does not wait on prices; trade and whale calls share one 40ms bucket');
  eq(client.health.prices, { calls: 3, failed: 0, statuses: {}, lastError: null }, 'a clean run tallies no failures');
  eq(feedReport(client.health), [], 'and reports nothing');
}

{
  // The retired address: every call 410. The run must say so.
  const clock = fakeClock();
  const seenHeaders = [];
  const client = createV2Client(async (url, opts) => {
    seenHeaders.push(opts?.headers?.['User-Agent'] || '');
    return res(410, { error: 'Data API v1 has been retired' });
  }, clock);
  for (let i = 0; i < 4; i++) {
    let threw = null;
    try { await client.get('trades', '/trades?condition=0x1'); } catch (e) { threw = e; }
    assert(threw && threw.status === 410, 'a 410 throws with its status');
  }
  assert(seenHeaders.every((ua) => ua.includes('Mozilla')), 'a browser User-Agent is sent');
  const report = feedReport(client.health);
  assert(report.length === 1 && report[0].level === 'error', `a dead call is an error line, got ${JSON.stringify(report)}`);
  assert(/every call failed \(4 of 4\)/.test(report[0].text), `says all failed: ${report[0].text}`);
  assert(/HTTP 410 x4/.test(report[0].text) && /retired or moved/.test(report[0].text), `names the status: ${report[0].text}`);
  assert(/Data API v1 has been retired/.test(report[0].text), 'and carries the service message');
  assert(/tickets and money/.test(report[0].text), 'and says what the site loses');
}

{
  // A rate limit waits for Retry-After and tries again; that is not a failure.
  const clock = fakeClock();
  let n = 0;
  const client = createV2Client(async () => {
    n += 1;
    return n === 1 ? res(429, { error: 'slow down' }, { 'retry-after': '2' }) : res(200, { data: [1] });
  }, clock);
  const body = await client.get('prices', '/prices-history?token_id=1');
  eq(body, { data: [1] }, 'the retry returns the body');
  assert(clock.now() >= 2000, `waited for Retry-After, clock at ${clock.now()}`);
  eq([client.health.prices.calls, client.health.prices.failed], [1, 0], 'one call, no failure');

  // A rate limit that does not clear is a failure after two retries.
  const stuck = createV2Client(async () => res(429, { error: 'slow down' }), fakeClock());
  let threw = null;
  try { await stuck.get('prices', '/prices-history?token_id=1'); } catch (e) { threw = e; }
  assert(threw && threw.status === 429, 'a stuck rate limit throws');
  eq(stuck.health.prices.statuses, { 429: 1 }, 'and is tallied once');
}

{
  // One timeout in a busy run is a warning. A quarter of the calls is an error.
  const mk = (calls, failed, statuses) => ({ volume: { calls, failed, statuses, lastError: 'HTTP 408 /live-volume' } });
  const few = feedReport(mk(100, 3, { 408: 3 }));
  eq([few.length, few[0].level], [1, 'warning'], 'a few failures warn');
  assert(!/retired/.test(few[0].text), 'a timeout is not called retired');
  const many = feedReport(mk(100, 25, { 408: 25 }));
  eq(many[0].level, 'error', 'a quarter failing is an error');
  assert(!/retired/.test(many[0].text), 'timeouts at scale are still not called retired');
  const net = feedReport({ prices: { calls: 2, failed: 2, statuses: { network: 2 }, lastError: 'network /prices-history: fetch failed' } });
  assert(net[0].level === 'error' && /network x2/.test(net[0].text), 'a network failure is named');
  eq(feedReport({ prices: { calls: 0, failed: 0, statuses: {} } }), [], 'no calls is no report');
}

{
  // A body that is not JSON, and a fetch that throws, are failures.
  const bad = createV2Client(async () => res(200, undefined), fakeClock());
  let threw = false;
  try { await bad.get('volume', '/live-volume?id=1'); } catch { threw = true; }
  assert(threw && bad.health.volume.failed === 1, 'a body that is not JSON fails');
  const down = createV2Client(async () => { throw new Error('fetch failed'); }, fakeClock());
  threw = false;
  try { await down.get('volume', '/live-volume?id=1'); } catch { threw = true; }
  eq(down.health.volume.statuses, { network: 1 }, 'a thrown fetch is tallied as network');
}

console.log('testPolymarketDataV2: ok');
