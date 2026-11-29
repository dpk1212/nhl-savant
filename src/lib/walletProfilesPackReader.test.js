import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { buildPack } from '../../scripts/lib/walletProfilesPackNode.js';
import { WALLET_PROFILES_META_COLLECTION, WALLET_PROFILES_META_DOC_ID } from '../../scripts/lib/loadWalletProfiles.js';
import {
  WALLET_PROFILES_STAMP_COLLECTION,
  WALLET_PROFILES_STAMP_DOC_ID,
  bytesOf,
  createPackedProfilesLoader,
  gunzipBytes,
  packMatchesStamp,
  sha256Hex,
  stampMs,
} from './walletProfilesPackReader.js';

const GEN_A = '2026-11-29T17:40:00.000Z';
const GEN_B = '2026-11-29T21:10:00.000Z';

function sampleFile(count = 150, generatedAt = GEN_A, tag = 'a') {
  const profiles = {};
  for (let i = 0; i < count; i += 1) {
    const id = (i % 3 === 0 ? 'A' : 'a') + i.toString(16).padStart(5, '0');
    profiles[id] = {
      walletAddress: `0x${'0'.repeat(34)}${id}`,
      name: i % 7 === 0 ? `Señor Ünïcode ${i} 🏒 ${tag}` : null,
      bySport: {
        NBA: {
          whitelistTier: i % 4 === 0 ? 'CONFIRMED' : null,
          positions: { n: i, invested: i * 1234.56, settledPnl: 0 - i * 0.01 },
          byMarket: { ML: { priceBands: { 1: { all: { n: 3, dollarRoi: -100 } } }, sizeBands: {} } },
        },
      },
    };
  }
  return { generatedAt, whitelistVersion: 6, profiles };
}

// An in-memory Firestore holding one published generation, shaped the way
// the web SDK hands documents back: bytes fields arrive as a Bytes object
// with toUint8Array(), the stamp's generatedAt as a string.
function store(file, { partBytes = 2000 } = {}) {
  const { pointer, parts } = buildPack(file, { partBytes });
  const docs = new Map();
  for (const p of parts) {
    const copy = Uint8Array.from(p.data);
    docs.set(p.id, { formatVersion: 1, generation: p.generation, index: p.index, partCount: p.partCount, data: { toUint8Array: () => copy } });
  }
  const s = {
    pointer: { ...pointer, previousGeneration: null },
    stamp: { generatedAt: file.generatedAt, walletCount: pointer.walletCount, whitelistVersion: 6 },
    docs,
    reads: { pointer: 0, stamp: 0, parts: 0 },
  };
  s.deps = {
    readPointer: async () => { if (s.offline) throw new Error('offline'); s.reads.pointer += 1; return s.pointer; },
    readStamp: async () => { s.reads.stamp += 1; return s.stamp; },
    readPart: async (id) => { s.reads.parts += 1; return s.docs.get(id) || null; },
  };
  return s;
}

const plain = (map) => Object.fromEntries(map);

test('a load returns every profile exactly as the export wrote it', async () => {
  const file = sampleFile();
  const s = store(file);
  assert.ok(s.pointer.partCount > 1, 'the sample must span several parts');
  const out = await createPackedProfilesLoader(s.deps)();
  assert.equal(out.ok, true);
  assert.equal(out.downloaded, true);
  assert.equal(out.generation, s.pointer.generation);
  assert.ok(out.profiles instanceof Map);
  assert.equal(out.profiles.size, 150);
  assert.deepEqual(plain(out.profiles), file.profiles);
  assert.deepEqual([...out.profiles.keys()], Object.keys(file.profiles));
  assert.deepEqual(s.reads, { pointer: 1, stamp: 1, parts: s.pointer.partCount });
});

test('the same generation is not downloaded twice', async () => {
  const s = store(sampleFile());
  const load = createPackedProfilesLoader(s.deps);
  const first = await load();
  const second = await load();
  const third = await load();
  assert.equal(second.ok, true);
  assert.equal(second.downloaded, false);
  assert.equal(second.profiles, first.profiles, 'the page gets the same Map back');
  assert.equal(third.profiles, first.profiles);
  assert.deepEqual(s.reads, { pointer: 3, stamp: 3, parts: s.pointer.partCount });
});

