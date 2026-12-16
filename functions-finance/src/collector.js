'use strict';

const cfg = require('./config');
const { sleep: realSleep } = require('./http');
const markets = require('./markets');
const trades = require('./trades');
const prices = require('./prices');

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const minuteOf = (ms) => new Date(Math.floor(ms / 60000) * 60000).toISOString().slice(0, 16).replace(/[-:T]/g, '');

function lagStats(fresh, seenMs, stats) {
  for (const tr of fresh) {
    const lag = Math.max(0, seenMs / 1000 - tr.t);
    stats.lagSum += lag; stats.lagN += 1;
    if (lag > stats.lagMax) stats.lagMax = lag;
  }
}

/**
 * The every-minute run. Reads the trade list of our open events four times, saves every new trade
 * (both wallets of each) with the time we first saw it, and saves one price snapshot.
 * It never edits a saved trade: a trade is written once, under an id built from the trade itself.
 */
async function runCollect({ store, http, now = Date.now, sleep = realSleep, log = () => {}, budgetMs = cfg.RUN_BUDGET_MS, pollEveryMs = cfg.POLL_EVERY_MS }) {
  const t0 = now();
  const stats = { runs: 1, polls: 0, pages: 0, feedNew: 0, lagSum: 0, lagN: 0, lagMax: 0, errors: 0, truncated: 0, priced: 0 };
  const [state, list] = await Promise.all([store.loadState('collector'), store.loadState('markets')]);
  const known = (state && state.known) || {};
  const open = ((list && list.open) || []).filter((m) => !m.endT || m.endT * 1000 > t0 - 3600e3);
  const ids = new Set(open.map((m) => m.cid));
  const eventIds = [...new Set(open.map((m) => m.eventId).filter(Boolean))];
  let lastTradeT = (state && state.lastTradeT) || 0;

  const pricing = (async () => {
    if (!open.length) return;
    try {
      const [snap, spot] = await Promise.all([prices.snapshotMarkets(http, open), prices.fetchSpot(http)]);
      await store.putPrices(minuteOf(t0), { t: Math.floor(t0 / 1000), spot, n: Object.keys(snap.markets).length, pinned: snap.pinned, missing: snap.missing, markets: snap.markets });
      stats.priced = Object.keys(snap.markets).length;
    } catch (err) {
      stats.errors++; log('prices failed', err && err.message);
    }
  })();

  for (let n = 0; ids.size; ) {
    const seenMs = now();
    let fresh = [];
    try {
      const r = await trades.readEvents(http, eventIds, ids, Math.floor(seenMs / 1000) - cfg.LOOKBACK_S, seenMs, cfg.MAX_POLL_PAGES);
      stats.polls++; stats.pages += r.pages; if (r.truncated) stats.truncated++;
      fresh = trades.takeNew(r.rows, known);
      if (fresh.length) {
        stats.feedNew += await store.addTrades(fresh.map((tr) => ({ ...tr, seenAt: seenMs, src: 'feed', day: dayOf(tr.t * 1000) })));
        lagStats(fresh, seenMs, stats);
        for (const tr of fresh) if (tr.t > lastTradeT) lastTradeT = tr.t;
      }
    } catch (err) {
      // A trade that failed to save must not be remembered as saved, or nothing would ever retry it.
      for (const tr of fresh) delete known[tr.id];
      stats.errors++; log('poll failed', err && err.message);
    }
    n++;
    const next = t0 + n * pollEveryMs;
    if (next - t0 >= budgetMs) break;
    const wait = next - now();
    if (wait > 0) await sleep(wait);
  }
  await pricing;

  trades.forget(known, Math.floor(now() / 1000) - cfg.KNOWN_KEEP_S);
  // In a very heavy hour keep the remembered ids small enough to save. Saving is still safe without them.
  if (Object.keys(known).length > 15000) trades.forget(known, Math.floor(now() / 1000) - 2 * cfg.LOOKBACK_S);
  await store.saveState('collector', { at: now(), known, lastTradeT, openMarkets: open.length, last: stats });
  await store.bumpHealth(dayOf(t0), stats);
  return stats;
}

