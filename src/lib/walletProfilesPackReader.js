/**
 * Browser reader for the packed wallet profiles.
 *
 * The page used to download every sharpWalletProfiles document on each load
 * and every 8 minutes after: 1,610 documents and 33.5 MB on 2026-11-29. The
 * packed copy is the same export in 6 documents and 4.6 MB, and it changes
 * only when the grade job rebuilds the profiles, a few times a day.
 *
 * One load:
 *   1. read the pointer and the export stamp (2 documents);
 *   2. the pointer must be sound and from the same export run as the stamp,
 *      which is written with the profile documents themselves;
 *   3. same generation as the copy already held: keep it, download nothing;
 *   4. otherwise read the parts, check the hash, gunzip, check the contents.
 *
 * Any failure returns { ok: false, reason } and the page reads the full
 * collection as it did before. The reader never throws and never returns
 * part of a copy.
 *
 * Firestore, gunzip and the hash are passed in, so the test drives the code
 * the page ships. gunzipBytes and sha256Hex below use only web-standard
 * globals, which Node also has.
 */

import {
  checkPackPointer,
  joinPackParts,
  packPartId,
  profilesFromPackPayload,
} from './walletProfilesPack.js';

/**
 * The export stamp, written with the profile documents. Same names as
 * scripts/lib/loadWalletProfiles.js, which the browser cannot import (it
 * reads files); the test holds the two together.
 */
export const WALLET_PROFILES_STAMP_COLLECTION = 'walletProfilesMeta';
export const WALLET_PROFILES_STAMP_DOC_ID = 'current';

/** A Firestore Timestamp, a Date, or an ISO string, as milliseconds. null when it is none of those. */
export function stampMs(raw) {
  if (raw == null) return null;
  if (typeof raw.toMillis === 'function') return raw.toMillis();
  if (typeof raw.toDate === 'function') return raw.toDate().getTime();
  if (raw instanceof Date) return Number.isFinite(raw.getTime()) ? raw.getTime() : null;
  if (typeof raw !== 'string') return null;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : null;
}

/**
 * Is the packed copy from the same export run as the profile documents?
 * The stamp (walletProfilesMeta/current) is written right after the profile
 * documents. The pack is published later in the same job. Between the two,
 * or when the publish failed, the pack is the older copy and is not used.
 */
export function packMatchesStamp(pointer, stamp) {
  if (!stamp || typeof stamp !== 'object') return { ok: false, reason: 'no export stamp' };
  const stampAt = stampMs(stamp.generatedAt);
  if (stampAt == null) return { ok: false, reason: 'export stamp has no generatedAt' };
  if (stampAt !== Date.parse(pointer.generatedAt)) {
    return {
      ok: false,
      reason: `packed copy is from ${pointer.generatedAt}, profile documents are from ${new Date(stampAt).toISOString()}`,
    };
  }
  if (stamp.walletCount !== pointer.walletCount) {
    return { ok: false, reason: `packed copy has ${pointer.walletCount} profiles, stamp says ${stamp.walletCount}` };
  }
  return { ok: true };
}

/** Bytes out of a Firestore bytes field (web SDK Bytes, Node Buffer, or Uint8Array). null otherwise. */
export function bytesOf(value) {
  if (value instanceof Uint8Array) return value;
  if (value && typeof value.toUint8Array === 'function') {
    const out = value.toUint8Array();
    return out instanceof Uint8Array ? out : null;
  }
  return null;
}

/** gunzip with the platform's DecompressionStream. Throws where there is none. */
export async function gunzipBytes(bytes) {
  if (typeof DecompressionStream !== 'function' || typeof Response !== 'function' || typeof Blob !== 'function') {
    throw new Error('this browser cannot gunzip');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** SHA-256 as lowercase hex with Web Crypto. Throws where there is none. */
export async function sha256Hex(bytes) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('this browser cannot hash');
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
  let hex = '';
  for (const b of digest) hex += b.toString(16).padStart(2, '0');
  return hex;
}

const message = (err) => (err && err.message ? err.message : String(err));

/**
 * readPointer()  -> the walletProfilesPacked/current data, or null
 * readStamp()    -> the walletProfilesMeta/current data, or null
 * readPart(id)   -> the part document's data ({ generation, index, data }), or null
 *
 * Returns load(), which resolves to
 *   { ok: true, profiles: Map, generation, generatedAt, downloaded: bool }
 *   { ok: false, reason }
 * A second load of the same generation returns the same Map.
 */
export function createPackedProfilesLoader({
  readPointer,
  readStamp,
  readPart,
  gunzip = gunzipBytes,
  hash = sha256Hex,
}) {
  let held = null; // { generation, sha256, generatedAt, profiles }

  return async function load() {
    try {
      const [pointer, stamp] = await Promise.all([readPointer(), readStamp()]);
      const checked = checkPackPointer(pointer);
      if (!checked.ok) return { ok: false, reason: checked.reason };
      const current = packMatchesStamp(pointer, stamp);
      if (!current.ok) return { ok: false, reason: current.reason };

      if (held && held.generation === pointer.generation && held.sha256 === pointer.sha256) {
        return {
          ok: true, profiles: held.profiles, generation: held.generation, generatedAt: held.generatedAt, downloaded: false,
        };
      }

      const ids = Array.from({ length: pointer.partCount }, (_, i) => packPartId(pointer.generation, i));
      const docs = await Promise.all(ids.map((id) => readPart(id)));
      const parts = docs.map((d, i) => {
        if (!d) throw new Error(`part ${i} is missing`);
        return { generation: d.generation, index: d.index, data: bytesOf(d.data) };
      });
      const gzip = joinPackParts(pointer, parts);
      const got = await hash(gzip);
      if (got !== pointer.sha256) throw new Error(`hash ${String(got).slice(0, 12)}…, pointer says ${pointer.sha256.slice(0, 12)}…`);
      const jsonBytes = await gunzip(gzip);
      if (!(jsonBytes instanceof Uint8Array) || jsonBytes.length !== pointer.jsonBytes) {
        throw new Error(`${jsonBytes?.length} bytes after gunzip, pointer says ${pointer.jsonBytes}`);
      }
      const payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes));
      const byId = profilesFromPackPayload(pointer, payload);
      const profiles = new Map(Object.entries(byId));

      held = { generation: pointer.generation, sha256: pointer.sha256, generatedAt: pointer.generatedAt, profiles };
      return {
        ok: true, profiles, generation: held.generation, generatedAt: held.generatedAt, downloaded: true,
      };
    } catch (err) {
      return { ok: false, reason: message(err) };
    }
  };
}