test('a new generation is downloaded and replaces the held copy', async () => {
  const s = store(sampleFile(150, GEN_A, 'a'));
  const load = createPackedProfilesLoader(s.deps);
  const first = await load();
  const fileB = sampleFile(160, GEN_B, 'b');
  const next = store(fileB);
  s.pointer = { ...next.pointer, previousGeneration: first.generation };
  s.stamp = next.stamp;
  for (const [id, d] of next.docs) s.docs.set(id, d); // the old parts stay, as the publisher leaves them
  const second = await load();
  assert.equal(second.ok, true);
  assert.equal(second.downloaded, true);
  assert.equal(second.profiles.size, 160);
  assert.deepEqual(plain(second.profiles), fileB.profiles);
  assert.notEqual(second.profiles, first.profiles);
});

test('profile documents newer than the packed copy: not used', async () => {
  // The grade job has rewritten the profile documents and the stamp; the
  // pack is published a few minutes later, or its publish step failed.
  const s = store(sampleFile());
  s.stamp = { ...s.stamp, generatedAt: GEN_B };
  const out = await createPackedProfilesLoader(s.deps)();
  assert.equal(out.ok, false);
  assert.match(out.reason, /packed copy is from/);
  assert.equal(s.reads.parts, 0, 'nothing is downloaded');
});

test('a held copy is dropped once the profile documents move ahead of it', async () => {
  const s = store(sampleFile());
  const load = createPackedProfilesLoader(s.deps);
  assert.equal((await load()).ok, true);
  s.stamp = { ...s.stamp, generatedAt: GEN_B };
  const out = await load();
  assert.equal(out.ok, false, 'a stale held copy must not be served');
  assert.equal(out.profiles, undefined);
});

test('stamp count that disagrees, or no stamp: not used', async () => {
  const a = store(sampleFile());
  a.stamp = { ...a.stamp, walletCount: 149 };
  assert.equal((await createPackedProfilesLoader(a.deps)()).ok, false);
  const b = store(sampleFile());
  b.stamp = null;
  assert.equal((await createPackedProfilesLoader(b.deps)()).reason, 'no export stamp');
  const c = store(sampleFile());
  c.stamp = { walletCount: 150 };
  assert.equal((await createPackedProfilesLoader(c.deps)()).ok, false);
});

test('the stamp may be a Firestore timestamp', async () => {
  const s = store(sampleFile());
  const ms = Date.parse(GEN_A);
  s.stamp = { ...s.stamp, generatedAt: { toMillis: () => ms } };
  assert.equal((await createPackedProfilesLoader(s.deps)()).ok, true);
  assert.equal(stampMs({ toDate: () => new Date(ms) }), ms);
  assert.equal(stampMs(new Date(ms)), ms);
  assert.equal(stampMs(GEN_A), ms);
  assert.equal(stampMs('not a date'), null);
  assert.equal(stampMs(12345), null);
  assert.equal(stampMs(null), null);
  assert.equal(packMatchesStamp({ generatedAt: GEN_A, walletCount: 150 }, { generatedAt: GEN_A, walletCount: 150 }).ok, true);
});

test('no pointer, a rules denial, or a bad pointer: not used, never thrown', async () => {
  const none = store(sampleFile());
  none.pointer = null;
  assert.deepEqual(await createPackedProfilesLoader(none.deps)(), { ok: false, reason: 'no pointer' });

  const denied = store(sampleFile());
  denied.deps.readPointer = async () => { throw new Error('Missing or insufficient permissions.'); };
  assert.deepEqual(await createPackedProfilesLoader(denied.deps)(), { ok: false, reason: 'Missing or insufficient permissions.' });

  const future = store(sampleFile());
  future.pointer = { ...future.pointer, formatVersion: 2 };
  const out = await createPackedProfilesLoader(future.deps)();
  assert.equal(out.ok, false);
  assert.match(out.reason, /format 2/);
  assert.equal(future.reads.parts, 0);
});

