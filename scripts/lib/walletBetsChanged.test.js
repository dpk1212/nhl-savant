import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WALLET_BETS_SIG_FIELD,
  firstDifference,
  planWalletBetWrites,
  rowMismatch,
  rowSignature,
  stableStringify,
} from './walletBetsChanged.js';

const pos = (id, over = {}) => ({
  id,
  source: 'positions',
  data: {
    walletShort: id.slice(-6), date: '2026-11-28', market: 'ML', side: 'home', outcome: 'PENDING',
    invested: 1200, pinnacleOdds: -120, flatPnl: null, settledPnl: null,
    position: { size: 1200, tier: 'A', betMultiplier: 1.4, firstSeen: null },
    sourceDocs: { positionsDocId: `pos_${id}` },
    ...over,
  },
});
const wd = (id, over = {}) => ({
  id,
  source: 'walletDetails',
  data: {
    walletShort: id.slice(-6), date: '2026-11-28', market: 'ML', side: 'home', outcome: 'PENDING',
    pinnacleOdds: -118, flatPnl: null,
    pickSnapshot: { walletBase: 0.6, rank: 3, isConsensusSide: true },
    sourceDocs: { walletDetailsDocId_sharpFlowPicks: 'pick_1' },
    ...over,
  },
});

// A stand-in for the collection: applies writes the way Firestore's
// set(..., { merge: true }) does, with arrayUnion on `sources`.
function applyWrites(store, writes) {
  const merge = (into, from) => {
    for (const [k, v] of Object.entries(from)) {
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        if (into[k] === null || typeof into[k] !== 'object') into[k] = {};
        merge(into[k], v);
      } else into[k] = v;
    }
  };
  for (const w of writes) {
    if (!store.has(w.id)) store.set(w.id, { sources: [] });
    const row = store.get(w.id);
    merge(row, structuredClone(w.data));
    if (!row.sources.includes(w.source)) row.sources.push(w.source);
    row.writeCount = (row.writeCount || 0) + 1;
    if (w.sig) row[WALLET_BETS_SIG_FIELD] = w.sig;
  }
  return store;
}
const sigsOf = (store) => new Map([...store].filter(([, r]) => r[WALLET_BETS_SIG_FIELD]).map(([id, r]) => [id, r[WALLET_BETS_SIG_FIELD]]));
const contents = (store) => Object.fromEntries([...store].map(([id, r]) => {
  const { writeCount: _w, [WALLET_BETS_SIG_FIELD]: _s, ...rest } = r;
  return [id, rest];
}));

test('the same contents give the same signature whatever the key order', () => {
  const a = rowSignature([{ source: 'positions', data: { b: 1, a: { y: 2, x: [1, 2] } } }]);
  const b = rowSignature([{ source: 'positions', data: { a: { x: [1, 2], y: 2 }, b: 1 } }]);
  assert.equal(a, b);
  assert.notEqual(a, rowSignature([{ source: 'positions', data: { b: 1, a: { y: 2, x: [2, 1] } } }]));
  assert.notEqual(a, rowSignature([{ source: 'walletDetails', data: { b: 1, a: { y: 2, x: [1, 2] } } }]));
  assert.match(a, /^1:[0-9a-f]{24}$/);
});

test('null, zero, false, empty text and a missing number stay distinct', () => {
  const texts = [null, 0, false, '', NaN, 'null', '0'].map((v) => stableStringify({ v }));
  assert.equal(new Set(texts).size, texts.length);
  assert.equal(stableStringify({ a: undefined, b: 1 }), stableStringify({ b: 1 }));
  const ts = { toMillis: () => 1764400000000 };
  assert.equal(stableStringify({ t: ts }), stableStringify({ t: new Date(1764400000000) }));
  assert.notEqual(stableStringify({ t: ts }), stableStringify({ t: new Date(1764400000001) }));
});

test('first run: no signatures stored, every row is written, in the old order', () => {
  const rows = [pos('g1_a'), pos('g1_b'), wd('g1_a')];
  const plan = planWalletBetWrites(rows, new Map());
  assert.deepEqual(plan.writes.map((w) => [w.id, w.source]), [['g1_a', 'positions'], ['g1_b', 'positions'], ['g1_a', 'walletDetails']]);
  assert.equal(plan.newRows, 2);
  assert.equal(plan.unchangedRows, 0);
  // The signature rides on each row's last write only.
  assert.deepEqual(plan.writes.map((w) => Boolean(w.sig)), [false, true, true]);
});

test('second run with nothing changed writes nothing', () => {
  const rows = [pos('g1_a'), pos('g1_b'), wd('g1_a')];
  const store = applyWrites(new Map(), planWalletBetWrites(rows, new Map()).writes);
  const plan = planWalletBetWrites([pos('g1_a'), pos('g1_b'), wd('g1_a')], sigsOf(store));
  assert.equal(plan.writes.length, 0);
  assert.equal(plan.unchangedRows, 2);
  assert.equal(plan.rowCount, 2);
});

test('a graded bet is written, its neighbours are not', () => {
  const store = applyWrites(new Map(), planWalletBetWrites([pos('g1_a'), pos('g1_b'), wd('g1_a')], new Map()).writes);
  const graded = [pos('g1_a'), pos('g1_b', { outcome: 'WIN', settledPnl: 1000, flatPnl: 0.833 }), wd('g1_a')];
  const plan = planWalletBetWrites(graded, sigsOf(store));
  assert.deepEqual(plan.writes.map((w) => w.id), ['g1_b']);
  assert.equal(plan.changedRows, 1);
  assert.equal(plan.unchangedRows, 1);
});

