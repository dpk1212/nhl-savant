/**
 * Polymarket Data API v2 for the market fetch.
 *
 * Data API v1 (`/trades`, `/live-volume`) has answered HTTP 410 since
 * 2026-11-02, and the CLOB `/prices-history` since 2026-12-10. The fetch
 * caught both and wrote zeros, so every run reported success while:
 *   - no game had Polymarket tickets, money, whale trades or live volume;
 *   - from Dec 10 no game had a price line or a 1-hour move, and tennis and
 *     esports, which have no book tape, had no steam reading at all.
 *
 * v2 is one envelope, `{ data, pagination: { has_more, next_cursor } }`,
 * cursor pages only, snake_case rows. Rows are mapped back to the field
 * names the fetch, the chart and the steam math already read.
 *
 * Two things change on purpose.
 *
 * The split is the match-winner market only. The old call read every trade
 * on the event, so player props, spreads and totals were counted as
 * moneyline tickets, and a trade it could not place went to the away team.
 * A ticket is a taker buy of one side's token. A sale is not a ticket.
 *
 * A dead call is reported. Each call is counted, and a call that fails on
 * a quarter of its games or more prints a GitHub `::error::` line.
 */

import { isNonFullGameTotalMarket, isPeriodOrSegmentMarket } from './totalMarketFilter.js';

export const DATA_V2 = 'https://data-api.polymarket.com/v2';

/** v2 caps a trade page at 1,000 rows. */
export const TRADE_PAGE_SIZE = 1000;
/** Newest 10,000 trades of one market. A busy moneyline stays under it. */
export const TRADE_MAX_PAGES = 10;

/**
 * Milliseconds between request starts, per limit bucket. The published
 * limits are 300 per 10s on /v2/trades, 200 per 10s on /v2/prices-history
 * and 800 per 10s across /v2. These run at about 80% of each.
 */
export const V2_GAP_MS = { trades: 40, prices: 60, other: 20 };
const BUCKET_OF = { trades: 'trades', whales: 'trades', prices: 'prices', volume: 'other' };

const RATE_LIMIT_RETRIES = 2;
const RATE_LIMIT_MAX_WAIT_MS = 10000;
/** A call that fails on this share of its requests is down, not flaky. */
export const FEED_DOWN_SHARE = 0.25;

// Cloudflare answers 429 to Node's default fetch signature on /v2 from some
// hosts (see fetchPositionPages.js). The same URL with a browser
// User-Agent returns 200.
const V2_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const FEED_LABEL = {
  trades: 'moneyline trades (tickets and money)',
  whales: 'whale trades',
  prices: 'price history (price line, 1-hour move, tennis and esports steam)',
  volume: 'live volume',
};