test('a missing part, a part from another generation, or changed bytes: not used', async () => {
  const missing = store(sampleFile());
  missing.docs.delete([...missing.docs.keys()][1]);
  const m = await createPackedProfilesLoader(missing.deps)();
  assert.equal(m.ok, false);
  assert.match(m.reason, /part 1 is missing/);

  const mixed = store(sampleFile());
  const id = [...mixed.docs.keys()][0];
  mixed.docs.set(id, { ...mixed.docs.get(id), generation: 'another' });
  assert.equal((await createPackedProfilesLoader(mixed.deps)()).ok, false);

  const flipped = store(sampleFile());
  const fid = [...flipped.docs.keys()][0];
  const bytes = Uint8Array.from(flipped.docs.get(fid).data.toUint8Array());
  bytes[40] ^= 0xff;
  flipped.docs.set(fid, { ...flipped.docs.get(fid), data: { toUint8Array: () => bytes } });
  const f = await createPackedProfilesLoader(flipped.deps)();
  assert.equal(f.ok, false);
  assert.match(f.reason, /hash/);

  const noBytes = store(sampleFile());
  const nid = [...noBytes.docs.keys()][0];
  noBytes.docs.set(nid, { ...noBytes.docs.get(nid), data: 'not bytes' });
  assert.equal((await createPackedProfilesLoader(noBytes.deps)()).ok, false);
});

test('a browser that cannot gunzip or hash: not used', async () => {
  const s = store(sampleFile());
  const noGunzip = await createPackedProfilesLoader({ ...s.deps, gunzip: async () => { throw new Error('this browser cannot gunzip'); } })();
  assert.deepEqual(noGunzip, { ok: false, reason: 'this browser cannot gunzip' });
  const noHash = await createPackedProfilesLoader({ ...s.deps, hash: async () => { throw new Error('this browser cannot hash'); } })();
  assert.deepEqual(noHash, { ok: false, reason: 'this browser cannot hash' });
  const short = await createPackedProfilesLoader({ ...s.deps, gunzip: async (b) => (await gunzipBytes(b)).subarray(0, 100) })();
  assert.equal(short.ok, false);
  assert.match(short.reason, /bytes after gunzip/);
});

test('a failed load keeps the copy already held for the next good load', async () => {
  const s = store(sampleFile());
  const load = createPackedProfilesLoader(s.deps);
  const first = await load();
  s.offline = true;
  assert.deepEqual(await load(), { ok: false, reason: 'offline' });
  s.offline = false;
  const back = await load();
  assert.equal(back.ok, true);
  assert.equal(back.downloaded, false);
  assert.equal(back.profiles, first.profiles);
  assert.equal(s.reads.parts, s.pointer.partCount, 'parts were read once');
});

test('the web gunzip and hash agree with the ones the publisher uses', async () => {
  const { pointer, parts } = buildPack(sampleFile(), { partBytes: 5_000_000 });
  assert.equal(parts.length, 1);
  const gzip = Uint8Array.from(parts[0].data);
  assert.equal(await sha256Hex(gzip), pointer.sha256);
  const json = await gunzipBytes(gzip);
  assert.equal(json.length, pointer.jsonBytes);
  assert.equal(JSON.parse(Buffer.from(json).toString('utf8')).generatedAt, GEN_A);
  await assert.rejects(() => gunzipBytes(Uint8Array.from([1, 2, 3, 4])));
});

test('bytes come out of a Bytes object, a Buffer, or a Uint8Array', () => {
  const u8 = Uint8Array.from([1, 2, 3]);
  assert.equal(bytesOf(u8), u8);
  assert.deepEqual([...bytesOf(Buffer.from([1, 2, 3]))], [1, 2, 3]);
  assert.equal(bytesOf({ toUint8Array: () => u8 }), u8);
  assert.equal(bytesOf('abc'), null);
  assert.equal(bytesOf(null), null);
  assert.equal(bytesOf({ toUint8Array: () => 'no' }), null);
});

test('the stamp the page reads is the one the export writes', () => {
  assert.equal(WALLET_PROFILES_STAMP_COLLECTION, WALLET_PROFILES_META_COLLECTION);
  assert.equal(WALLET_PROFILES_STAMP_DOC_ID, WALLET_PROFILES_META_DOC_ID);
});
