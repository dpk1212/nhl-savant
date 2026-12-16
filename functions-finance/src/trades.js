'use strict';

const crypto = require('crypto');
const { DATA } = require('./config');

/**
 * Every trade has two wallets: the taker, who took the price on offer, and one or more makers,
 * whose resting orders were filled. Polymarket's trade list shows only takers unless asked for
 * both, so we always ask for both and record which is which.
 *
 * One row as we store it. Short field names because there are millions of rows.
 *   c market id · w wallet · s 1 buy / 0 sell · o outcome index (0 first, 1 second)
 *   z shares · p price · t trade time (seconds) · h transaction hash · k 1 taker / 0 maker
 */
function normalize(row) {
  const t = Number(row.timestamp);
  const z = Number(row.size);
  const p = Number(row.price);
  const o = Number(row.outcome_index);
  if (!row.condition_id || !row.proxy_wallet || !Number.isFinite(t) || !Number.isFinite(z) || !Number.isFinite(p) || !(o === 0 || o === 1)) return null;
  return {
    c: row.condition_id,
    w: String(row.proxy_wallet).toLowerCase(),
    s: row.side === 'BUY' ? 1 : 0,
    o,
    z,
    p,
    t,
    h: row.transaction_hash || '',
  };
}

function baseKey(tr) {
  return crypto.createHash('sha1').update([tr.h, tr.c, tr.w, tr.s, tr.o, tr.z, tr.p, tr.t].join('|')).digest('hex').slice(0, 24);
}

/**
 * Give every row a stable id and its role.
 * Two rows that match on every field (same wallet, price, size, second and transaction) are real
 * and separate, so the second gets "-1", the third "-2". The same list read twice gives the same
 * ids, which is what makes saving safe to repeat.
 * A row is a taker row when the taker-only list carries it too.
 */
function tag(bothSides, takersOnly = []) {
  const takers = new Map();
  for (const tr of takersOnly) { const b = baseKey(tr); takers.set(b, (takers.get(b) || 0) + 1); }
  const seen = new Map();
  return bothSides.map((tr) => {
    const base = baseKey(tr);
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return { ...tr, k: n < (takers.get(base) || 0) ? 1 : 0, id: `${base}-${n}` };
  });
}

/** Rows whose id is not in `known`. Marks them known. `known` maps id -> trade time. */
function takeNew(tagged, known) {
  const fresh = [];
  for (const tr of tagged) {
    if (known[tr.id] !== undefined) continue;
    known[tr.id] = tr.t;
    fresh.push(tr);
  }
  return fresh;
}

function forget(known, olderThanS) {
  for (const id of Object.keys(known)) if (known[id] < olderThanS) delete known[id];
}

/**
 * Read a trade list newest-first until rows are older than sinceS.
 * The address must change on every call: without that the list is served from a cache up to 5 minutes old.
 */
async function readBack(http, query, sinceS, maxPages, nonce) {
  const rows = [];
  let cursor = ''; let pages = 0; let truncated = false;
  for (;;) {
    const raw = await http(`${DATA}/v2/trades?${query}&limit=1000&_=${nonce}-${pages}${cursor ? `&cursor=${cursor}` : ''}`);
    const data = Array.isArray(raw && raw.data) ? raw.data : [];
    pages++;
    let oldest = Infinity;
    for (const r of data) {
      const tr = normalize(r);
      if (!tr) continue;
      if (tr.t < oldest) oldest = tr.t;
      if (tr.t >= sinceS) rows.push(tr);
    }
    cursor = (raw && raw.pagination && raw.pagination.next_cursor) || '';
    const more = Boolean(raw && raw.pagination && raw.pagination.has_more && cursor);
    if (!data.length || oldest < sinceS || !more) break;
    if (pages >= maxPages) { truncated = true; break; }
  }
  return { rows, pages, truncated };
}

/**
 * Every trade since sinceS in the given events, both wallets of each, tagged with id and role.
 * An event is one day's set of markets (all the Bitcoin strikes for December 15, say). The list
 * takes 20 events a call, so about two dozen open events need two calls for each of the two lists.
 * The both-sides list is read first: a trade that lands between the two reads then shows up in the
 * taker list only and is simply picked up whole on the next read.
 */
async function readEvents(http, eventIds, ids, sinceS, nonce, maxPages = 8) {
  const out = { rows: [], pages: 0, truncated: false };
  for (let i = 0; i < eventIds.length; i += 20) {
    const group = eventIds.slice(i, i + 20).join(',');
    const both = await readBack(http, `event_id=${group}&takerOnly=false`, sinceS, maxPages, `${nonce}-${i}b`);
    const takers = await readBack(http, `event_id=${group}`, sinceS, maxPages, `${nonce}-${i}t`);
    out.pages += both.pages + takers.pages;
    out.truncated = out.truncated || both.truncated || takers.truncated;
    out.rows.push(...tag(both.rows, takers.rows).filter((tr) => ids.has(tr.c)));
  }
  return out;
}

module.exports = { normalize, tag, takeNew, forget, readBack, readEvents };
