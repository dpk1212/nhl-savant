import assert from 'node:assert/strict';
import { checkSites, judgeAll, judgeFile, writtenAt } from '../scripts/checkSiteFreshness.mjs';

const T = Date.parse('2026-12-04T20:00:00Z');
const min = (n) => T + n * 60000;
const side = (ms) => ({ ok: true, status: 200, ms });

// The file's own stamp wins over the header.
assert.deepEqual(writtenAt({ body: { updatedAt: '2026-12-04T20:00:00Z' }, lastModified: 'Fri, 04 Dec 2026 20:07:55 GMT' }), { ms: T, from: 'updatedAt' });
assert.equal(writtenAt({ body: { NHL: {} }, lastModified: 'Fri, 04 Dec 2026 20:00:00 GMT' }).from, 'Last-Modified');
assert.equal(writtenAt({ body: [1, 2], lastModified: 'Fri, 04 Dec 2026 20:00:00 GMT' }).ms, T);
assert.equal(writtenAt({ body: null, lastModified: null }).ms, null);
assert.equal(writtenAt({ body: { updatedAt: 'nonsense' }, lastModified: 'nonsense' }).ms, null);

const j = (o, n, extra = {}) => judgeFile({ file: 'f.json', oldSide: o, newSide: n, ...extra });
assert.equal(j(side(min(0)), side(min(0))).level, 'ok');
assert.equal(j(side(min(0)), side(min(0))).note, 'same data');
assert.equal(j(side(min(13)), side(min(0))).level, 'ok', 'one cycle behind is normal');
assert.equal(j(side(min(40)), side(min(0))).level, 'ok', 'at the limit');
assert.equal(j(side(min(41)), side(min(0))).level, 'fail');
assert.equal(j(side(min(41)), side(min(0))).lagMin, 41);
assert.equal(j(side(min(0)), side(min(5))).level, 'ok', 'new ahead (old edge cache) is fine');
assert.equal(j(side(min(20)), side(min(0)), { maxLagMin: 15 }).level, 'fail');
// New address down is always a failure; old address down cannot be compared.
assert.equal(j(side(min(0)), { ok: false, status: 404, ms: null }).level, 'fail');
assert.match(j(side(min(0)), { ok: false, status: 404, ms: null }).note, /HTTP 404/);
assert.equal(j(side(min(0)), { ok: false, status: 0, ms: null, error: 'ENOTFOUND' }).level, 'fail');
assert.equal(j({ ok: false, status: 503, ms: null }, side(min(0))).level, 'unknown');
assert.equal(j(side(null), side(min(0))).level, 'unknown');

assert.equal(judgeAll([]), 'fail');
assert.equal(judgeAll([{ level: 'ok' }, { level: 'unknown' }]), 'ok');
assert.equal(judgeAll([{ level: 'ok' }, { level: 'fail' }]), 'fail');
assert.equal(judgeAll([{ level: 'unknown' }, { level: 'unknown' }]), 'fail', 'nothing comparable is not a pass');

// End to end with a fake network.
const site = (map) => async (url) => {
  const u = new URL(url);
  const hit = map[`${u.origin}${u.pathname}`];
  if (hit === 'throw') throw Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  if (!hit) return { ok: false, status: 404, headers: new Map(), json: async () => ({}) };
  return {
    ok: true,
    status: 200,
    headers: { get: (k) => (k === 'last-modified' ? hit.lastModified || null : null) },
    json: async () => { if (hit.body === undefined) throw new Error('not json'); return hit.body; },
  };
};
const run = (map) => checkSites({ oldOrigin: 'https://old.test', newOrigin: 'https://new.test', files: ['a.json', 'b.json'], fetchImpl: site(map), now: min(10) });

let out = await run({
  'https://old.test/a.json': { body: { updatedAt: new Date(min(0)).toISOString() } },
  'https://new.test/a.json': { body: { updatedAt: new Date(min(0)).toISOString() } },
  'https://old.test/b.json': { body: [1], lastModified: new Date(min(5)).toUTCString() },
  'https://new.test/b.json': { body: [1], lastModified: new Date(min(1)).toUTCString() },
});
assert.equal(out.level, 'ok');
assert.deepEqual(out.results.map((r) => r.lagMin), [0, 4]);
assert.equal(out.results[0].sourceAgeMin, 10);

out = await run({
  'https://old.test/a.json': { body: { updatedAt: new Date(min(0)).toISOString() } },
  'https://new.test/a.json': { body: { updatedAt: new Date(min(-60)).toISOString() } },
  'https://old.test/b.json': { body: [1], lastModified: new Date(min(0)).toUTCString() },
  'https://new.test/b.json': { body: [1], lastModified: new Date(min(0)).toUTCString() },
});
assert.equal(out.level, 'fail', 'one stale file fails the check');
assert.equal(out.results[0].lagMin, 60);

out = await run({ 'https://old.test/a.json': { body: { updatedAt: new Date(min(0)).toISOString() } }, 'https://old.test/b.json': { body: [1] } });
assert.equal(out.level, 'fail', 'new address serving nothing');

out = await run({ 'https://old.test/a.json': { body: {} }, 'https://new.test/a.json': 'throw', 'https://new.test/b.json': 'throw' });
assert.equal(out.level, 'fail');
assert.equal(out.results[0].newSide.error, 'ENOTFOUND');

console.log('checkSiteFreshness ok');
