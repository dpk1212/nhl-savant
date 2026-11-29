import assert from 'node:assert/strict';
import test from 'node:test';
import { Buffer } from 'buffer';
import { randomBytes } from 'crypto';
import { gzipSync } from 'zlib';
import {
  CLV_LEDGER_DOC_VERSION_GZIP,
  CLV_LEDGER_MAX_GZIP_BYTES,
  CLV_LEDGER_WARN_GZIP_BYTES,
  FIRESTORE_FIELD_MAX_BYTES,
  packClvLedgerDoc,
  unpackClvLedgerDoc,
} from './clvLedgerStore.js';
import { hydrateClvLedger, serializeClvLedger } from '../../src/lib/walletClvSkill.js';

const day = (i) => `2026-${String(4 + (i % 8)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`;

/** A ledger shaped like the real one: wallet → [{ date, clv }]. */
function ledgerOf(wallets, eventsEach, seed = 1) {
  const map = new Map();
  let x = seed;
  const next = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  for (let w = 0; w < wallets; w += 1) {
    const rows = [];
    for (let e = 0; e < eventsEach; e += 1) rows.push({ date: day(w + e), clv: Math.round((next() - 0.5) * 2000) / 10000 });
    map.set(`w${String(w).padStart(5, '0')}`.slice(0, 6), rows);
  }
  return map;
}

// Compared as one string: hydrateClvLedger() sorts each wallet's events by
// date, so the check is that the stored ledger hydrates to exactly what the
// plain ledgerJson string hydrated to before. (A failed deepEqual on a
// ledger this size spends minutes building its diff.)
const asText = (map) => JSON.stringify([...map].map(([k, rows]) => [k, rows.map((r) => [r.date, r.clv])]));

test('a packed ledger opens to the same ledger', () => {
  const ledger = ledgerOf(300, 40);
  const payload = serializeClvLedger(ledger, { since: '2026-04-01' });
  const packed = packClvLedgerDoc(payload);
  assert.equal(packed.ok, true);
  assert.equal(packed.doc.version, CLV_LEDGER_DOC_VERSION_GZIP);
  assert.equal(packed.doc.encoding, 'gzip');
  assert.equal('ledgerJson' in packed.doc, false);
  assert.equal(packed.doc.walletCount, payload.walletCount);
  assert.equal(packed.doc.eventCount, payload.eventCount);
  assert.equal(packed.doc.since, '2026-04-01');
  assert.equal(packed.doc.jsonBytes, Buffer.byteLength(payload.ledgerJson));
  assert.equal(packed.doc.gzipBytes, packed.doc.ledgerGz.length);

  const opened = unpackClvLedgerDoc(packed.doc);
  assert.equal(opened.ledgerJson, payload.ledgerJson);
  const before = hydrateClvLedger(payload);
  const after = hydrateClvLedger(opened);
  assert.equal(after.size, 300);
  assert.equal([...after.values()].reduce((n, rows) => n + rows.length, 0), 300 * 40);
  assert.ok(asText(after) === asText(before), 'gzipped ledger hydrates to the same ledger');
});

test('the document written before this change still reads the same', () => {
  const ledger = ledgerOf(50, 12, 7);
  const oldDoc = { ...serializeClvLedger(ledger), updatedAt: { toDate: () => new Date() } };
  const opened = unpackClvLedgerDoc(oldDoc);
  assert.equal(opened, oldDoc);
  assert.equal(hydrateClvLedger(opened).size, 50);
  assert.ok(asText(hydrateClvLedger(opened)) === asText(hydrateClvLedger(serializeClvLedger(ledger))));
});

test('bytes come back from Firestore as a Buffer or a Uint8Array', () => {
  const payload = serializeClvLedger(ledgerOf(20, 5, 3));
  const { doc } = packClvLedgerDoc(payload);
  const asU8 = { ...doc, ledgerGz: new Uint8Array(doc.ledgerGz) };
  assert.equal(unpackClvLedgerDoc(asU8).ledgerJson, payload.ledgerJson);
  const asBlob = { ...doc, ledgerGz: { toUint8Array: () => new Uint8Array(doc.ledgerGz) } };
  assert.equal(unpackClvLedgerDoc(asBlob).ledgerJson, payload.ledgerJson);
});

test('a ledger the size that broke the grade job now fits with room to spare', () => {
  // 2026-11-28: 1,147 wallets, 31,540 events, 1,077,731 bytes of JSON.
  const payload = serializeClvLedger(ledgerOf(1147, 28, 11));
  assert.ok(Buffer.byteLength(payload.ledgerJson) > 700_000);
  const packed = packClvLedgerDoc(payload);
  assert.equal(packed.ok, true);
  assert.ok(packed.gzipBytes < FIRESTORE_FIELD_MAX_BYTES / 2, `gzip ${packed.gzipBytes}`);
});

test('a ledger too large even gzipped is refused, not thrown', () => {
  // Random bytes do not compress.
  const junk = randomBytes(1_400_000).toString('base64');
  const packed = packClvLedgerDoc({ version: 1, since: '2026-04-01', walletCount: 1, eventCount: 1, ledgerJson: junk });
  assert.equal(packed.ok, false);
  assert.ok(packed.gzipBytes > CLV_LEDGER_MAX_GZIP_BYTES);
  assert.match(packed.reason, /gzipped/);
});

test('the warning starts before the limit', () => {
  assert.ok(CLV_LEDGER_WARN_GZIP_BYTES < CLV_LEDGER_MAX_GZIP_BYTES);
  assert.ok(CLV_LEDGER_MAX_GZIP_BYTES < FIRESTORE_FIELD_MAX_BYTES);
  assert.equal(packClvLedgerDoc(serializeClvLedger(ledgerOf(10, 3))).warn, false);
});

test('nothing to store, and bytes that will not open, do not throw', () => {
  assert.equal(packClvLedgerDoc({}).ok, false);
  assert.equal(packClvLedgerDoc(null).ok, false);
  assert.equal(unpackClvLedgerDoc(null), null);
  const missing = unpackClvLedgerDoc({ version: 2 });
  assert.equal(hydrateClvLedger(missing).size, 0);
  const broken = unpackClvLedgerDoc({ version: 2, ledgerGz: Buffer.from('not gzip') });
  assert.ok(broken.unpackError);
  assert.equal(hydrateClvLedger(broken).size, 0);
  // A valid gzip of something that is not the ledger also reads as empty.
  const wrong = unpackClvLedgerDoc({ version: 2, ledgerGz: gzipSync(Buffer.from('[1,2,3]')) });
  assert.equal(hydrateClvLedger(wrong).size, 0);
});