/**
 * The every-ten-minutes run. Refreshes the market list, records results, and re-reads the trade
 * list over a much longer stretch to catch anything the fast poll missed (an outage, a late row).
 */
async function runSweep({ store, http, now = Date.now, log = () => {} }) {
  const t0 = now();
  const stats = { sweeps: 1, sweepNew: 0, sweepRead: 0, sweepErrors: 0, marketsWritten: 0, settled: 0, listFailed: 0 };
  const [list, collector] = await Promise.all([store.loadState('markets'), store.loadState('collector')]);
  const prev = list || {};
  const sig = prev.sig || {};
  const known = (collector && collector.known) || {};

  // 1. open markets, and results for the ones that finished
  const openNow = await markets.fetchOpenMarkets(http);
  const done = await markets.fetchFinishedMarkets(http, t0 - cfg.SETTLE_WINDOW_S * 1000);
  stats.listFailed = openNow.failed.length + done.failed.length;
  const changed = [];
  for (const row of [...openNow.rows, ...done.rows]) {
    const s = markets.signature(row);
    if (sig[row.cid] === s) continue;
    if (row.final && sig[row.cid] !== undefined) stats.settled++;
    sig[row.cid] = s; changed.push(row);
  }
  if (changed.length) { await store.upsertMarkets(changed.map((r) => ({ ...r, updatedAt: t0 }))); stats.marketsWritten = changed.length; }
  // A series that failed to list keeps its markets from the last good list.
  const failedSeries = new Set(openNow.failed);
  const kept = (prev.open || []).filter((m) => failedSeries.has(m.series) && (!m.endT || m.endT * 1000 > t0));
  const open = [...openNow.rows.map((r) => ({ ...markets.slim(r), series: r.series })), ...kept];
  const live = new Set([...open.map((m) => m.cid), ...done.rows.map((r) => r.cid)]);
  for (const cid of Object.keys(sig)) if (!live.has(cid)) delete sig[cid];

  // 2. the longer re-read. After an outage it reaches back to the last good sweep.
  const gapS = prev.sweepAt ? Math.ceil((t0 - prev.sweepAt) / 1000) + 600 : 0;
  const lookbackS = Math.min(cfg.SWEEP_MAX_LOOKBACK_S, Math.max(cfg.SWEEP_LOOKBACK_S, gapS));
  const sinceS = Math.floor(t0 / 1000) - lookbackS;
  // Markets that ended inside the window still get one last read.
  const justEnded = (prev.open || []).filter((m) => m.endT && m.endT * 1000 <= t0 && m.endT >= sinceS && !open.some((o) => o.cid === m.cid));
  const targets = [...open, ...justEnded];
  const eventIds = [...new Set(targets.map((m) => m.eventId).filter(Boolean))];
  // The newest few minutes still belong to the fast poll; the sweep only takes what is older and unsaved.
  const fastPollFromS = prev.sweepAt ? Math.floor(t0 / 1000) - cfg.LOOKBACK_S : Infinity;
  const missed = [];
  try {
    const r = await trades.readEvents(http, eventIds, new Set(targets.map((m) => m.cid)), sinceS, `s${t0}`, cfg.SWEEP_MAX_PAGES);
    stats.sweepRead = r.rows.length;
    if (r.truncated) stats.sweepErrors++;
    for (const tr of r.rows) if (known[tr.id] === undefined && tr.t < fastPollFromS) missed.push(tr);
  } catch (err) {
    stats.sweepErrors++; log('sweep read failed', err && err.message);
  }
  if (missed.length) {
    const created = await store.addTrades(missed.map((tr) => ({ ...tr, seenAt: t0, src: 'sweep', day: dayOf(tr.t * 1000) })));
    stats.sweepNew = created;
  }

  await store.saveState('markets', { at: t0, sweepAt: stats.sweepErrors ? prev.sweepAt || null : t0, open, sig, last: stats });
  await store.bumpHealth(dayOf(t0), stats);
  log('sweep', JSON.stringify(stats));
  return stats;
}

module.exports = { runCollect, runSweep, dayOf, minuteOf };