test('a row with two writes gets both again when either changes, so the later one still wins', () => {
  // positions and the pick snapshot both set outcome, pinnacleOdds and flatPnl.
  const store = applyWrites(new Map(), planWalletBetWrites([pos('g1_a'), wd('g1_a')], new Map()).writes);
  assert.equal(store.get('g1_a').pinnacleOdds, -118, 'the pick snapshot write is last and wins');

  // Only the position changed (the bet got bigger).
  const next = [pos('g1_a', { invested: 5000 }), wd('g1_a')];
  const plan = planWalletBetWrites(next, sigsOf(store));
  assert.deepEqual(plan.writes.map((w) => w.source), ['positions', 'walletDetails']);

  const changedOnly = applyWrites(structuredClone(store), plan.writes);
  const fullRun = applyWrites(structuredClone(store), planWalletBetWrites(next, new Map(), { full: true }).writes);
  assert.deepEqual(contents(changedOnly), contents(fullRun));
  assert.equal(changedOnly.get('g1_a').pinnacleOdds, -118);
  assert.equal(changedOnly.get('g1_a').invested, 5000);
});

test('over many runs, writing only changed rows leaves the collection as full runs would', () => {
  // A deterministic stream of slates: bets appear, grow, get graded, get regraded.
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const state = new Map(); // id -> { invested, outcome, hasWd, odds }
  const build = () => {
    const rows = [];
    for (const [id, b] of state) rows.push(pos(id, { invested: b.invested, outcome: b.outcome, settledPnl: b.outcome === 'PENDING' ? null : b.invested }));
    for (const [id, b] of state) if (b.hasWd) rows.push(wd(id, { outcome: b.outcome, pinnacleOdds: b.odds }));
    return rows;
  };
  const lean = new Map();
  const full = new Map();
  let leanWrites = 0;
  let fullWrites = 0;
  for (let run = 0; run < 40; run += 1) {
    for (let k = 0; k < 6; k += 1) state.set(`r${run}_w${k}`, { invested: 100 + k, outcome: 'PENDING', hasWd: rnd() < 0.5, odds: -110 });
    for (const [, b] of state) {
      const r = rnd();
      if (r < 0.04) b.invested += 50;
      else if (r < 0.10 && b.outcome === 'PENDING') b.outcome = rnd() < 0.5 ? 'WIN' : 'LOSS';
      else if (r < 0.11 && b.outcome !== 'PENDING') b.outcome = b.outcome === 'WIN' ? 'LOSS' : 'WIN';
      else if (r < 0.13) b.hasWd = true;
    }
    const rows = build();
    const leanPlan = planWalletBetWrites(rows, sigsOf(lean));
    applyWrites(lean, leanPlan.writes);
    leanWrites += leanPlan.writes.length;
    const fullPlan = planWalletBetWrites(rows, new Map(), { full: true });
    applyWrites(full, fullPlan.writes);
    fullWrites += fullPlan.writes.length;
    assert.deepEqual(contents(lean), contents(full), `run ${run}`);
    // And the read-only check agrees.
    const opsById = new Map();
    for (const r of rows) { if (!opsById.has(r.id)) opsById.set(r.id, []); opsById.get(r.id).push(r); }
    for (const [id, ops] of opsById) assert.equal(rowMismatch(lean.get(id), ops), null, `run ${run} ${id}`);
  }
  assert.ok(leanWrites < fullWrites / 4, `${leanWrites} writes against ${fullWrites}`);
});

test('a run that dies between a row\'s two writes is repaired by the next run', () => {
  const rows = [pos('g1_a'), wd('g1_a')];
  const plan = planWalletBetWrites(rows, new Map());
  const store = applyWrites(new Map(), plan.writes.slice(0, 1)); // the first batch landed, the second did not
  assert.equal(store.get('g1_a')[WALLET_BETS_SIG_FIELD], undefined, 'no signature without the last write');
  const again = planWalletBetWrites(rows, sigsOf(store));
  assert.equal(again.writes.length, 2);
  applyWrites(store, again.writes);
  assert.equal(planWalletBetWrites(rows, sigsOf(store)).writes.length, 0);
});

test('--full writes every row whatever is stored', () => {
  const rows = [pos('g1_a'), pos('g1_b')];
  const store = applyWrites(new Map(), planWalletBetWrites(rows, new Map()).writes);
  const plan = planWalletBetWrites(rows, sigsOf(store), { full: true });
  assert.equal(plan.writes.length, 2);
  assert.equal(plan.unchangedRows, 0);
});

test('the read-only check finds a missing row, a changed field and a missing source', () => {
  const rows = [pos('g1_a'), wd('g1_a')];
  const store = applyWrites(new Map(), planWalletBetWrites(rows, new Map()).writes);
  const ops = rows.map((r) => ({ source: r.source, data: r.data }));
  assert.equal(rowMismatch(store.get('g1_a'), ops), null);
  assert.equal(rowMismatch(undefined, ops), 'row is missing');
  const edited = structuredClone(store.get('g1_a'));
  edited.position.tier = 'B';
  assert.equal(rowMismatch(edited, ops), 'field position.tier differs');
  const oneSource = { ...structuredClone(store.get('g1_a')), sources: ['positions'] };
  assert.equal(rowMismatch(oneSource, ops), 'sources lacks walletDetails');
  // Extra fields an older run left behind are not a difference: merge keeps them.
  const extra = { ...structuredClone(store.get('g1_a')), legacy: 1, position: { ...store.get('g1_a').position, old: true } };
  assert.equal(rowMismatch(extra, ops), null);
  assert.equal(firstDifference({ a: { b: 1 } }, { a: { b: 1 } }), null);
  assert.equal(firstDifference({ a: 1 }, { a: { b: 1 } }), 'a');
  assert.equal(firstDifference({ a: null }, { a: null }), null);
  assert.equal(firstDifference({}, { a: null }), 'a');
});
