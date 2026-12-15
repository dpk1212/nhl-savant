'use strict';

/**
 * Runs the collector on this machine against the live public feeds, saving to plain files.
 * It never touches Firebase. Use it to prove the collector before a deploy.
 *
 *   node scripts/run-local.js <minutes> <folder>
 *
 * While it runs it also listens to Polymarket's public price stream as an independent count of
 * what traded. At the end it checks our saved trades two ways: against each market's own trade
 * list, and against the shares the price stream printed.
 */
const fs = require('fs');
const path = require('path');
const { request, mapLimit, sleep } = require('../src/http');
const { runCollect, runSweep } = require('../src/collector');
const { readBack, tag } = require('../src/trades');
const { FileStore } = require('../src/store/memory');

const MINUTES = Number(process.argv[2] || 10);
const DIR = path.resolve(process.argv[3] || 'local-run');
fs.mkdirSync(DIR, { recursive: true });
const say = (...a) => {
  const line = [new Date().toISOString().slice(11, 19), ...a].join(' ');
  console.log(line);
  fs.appendFileSync(path.join(DIR, 'run.log'), `${line}\n`);
};
const pct = (v, q) => (v.length ? v[Math.min(v.length - 1, Math.floor(v.length * q))] : null);

function listen(open) {
  const byToken = new Map();
  for (const m of open) for (const t of m.tokens) byToken.set(t, m.cid);
  const prints = [];
  const ws = new WebSocket('wss://ws-subscriptions-clob.polymarket.com/ws/market');
  ws.addEventListener('open', () => ws.send(JSON.stringify({ assets_ids: [...byToken.keys()], type: 'market' })));
  ws.addEventListener('message', (m) => {
    let j; try { j = JSON.parse(String(m.data)); } catch { return; }
    for (const x of Array.isArray(j) ? j : [j]) {
      if (x.event_type === 'last_trade_price' && byToken.has(x.asset_id)) prints.push({ c: byToken.get(x.asset_id), t: Math.floor(Number(x.timestamp) / 1000), z: Number(x.size) });
    }
  });
  const ping = setInterval(() => { try { ws.send('PING'); } catch { /* closed */ } }, 10000);
  return { prints, stop: () => { clearInterval(ping); try { ws.close(); } catch { /* closed */ } } };
}

