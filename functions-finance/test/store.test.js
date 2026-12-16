'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { FirestoreStore } = require('../src/store/firestore');

/** A stand-in for Firestore with the few calls the store makes. `failOn` makes one trade id fail to save. */
function fakeDb({ failOn } = {}) {
  const docs = new Map();
  const apply = (path, data, opts) => {
    const base = opts && opts.merge ? { ...(docs.get(path) || {}) } : {};
    for (const [k, v] of Object.entries(data)) base[k] = v && v.inc !== undefined ? (base[k] || 0) + v.inc : v;
    docs.set(path, base);
  };
  const ref = (col, id) => {
    const path = `${col}/${id}`;
    return { path, id, get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }), set: async (data, opts) => apply(path, data, opts) };
  };
  return {
    docs,
    collection: (col) => ({ doc: (id) => ref(col, id) }),
    batch: () => { const ops = []; return { set: (r, d, o) => ops.push([r, d, o]), commit: async () => { for (const [r, d, o] of ops) await r.set(d, o); } }; },
    bulkWriter: () => {
      const pending = [];
      return {
        onWriteError: () => {},
        create: (r, d) => {
          const p = (async () => {
            if (r.id === failOn) { const e = new Error('unavailable'); e.code = 14; throw e; }
            if (docs.has(r.path)) { const e = new Error('already exists'); e.code = 6; throw e; }
            docs.set(r.path, d);
          })();
          pending.push(p.catch(() => {}));
          return p;
        },
        close: async () => { await Promise.all(pending); },
      };
    },
  };
}
const FieldValue = { increment: (v) => ({ inc: v }) };
const trade = (id, over = {}) => ({ id, c: '0xaaa', w: '0xabc', s: 1, o: 0, z: 10, p: 0.5, t: 1000, h: '0xh', seenAt: 1000500, src: 'feed', day: '2026-12-15', ...over });

test('a trade is saved once and never overwritten', async () => {
  const db = fakeDb(); const store = new FirestoreStore({ db, FieldValue });
  assert.equal(await store.addTrades([trade('a-0'), trade('b-0')]), 2);
  assert.equal(await store.addTrades([trade('a-0', { seenAt: 9999999, src: 'sweep' }), trade('c-0')]), 1);
  const saved = db.docs.get('fin_trades/a-0');
  assert.equal(saved.seenAt, 1000500); assert.equal(saved.src, 'feed'); assert.equal(saved.id, undefined);
  assert.equal([...db.docs.keys()].filter((k) => k.startsWith('fin_trades/')).length, 3);
});

test('a trade that cannot be saved is reported, and the rest still save', async () => {
  const db = fakeDb({ failOn: 'b-0' }); const store = new FirestoreStore({ db, FieldValue });
  await assert.rejects(store.addTrades([trade('a-0'), trade('b-0')]), /1 of 2 trades could not be saved/);
  assert.ok(db.docs.has('fin_trades/a-0'));
});

test('state, prices, markets and daily counts round-trip', async () => {
  const db = fakeDb(); const store = new FirestoreStore({ db, FieldValue });
  assert.equal(await store.loadState('collector'), null);
  await store.saveState('collector', { at: 5, known: { 'a-0': 1000 } });
  assert.deepEqual(await store.loadState('collector'), { at: 5, known: { 'a-0': 1000 } });
  await store.putPrices('202612151200', { t: 1, spot: { BTC: 1 }, n: 1, markets: { '0xaaa': [0.4, 0.5] } });
  assert.equal(typeof db.docs.get('fin_prices/202612151200').markets, 'string');
  await store.upsertMarkets([{ cid: '0xaaa', final: false }]);
  await store.upsertMarkets([{ cid: '0xaaa', final: true, firstWon: true }]);
  assert.deepEqual(db.docs.get('fin_markets/0xaaa'), { cid: '0xaaa', final: true, firstWon: true });
  await store.bumpHealth('2026-12-15', { polls: 4, feedNew: 2, lagMax: 30 });
  await store.bumpHealth('2026-12-15', { polls: 4, feedNew: 1, lagMax: 10 });
  const h = db.docs.get('fin_health/2026-12-15');
  assert.equal(h.polls, 8); assert.equal(h.feedNew, 3); assert.equal(h.lagMax, undefined);
});
