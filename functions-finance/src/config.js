'use strict';

/**
 * Finance collector settings.
 *
 * This collector is separate from the sports fetch. It follows markets, not
 * wallets: every trade on Polymarket carries the wallets on both sides of it,
 * so reading the trade list covers every trader in the markets we watch.
 */

/** The recurring market series we collect. asset + kind drive every later grouping. */
const SERIES = [
  { slug: 'btc-multi-strikes-weekly', asset: 'BTC', kind: 'above' },
  { slug: 'ethereum-multi-strikes-weekly', asset: 'ETH', kind: 'above' },
  { slug: 'bitcoin-hit-price-daily', asset: 'BTC', kind: 'hit' },
  { slug: 'btc-up-or-down-daily', asset: 'BTC', kind: 'updown' },
  { slug: 'eth-up-or-down-daily', asset: 'ETH', kind: 'updown' },
  { slug: 'nvda-multi-strikes-weekly', asset: 'NVDA', kind: 'above' },
  { slug: 'nvda-daily-up-down', asset: 'NVDA', kind: 'updown' },
];

module.exports = {
  SERIES,
  GAMMA: 'https://gamma-api.polymarket.com',
  DATA: 'https://data-api.polymarket.com',
  CLOB: 'https://clob.polymarket.com',
  COINBASE: 'https://api.exchange.coinbase.com',

  /** How often the every-minute run reads the trade list. */
  POLL_EVERY_MS: 15000,
  /** Work budget of one every-minute run. Polls land at 0s, 15s, 30s and 45s. */
  RUN_BUDGET_MS: 50000,
  /** Trades reach the list up to about 45s after they happen, so each poll re-reads this far back. */
  LOOKBACK_S: 180,
  /** Most pages one poll will read of one list before leaving the rest to the sweep. */
  MAX_POLL_PAGES: 8,
  /** The same limit for the sweep, which may be catching up after an outage. */
  SWEEP_MAX_PAGES: 120,
  /** How long a trade id is remembered between runs. Must cover LOOKBACK_S with room to spare. */
  KNOWN_KEEP_S: 3600,

  /** The slower job: market list, results, and a longer re-read that catches anything missed. */
  SWEEP_LOOKBACK_S: 1800,
  /** After an outage the sweep reaches back to the last good sweep, but never further than this. */
  SWEEP_MAX_LOOKBACK_S: 86400,
  /** Keep checking a finished market for its result this long after it ends. */
  SETTLE_WINDOW_S: 4 * 86400,

  /** A market priced at or beyond these is decided; its order book is not saved. */
  PINNED_LOW: 0.03,
  PINNED_HIGH: 0.97,
  /** Dollar sizes we price a buy at, walking the order book. */
  FILL_SIZES_USD: [100, 500],

  COLLECTIONS: {
    markets: 'fin_markets',
    trades: 'fin_trades',
    prices: 'fin_prices',
    health: 'fin_health',
    state: 'fin_state',
  },
};
