'use strict';

const { CLOB, COINBASE, PINNED_LOW, PINNED_HIGH, FILL_SIZES_USD } = require('./config');

const round = (x, d = 4) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

function levels(side) {
  return (Array.isArray(side) ? side : [])
    .map((l) => ({ p: Number(l.price), z: Number(l.size) }))
    .filter((l) => Number.isFinite(l.p) && Number.isFinite(l.z) && l.z > 0);
}

/** Average price paid to buy `usd` worth, walking the sell orders from the cheapest. Null when the book is too thin. */
function fillPrice(asks, usd) {
  let left = usd; let shares = 0;
  for (const l of [...asks].sort((a, b) => a.p - b.p)) {
    const take = Math.min(left, l.p * l.z);
    shares += take / l.p;
    left -= take;
    if (left <= 1e-9) return usd / shares;
  }
  return null;
}

/** One token's order book as [best buy price, best sell price, price to buy $100, price to buy $500]. */
function summarizeBook(book) {
  const bids = levels(book && book.bids);
  const asks = levels(book && book.asks);
  const bid = bids.length ? Math.max(...bids.map((l) => l.p)) : null;
  const ask = asks.length ? Math.min(...asks.map((l) => l.p)) : null;
  return [round(bid), round(ask), ...FILL_SIZES_USD.map((usd) => round(fillPrice(asks, usd)))];
}

/** Every order book in one call (two when there are more than 400 tokens). */
async function fetchBooks(http, tokens) {
  const byToken = new Map();
  for (let i = 0; i < tokens.length; i += 400) {
    const books = await http(`${CLOB}/books`, { method: 'POST', body: tokens.slice(i, i + 400).map((t) => ({ token_id: t })) });
    for (const b of Array.isArray(books) ? books : []) byToken.set(String(b.asset_id), b);
  }
  return byToken;
}

/**
 * Prices for every open market that is still undecided.
 * Each market: the four numbers for the first outcome, then the four for the second.
 */
async function snapshotMarkets(http, open) {
  const byToken = await fetchBooks(http, open.flatMap((m) => m.tokens));
  const out = {}; let pinned = 0; let missing = 0;
  for (const m of open) {
    const first = byToken.get(m.tokens[0]); const second = byToken.get(m.tokens[1]);
    if (!first || !second) { missing++; continue; }
    const a = summarizeBook(first); const b = summarizeBook(second);
    const decided = (a[0] != null && a[0] >= PINNED_HIGH) || (a[1] != null && a[1] <= PINNED_LOW);
    if (decided) { pinned++; continue; }
    out[m.cid] = [...a, ...b];
  }
  return { markets: out, pinned, missing };
}

/** Bitcoin and Ethereum in dollars from Coinbase. This is a reference price, not the price the markets settle on. */
async function fetchSpot(http) {
  const spot = {};
  await Promise.all([['BTC', 'BTC-USD'], ['ETH', 'ETH-USD']].map(async ([asset, product]) => {
    try {
      const j = await http(`${COINBASE}/products/${product}/ticker`, { tries: 2, timeoutMs: 4000 });
      const price = Number(j && j.price);
      spot[asset] = Number.isFinite(price) && price > 0 ? price : null;
    } catch {
      spot[asset] = null;
    }
  }));
  return spot;
}

module.exports = { fillPrice, summarizeBook, snapshotMarkets, fetchSpot };