function num(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function pct(part, whole) {
  return whole > 0 ? Number(((part / whole) * 100).toFixed(1)) : null;
}

/**
 * Paced JSON reads of /v2 with a tally per call kind.
 * `get(kind, path)` resolves the parsed body and throws when the call
 * failed. Kinds: trades, whales, prices, volume.
 */
export function createV2Client(httpFetch, {
  base = DATA_V2,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = () => Date.now(),
  gaps = V2_GAP_MS,
} = {}) {
  const nextSlot = {};
  const health = {};

  const tally = (kind) => {
    if (!health[kind]) health[kind] = { calls: 0, failed: 0, statuses: {}, lastError: null };
    return health[kind];
  };

  const fail = (kind, status, message) => {
    const h = tally(kind);
    h.failed += 1;
    const key = status == null ? 'network' : String(status);
    h.statuses[key] = (h.statuses[key] || 0) + 1;
    h.lastError = message;
    const err = new Error(message);
    err.status = status ?? null;
    return err;
  };

  async function get(kind, path) {
    const bucket = BUCKET_OF[kind] || 'other';
    const gap = gaps[bucket] ?? gaps.other ?? 0;
    tally(kind).calls += 1;
    for (let attempt = 0; ; attempt++) {
      const t = now();
      const slot = Math.max(t, nextSlot[bucket] || 0);
      nextSlot[bucket] = slot + gap;
      if (slot > t) await sleep(slot - t);
      let res;
      try {
        res = await httpFetch(base + path, { headers: V2_HEADERS });
      } catch (e) {
        throw fail(kind, null, `network ${path.split('?')[0]}: ${e?.message || e}`);
      }
      if (res?.status === 429 && attempt < RATE_LIMIT_RETRIES) {
        const ra = Number(res.headers?.get?.('retry-after'));
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1500 * (attempt + 1);
        const until = now() + Math.min(RATE_LIMIT_MAX_WAIT_MS, Math.max(1000, wait));
        nextSlot[bucket] = Math.max(nextSlot[bucket] || 0, until);
        continue;
      }
      if (!res?.ok) {
        let detail = '';
        try {
          const body = await res.json();
          if (body?.error) detail = `: ${String(body.error).slice(0, 160)}`;
        } catch { /* no body */ }
        throw fail(kind, res?.status ?? null, `HTTP ${res?.status} ${path.split('?')[0]}${detail}`);
      }
      try {
        return await res.json();
      } catch {
        throw fail(kind, res.status, `HTTP ${res.status} ${path.split('?')[0]}: body was not JSON`);
      }
    }
  }

  return { get, health };
}

/**
 * One line per call kind that failed this run.
 * @returns {Array<{ level: 'error'|'warning', kind: string, text: string }>}
 */
export function feedReport(health = {}) {
  const lines = [];
  for (const [kind, h] of Object.entries(health)) {
    if (!h || !(h.calls > 0) || !(h.failed > 0)) continue;
    const label = FEED_LABEL[kind] || kind;
    const codes = Object.entries(h.statuses || {})
      .sort((a, b) => b[1] - a[1])
      .map(([code, n]) => `${code === 'network' ? 'network' : `HTTP ${code}`} x${n}`)
      .join(', ');
    const share = h.failed / h.calls;
    const gone = (h.statuses?.['410'] || 0) + (h.statuses?.['404'] || 0) >= h.failed / 2;
    const down = share >= FEED_DOWN_SHARE;
    const head = h.failed === h.calls
      ? `Polymarket ${label}: every call failed (${h.failed} of ${h.calls})`
      : `Polymarket ${label}: ${h.failed} of ${h.calls} calls failed`;
    const why = down && gone ? ' The address looks retired or moved.' : '';
    lines.push({
      level: down ? 'error' : 'warning',
      kind,
      text: `${head}. ${codes}.${why} Last: ${h.lastError || 'unknown'}`,
    });
  }
  return lines;
}

/** v2 price rows → `{ t, p }`, oldest first, p in 0–1. The chart and the steam read this. */
export function priceHistoryRows(body) {
  const rows = Array.isArray(body?.data) ? body.data : (Array.isArray(body?.history) ? body.history : []);
  const out = [];
  for (const row of rows) {
    const t = num(row?.timestamp ?? row?.t);
    const p = num(row?.price ?? row?.p);
    if (t == null || p == null || !(p > 0 && p < 1)) continue;
    out.push({ t, p });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** The last hour of a day series. The old fetch made a second call for this. */
export function lastHourRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const cutoff = rows[rows.length - 1].t - 3600;
  return rows.filter((row) => row.t >= cutoff);
}

/** v2 trade row → the v1 field names, plus the market and token it traded. */
export function tradeFromV2(row) {
  if (!row || typeof row !== 'object') return null;
  const size = num(row.size);
  const price = num(row.price);
  if (size == null || price == null) return null;
  return {
    proxyWallet: row.proxy_wallet || row.proxyWallet || null,
    side: String(row.side || '').toUpperCase() || null,
    size,
    price,
    timestamp: num(row.timestamp),
    title: row.title || null,
    outcome: row.outcome || null,
    outcomeIndex: num(row.outcome_index ?? row.outcomeIndex),
    name: row.name || null,
    pseudonym: row.pseudonym || null,
    conditionId: String(row.condition_id || row.conditionId || '').toLowerCase() || null,
    tokenId: row.token_id != null ? String(row.token_id) : (row.tokenId != null ? String(row.tokenId) : null),
  };
}

export function tradesFromV2(body) {
  const rows = Array.isArray(body?.data) ? body.data : [];
  return rows.map(tradeFromV2).filter(Boolean);
}

/**
 * Every trade in one market, newest first, up to `maxPages` pages.
 * `getJson(path)` resolves the parsed body and throws when the call failed.
 * Throws when the first page fails. A later page that fails keeps the
 * pages already read.
 * @returns {Promise<{ trades: object[], capped: boolean, partial: boolean }>}
 */
export async function fetchMarketTrades(getJson, conditionId, {
  maxPages = TRADE_MAX_PAGES,
  pageSize = TRADE_PAGE_SIZE,
} = {}) {
  const trades = [];
  let cursor = '';
  for (let page = 0; page < maxPages; page++) {
    // The cursor carries only its place. The filter is sent on every page.
    const params = new URLSearchParams({ condition: String(conditionId), limit: String(pageSize) });
    if (cursor) params.set('cursor', cursor);
    let body;
    try {
      body = await getJson(`/trades?${params}`);
    } catch (e) {
      if (page === 0) throw e;
      return { trades, capped: false, partial: true };
    }
    trades.push(...tradesFromV2(body));
    const next = body?.pagination?.next_cursor;
    if (!next) return { trades, capped: false, partial: false };
    cursor = String(next);
  }
  return { trades, capped: true, partial: false };
}

const EMPTY_SPLIT = Object.freeze({
  totalCash: 0,
  awayMoneyPct: null,
  homeMoneyPct: null,
  awayTicketPct: null,
  homeTicketPct: null,
  ticketCount: 0,
});

export function emptySplit() {
  return { ...EMPTY_SPLIT };
}

/**
 * Tickets and money on each side of a two-way match-winner market.
 * A ticket is a taker buy of that side's token.
 */
export function moneylineSplit(trades, { awayToken, homeToken } = {}) {
  const away = awayToken != null ? String(awayToken) : null;
  const home = homeToken != null ? String(homeToken) : null;
  if (!away || !home || away === home) return emptySplit();
  let awayCash = 0, homeCash = 0, awayTickets = 0, homeTickets = 0;
  for (const t of trades || []) {
    if (t?.side !== 'BUY') continue;
    const cash = (t.size || 0) * (t.price || 0);
    if (!(cash > 0)) continue;
    if (t.tokenId === away) { awayCash += cash; awayTickets += 1; }
    else if (t.tokenId === home) { homeCash += cash; homeTickets += 1; }
  }
  const cash = awayCash + homeCash;
  const tickets = awayTickets + homeTickets;
  if (!(tickets > 0)) return emptySplit();
  return {
    totalCash: Math.round(cash),
    awayMoneyPct: pct(awayCash, cash),
    homeMoneyPct: pct(homeCash, cash),
    awayTicketPct: pct(awayTickets, tickets),
    homeTicketPct: pct(homeTickets, tickets),
    ticketCount: tickets,
  };
}

/**
 * Soccer has one Yes/No market per result. A ticket is a taker buy of Yes
 * in that result's market. A buy of No backs no single result and is left out.
 * @param {{ away?: object[], home?: object[], draw?: object[] }} byResult trades per market
 */
export function soccerSplit(byResult = {}) {
  const cash = { away: 0, home: 0, draw: 0 };
  const tickets = { away: 0, home: 0, draw: 0 };
  for (const key of ['away', 'home', 'draw']) {
    for (const t of byResult[key] || []) {
      if (t?.side !== 'BUY') continue;
      const isYes = t.outcomeIndex === 0 || String(t.outcome || '').toLowerCase() === 'yes';
      if (!isYes) continue;
      const c = (t.size || 0) * (t.price || 0);
      if (!(c > 0)) continue;
      cash[key] += c;
      tickets[key] += 1;
    }
  }
  const totalCash = cash.away + cash.home + cash.draw;
  const totalTickets = tickets.away + tickets.home + tickets.draw;
  if (!(totalTickets > 0)) return { ...emptySplit(), drawMoneyPct: null, drawTicketPct: null };
  return {
    totalCash: Math.round(totalCash),
    awayMoneyPct: pct(cash.away, totalCash),
    homeMoneyPct: pct(cash.home, totalCash),
    drawMoneyPct: pct(cash.draw, totalCash),
    awayTicketPct: pct(tickets.away, totalTickets),
    homeTicketPct: pct(tickets.home, totalTickets),
    drawTicketPct: pct(tickets.draw, totalTickets),
    ticketCount: totalTickets,
  };
}

/** v2 `{ data: { taker_volume_total } }`, and v1's `[{ total }]`. */
export function liveVolumeTotal(body) {
  const row = Array.isArray(body) ? body[0] : (body?.data ?? body);
  if (!row || typeof row !== 'object') return null;
  return num(row.taker_volume_total ?? row.total);
}

/**
 * Which market each condition id is, for whale trades: ml, spread, total,
 * or other (props, halves, quarters, team totals). The board reads the tag
 * so a prop or a spread ticket is not painted on a moneyline card.
 * @param {object[]} markets the event's Gamma markets
 * @param {string[]} mlConditionIds the match-winner market(s) the fetch picked
 * @returns {Map<string, 'ml'|'spread'|'total'|'other'>}
 */
export function whaleMarketTags(markets = [], mlConditionIds = []) {
  const ml = new Set((mlConditionIds || []).filter(Boolean).map((id) => String(id).toLowerCase()));
  const tags = new Map();
  for (const m of markets || []) {
    const id = String(m?.conditionId || '').toLowerCase();
    if (!id) continue;
    if (ml.has(id)) { tags.set(id, 'ml'); continue; }
    const kind = String(m?.sportsMarketType || '').toLowerCase();
    const title = `${m?.groupItemTitle || ''} ${m?.question || ''}`;
    const blob = title.toLowerCase();
    if (kind) {
      tags.set(id, kind === 'spreads' || kind === 'spread' ? 'spread'
        : kind === 'totals' || kind === 'total' ? 'total'
          : 'other');
      continue;
    }
    if (isPeriodOrSegmentMarket(title, m?.slug)) { tags.set(id, 'other'); continue; }
    if (blob.includes('spread')) { tags.set(id, 'spread'); continue; }
    if (/\bo\/u\b|\bover\b|\bunder\b/.test(blob)) {
      tags.set(id, isNonFullGameTotalMarket(title, m?.slug) ? 'other' : 'total');
      continue;
    }
    tags.set(id, 'other');
  }
  return tags;
}
