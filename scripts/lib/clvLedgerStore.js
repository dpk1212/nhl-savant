/**
 * How the CLV skill ledger is stored in clvSkillLedger/current.
 *
 * Until 2026-11-28 the ledger was one JSON string field (`ledgerJson`).
 * Firestore allows 1,048,487 bytes in one field. The ledger reached
 * 1,077,731 bytes on 2026-11-28, the write threw, and because it sits
 * ahead of the profile write in exportWalletProfiles.js, every grade run
 * from then on stopped before rebuilding the wallet profiles.
 *
 * Now the same JSON string is stored gzipped in a bytes field (`ledgerGz`).
 * Nothing about the ledger's contents changes: unpackClvLedgerDoc() returns
 * the exact string serializeClvLedger() produced, and hydrateClvLedger()
 * reads it as before.
 *
 * The reader takes both shapes, so the document written before this change
 * keeps working until the next grade run replaces it.
 *
 * Node only (zlib). Keep it out of src/lib: the page imports
 * src/lib/walletClvSkill.js.
 */

import { Buffer } from 'buffer';
import { gunzipSync, gzipSync } from 'zlib';

export const CLV_LEDGER_DOC_VERSION_GZIP = 2;
export const CLV_LEDGER_ENCODING_GZIP = 'gzip';

/** Firestore's limit for one field value. */
export const FIRESTORE_FIELD_MAX_BYTES = 1_048_487;
/** Above this the ledger is not written. Leaves room for the other fields. */
export const CLV_LEDGER_MAX_GZIP_BYTES = 950_000;
/** From here the export prints a warning on every run. */
export const CLV_LEDGER_WARN_GZIP_BYTES = 600_000;

/**
 * Turn serializeClvLedger() output into the document to store.
 * Returns { ok: true, doc, jsonBytes, gzipBytes, warn } or
 * { ok: false, reason, jsonBytes, gzipBytes }. Never throws on size: the
 * caller decides what to do, so a ledger that outgrows the document can no
 * longer stop the profile rebuild.
 */
export function packClvLedgerDoc(payload) {
  const ledgerJson = payload?.ledgerJson;
  if (typeof ledgerJson !== 'string' || !ledgerJson.length) {
    return { ok: false, reason: 'no ledgerJson string to store', jsonBytes: 0, gzipBytes: 0 };
  }
  const jsonBytes = Buffer.byteLength(ledgerJson, 'utf8');
  const ledgerGz = gzipSync(Buffer.from(ledgerJson, 'utf8'), { level: 9 });
  const gzipBytes = ledgerGz.length;
  if (gzipBytes > CLV_LEDGER_MAX_GZIP_BYTES) {
    return {
      ok: false,
      reason: `ledger is ${gzipBytes} bytes gzipped (limit ${CLV_LEDGER_MAX_GZIP_BYTES})`,
      jsonBytes,
      gzipBytes,
    };
  }
  // Round trip before anything is written: the stored bytes must open to the same string.
  if (gunzipSync(ledgerGz).toString('utf8') !== ledgerJson) {
    return { ok: false, reason: 'gzip round trip did not return the same ledger', jsonBytes, gzipBytes };
  }
  const { ledgerJson: _dropped, ...rest } = payload;
  return {
    ok: true,
    doc: {
      ...rest,
      version: CLV_LEDGER_DOC_VERSION_GZIP,
      encoding: CLV_LEDGER_ENCODING_GZIP,
      jsonBytes,
      gzipBytes,
      ledgerGz,
    },
    jsonBytes,
    gzipBytes,
    warn: gzipBytes >= CLV_LEDGER_WARN_GZIP_BYTES,
  };
}

const asBuffer = (value) => {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  // Firestore web/REST shapes, in case a caller ever hands one over.
  if (typeof value.toUint8Array === 'function') return Buffer.from(value.toUint8Array());
  return null;
};

/**
 * Give hydrateClvLedger() a document it can read, whichever way the ledger
 * was stored. A gzipped document comes back with `ledgerJson` filled in; an
 * old-style document comes back untouched. A document that cannot be opened
 * comes back without a ledger, which hydrateClvLedger() reads as empty (the
 * sync logs it and carries on, as it already does for a missing document).
 */
export function unpackClvLedgerDoc(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  if (typeof doc.ledgerJson === 'string' && doc.ledgerJson.length) return doc;
  const bytes = asBuffer(doc.ledgerGz);
  if (!bytes) return doc;
  const { ledgerGz: _bytes, ...rest } = doc;
  try {
    return { ...rest, ledgerJson: gunzipSync(bytes).toString('utf8') };
  } catch (err) {
    return { ...rest, unpackError: err?.message || String(err) };
  }
}
