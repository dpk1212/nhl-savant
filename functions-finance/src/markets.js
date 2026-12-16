'use strict';

const { GAMMA, SERIES } = require('./config');

function parseList(v) {
  if (Array.isArray(v)) return v;
  try { const j = JSON.parse(v); return Array.isArray(j) ? j : []; } catch { return []; }
}

function toNumber(text, suffix) {
  const n = Number(String(text).replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const mult = /k/i.test(suffix || '') ? 1e3 : /m/i.test(suffix || '') ? 1e6 : 1;
  return n * mult;
}

/** The price level a market asks about: "$36,000" in the question, else the strike label. */
function parseStrike(question, label) {
  const q = /\$\s*([\d][\d,]*(?:\.\d+)?)\s*([kKmM])?(?![\w])/.exec(String(question || ''));
  if (q) return toNumber(q[1], q[2]);
  const l = /([\d][\d,]*(?:\.\d+)?)\s*([kKmM])?(?![\w])/.exec(String(label || ''));
  return l ? toNumber(l[1], l[2]) : null;
}

/**
 * Does the first outcome winning mean the asset went UP?
 * above-Yes, reach-Yes and Up are UP. "dip to" Yes is DOWN.
 */
function firstOutcomeIsUp(kind, question, outcomes) {
  if (kind === 'updown') return !/^down$/i.test(String(outcomes[0] || '').trim());
  return !/\b(dip|dips|fall|falls|drop|drops|below|less than|lower than)\b/i.test(String(question || ''));
}

/** One market as we store it. Returns null when the listing has no id or no token pair. */
function toMarketRow(event, market, series) {
  const cid = market.conditionId;
  const tokens = parseList(market.clobTokenIds).map(String);
  if (!cid || tokens.length !== 2) return null;
  const outcomes = parseList(market.outcomes).map(String);
  const prices = parseList(market.outcomePrices).map(Number);
  const end = market.endDate || event.endDate || null;
  const endT = end ? Math.floor(Date.parse(end) / 1000) : null;
  const decided = Boolean(market.closed) && prices.length === 2 && (prices[0] === 0 || prices[0] === 1);
  return {
    cid,
    series: series.slug,
    asset: series.asset,
    kind: series.kind,
    question: market.question || '',
    slug: market.slug || '',
    eventSlug: event.slug || '',
    eventId: String(event.id || ''),
    strike: series.kind === 'updown' ? null : parseStrike(market.question, market.groupItemTitle),
    firstIsUp: firstOutcomeIsUp(series.kind, market.question, outcomes),
    outcomes,
    tokens,
    start: market.startDate || event.startDate || null,
    end,
    endT: Number.isFinite(endT) ? endT : null,
    closed: Boolean(market.closed),
    final: decided,
    firstWon: decided ? prices[0] === 1 : null,
    volume: decided ? Number(market.volumeNum ?? market.volume) || 0 : null,
  };
}

async function fetchSeriesEvents(http, slug, query) {
  const events = [];
  for (let page = 0; page < 6; page++) {
    const rows = await http(`${GAMMA}/events?series_slug=${slug}&${query}&limit=100&offset=${page * 100}`);
    if (!Array.isArray(rows) || !rows.length) break;
    events.push(...rows);
    if (rows.length < 100) break;
  }
  return events;
}

function rowsFromEvents(events, series) {
  const rows = [];
  for (const event of events) {
    for (const market of event.markets || []) {
      const row = toMarketRow(event, market, series);
      if (row) rows.push(row);
    }
  }
  return rows;
}

/** Every open market in our series. A series that fails is reported, not fatal. */
async function fetchOpenMarkets(http) {
  const rows = []; const failed = [];
  for (const series of SERIES) {
    try {
      const events = await fetchSeriesEvents(http, series.slug, 'closed=false&active=true');
      rows.push(...rowsFromEvents(events, series).filter((r) => !r.closed));
    } catch {
      failed.push(series.slug);
    }
  }
  return { rows, failed };
}

/** Markets in our series that ended on or after sinceMs and now carry a result. */
async function fetchFinishedMarkets(http, sinceMs) {
  const rows = []; const failed = [];
  const since = new Date(sinceMs).toISOString();
  for (const series of SERIES) {
    try {
      const events = await fetchSeriesEvents(http, series.slug, `closed=true&end_date_min=${since}&order=endDate&ascending=false`);
      rows.push(...rowsFromEvents(events, series).filter((r) => r.final));
    } catch {
      failed.push(series.slug);
    }
  }
  return { rows, failed };
}

/** The parts of a market the every-minute run needs. Kept small; it is saved with the run state. */
function slim(row) {
  return { cid: row.cid, eventId: row.eventId, tokens: row.tokens, endT: row.endT, asset: row.asset, kind: row.kind };
}

/** A short fingerprint, so a market is written again only when something we store changed. */
function signature(row) {
  return [row.question, row.end, row.closed ? 1 : 0, row.final ? 1 : 0, row.firstWon === null ? '' : row.firstWon ? 1 : 0, row.tokens.join(':')].join('|');
}

module.exports = { parseStrike, firstOutcomeIsUp, toMarketRow, fetchOpenMarkets, fetchFinishedMarkets, slim, signature };