(async () => {
  const store = new FileStore(DIR);
  say('saving to', DIR, '| trades already there', store.trades.size);
  const first = await runSweep({ store, http: request, log: say });
  const open = (await store.loadState('markets')).open;
  const kinds = {};
  for (const m of store.markets.values()) { const k = `${m.asset} ${m.kind}${m.final ? ' (finished)' : ''}`; kinds[k] = (kinds[k] || 0) + 1; }
  say('markets', JSON.stringify(kinds), '| open', open.length, '| first sweep new trades', first.sweepNew);
  const noStrike = [...store.markets.values()].filter((m) => m.kind !== 'updown' && !(m.strike > 0));
  say('markets without a strike', noStrike.length, noStrike.slice(0, 3).map((m) => m.question).join(' | '));

  const ref = listen(open);
  await sleep(4000);
  const startS = Math.floor(Date.now() / 1000);
  const sweeps = [];
  for (let minute = 0; minute < MINUTES; minute++) {
    const t0 = Date.now();
    if (minute > 0 && minute % 10 === 0) sweeps.push(runSweep({ store, http: request, log: say }).catch((e) => say('sweep failed', e.message)));
    const s = await runCollect({ store, http: request, log: say });
    say(`minute ${minute + 1}/${MINUTES}`, JSON.stringify({ polls: s.polls, pages: s.pages, new: s.feedNew, avgLag: s.lagN ? Math.round(s.lagSum / s.lagN) : null, maxLag: Math.round(s.lagMax), priced: s.priced, errors: s.errors, truncated: s.truncated }));
    const wait = t0 + 60000 - Date.now();
    if (wait > 0 && minute < MINUTES - 1) await sleep(wait);
  }
  await Promise.all(sweeps);
  const endS = Math.floor(Date.now() / 1000) - 120;
  say('collecting done; waiting 100s so the lists settle before checking');
  await sleep(100000);
  ref.stop();

  // What the fast poll alone caught, before any closing sweep.
  const mine = [...store.trades.entries()].filter(([, t]) => t.t >= startS && t.t <= endS);
  const mineIds = new Set(mine.map(([id]) => id));
  const lags = mine.filter(([, t]) => t.src === 'feed').map(([, t]) => t.seenAt / 1000 - t.t).sort((a, b) => a - b);
  const noTaker = new Set(mine.map(([, t]) => t.h)).size - new Set(mine.filter(([, t]) => t.k === 1).map(([, t]) => t.h)).size;
  say('rows by role: takers', mine.filter(([, t]) => t.k === 1).length, '| makers', mine.filter(([, t]) => t.k === 0).length, '| transactions with no taker row', noTaker);
  say('window', endS - startS, 's | our rows', mine.length, '| by fast poll', mine.filter(([, t]) => t.src === 'feed').length, '| by sweep', mine.filter(([, t]) => t.src === 'sweep').length, '| wallets', new Set(mine.map(([, t]) => t.w)).size);
  say('seconds from trade to saved: median', pct(lags, 0.5)?.toFixed(0), '| 90%', pct(lags, 0.9)?.toFixed(0), '| slowest', lags.at(-1)?.toFixed(0));

  // Check 1: each market's own trade list, read fresh now.
  const targets = (await store.loadState('markets')).open.concat(open.filter((m) => m.endT <= Date.now() / 1000));
  const seenCid = new Set(); const uniq = targets.filter((m) => !seenCid.has(m.cid) && seenCid.add(m.cid));
  const lists = await mapLimit(uniq, 5, (m, i) => readBack(request, `condition=${m.cid}&takerOnly=false`, startS, 40, `chk-${Date.now()}-${i}`));
  let listed = 0; let missing = 0; let failed = 0; const listIds = new Set(); const missRows = [];
  lists.forEach((r) => {
    if (!r || r.error) { failed++; return; }
    for (const tr of tag(r.rows.filter((x) => x.t <= endS))) { listed++; listIds.add(tr.id); if (!mineIds.has(tr.id)) { missing++; missRows.push(tr); } }
  });
  const extra = mine.filter(([id]) => !listIds.has(id)).length;
  say('check 1, market-by-market lists:', listed, 'rows listed |', missing, 'we do not have |', extra, 'we have that the lists do not | lists that failed', failed);
  for (const tr of missRows.slice(0, 5)) say('  missing:', store.markets.get(tr.c)?.question?.slice(0, 50), new Date(tr.t * 1000).toISOString().slice(11, 19), tr.z, tr.p);

  // Check 2: shares printed on the price stream against shares we saved, market by market.
  const sum = (rows, key) => rows.reduce((a, r) => { a[r.c] = (a[r.c] || 0) + key(r); return a; }, {});
  const printed = sum(ref.prints.filter((p) => p.t >= startS && p.t <= endS), (p) => p.z);
  const saved = sum(mine.map(([, t]) => t).filter((t) => t.k === 1), (t) => t.z);
  let pTot = 0; let sTot = 0; let same = 0; let short = 0; let over = 0; const gaps = [];
  for (const cid of new Set([...Object.keys(printed), ...Object.keys(saved)])) {
    const p = printed[cid] || 0; const s = saved[cid] || 0; pTot += p; sTot += s;
    if (Math.abs(p - s) <= Math.max(1, 0.005 * p)) same++; else if (s < p) { short++; gaps.push([p - s, cid, p, s]); } else { over++; gaps.push([p - s, cid, p, s]); }
  }
  say('check 2, price stream: printed', Math.round(pTot), 'shares | saved taker', Math.round(sTot), 'shares =', pTot ? `${(sTot / pTot * 100).toFixed(0)}%` : 'n/a', '| markets equal', same, 'saved less', short, 'saved more', over);
  for (const g of gaps.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])).slice(0, 6)) say('  ', (store.markets.get(g[1])?.question || g[1]).slice(0, 52).padEnd(52), 'printed', Math.round(g[2]), 'saved', Math.round(g[3]));

  const last = await runSweep({ store, http: request, log: () => {} });
  say('closing sweep: new trades', last.sweepNew, '| markets settled', last.settled, '| markets written', last.marketsWritten);
  const settled = [...store.markets.values()].filter((m) => m.final);
  say('finished markets on file', settled.length, '| price snapshots', store.prices.size, '| trades on file', store.trades.size);
  const lastPrice = [...store.prices.values()].at(-1);
  if (lastPrice) say('last snapshot: markets priced', lastPrice.n, '| decided and skipped', lastPrice.pinned, '| spot', JSON.stringify(lastPrice.spot), '| sample', JSON.stringify(Object.values(lastPrice.markets)[0]));
  say('health', JSON.stringify(store.health));
})().catch((err) => { console.error('run failed', err); process.exit(1); });
