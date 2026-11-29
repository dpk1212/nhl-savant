/**
 * Which walletBets rows need writing.
 *
 * syncWalletBets.js rebuilt every row on every grade run and wrote all of
 * them: 153,694 writes a run on 2026-11-29, about three runs a day, almost
 * all of them rewriting a row with the values it already held.
 *
 * Each row now carries a signature of everything the sync wrote to it. A run
 * builds the same rows it always did, reads the stored signatures, and
 * writes only the rows whose signature is missing or different.
 *
 * WHAT STAYS THE SAME
 * A row can receive more than one write in a run (one from the wallet's
 * position, one from the pick snapshot), and the later write wins on the
 * fields they share. A changed row therefore gets every one of its writes
 * again, in the same order as before, so it ends up exactly as a full run
 * would leave it. The signature covers all of a row's writes together.
 *
 * WHAT CHANGES
 * updatedAt used to move on every run. It now moves when the row's
 * contents change.
 *
 * The signature is stored with the row's last write only. If a run dies
 * between a row's first and last write, the row keeps its old signature and
 * the next run writes it in full.
 */

import { createHash } from 'crypto';

export const WALLET_BETS_SIG_FIELD = 'syncSig';
/** Bump when the sync writes a different shape, so every row is rewritten once. */
export const WALLET_BETS_SIG_VERSION = 1;

/** JSON with object keys in sorted order, so the same contents always give the same text. */
export function stableStringify(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) return `"#${String(value)}"`;
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  // Firestore timestamps and dates: by their instant, not by their class.
  if (typeof value.toMillis === 'function') return `"#t${value.toMillis()}"`;
  if (value instanceof Date) return `"#t${value.getTime()}"`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

/** One signature for all of a row's writes, in order. ops: [{ source, data }] */
export function rowSignature(ops) {
  const text = stableStringify(ops.map((op) => [op.source, op.data]));
  return `${WALLET_BETS_SIG_VERSION}:${createHash('sha256').update(text).digest('hex').slice(0, 24)}`;
}

/**
 * rows: [{ id, source, data }] in the order a full run writes them.
 * storedSigs: Map of row id -> stored signature (absent when the row has none).
 * full: write every row whatever the signatures say.
 *
 * Returns { writes, rowCount, changedRows, unchangedRows, newRows }.
 * writes keeps the order of rows; each entry is { id, source, data, sig }
 * where sig is set on the row's last write only and is null otherwise.
 */
export function planWalletBetWrites(rows, storedSigs, { full = false } = {}) {
  const opsById = new Map();
  rows.forEach((row, index) => {
    if (!opsById.has(row.id)) opsById.set(row.id, []);
    opsById.get(row.id).push({ index, source: row.source, data: row.data });
  });
  const sigById = new Map();
  const lastIndexById = new Map();
  let changedRows = 0;
  let newRows = 0;
  const writeIds = new Set();
  for (const [id, ops] of opsById) {
    const sig = rowSignature(ops);
    sigById.set(id, sig);
    lastIndexById.set(id, ops[ops.length - 1].index);
    const stored = storedSigs?.get(id);
    if (full || stored !== sig) {
      writeIds.add(id);
      if (stored == null) newRows += 1;
      else changedRows += 1;
    }
  }
  const writes = [];
  rows.forEach((row, index) => {
    if (!writeIds.has(row.id)) return;
    writes.push({
      id: row.id,
      source: row.source,
      data: row.data,
      sig: lastIndexById.get(row.id) === index ? sigById.get(row.id) : null,
    });
  });
  return {
    writes,
    rowCount: opsById.size,
    changedRows,
    newRows,
    unchangedRows: opsById.size - writeIds.size,
  };
}

const same = (a, b) => stableStringify(a) === stableStringify(b);

/**
 * Does the stored row already hold everything this write would set?
 * Maps are compared key by key (a merge write leaves other keys alone);
 * everything else must be equal. Returns the first field path that differs,
 * or null when the write would change nothing.
 */
export function firstDifference(stored, data, path = '') {
  for (const [key, want] of Object.entries(data)) {
    if (want === undefined) continue;
    const at = path ? `${path}.${key}` : key;
    const have = stored == null ? undefined : stored[key];
    const isMap = want !== null && typeof want === 'object' && !Array.isArray(want)
      && typeof want.toMillis !== 'function' && !(want instanceof Date);
    if (isMap) {
      if (have === null || typeof have !== 'object' || Array.isArray(have)) return at;
      const inner = firstDifference(have, want, at);
      if (inner) return inner;
    } else if (have === undefined || !same(have, want)) {
      // A field the row does not have at all is a difference even when the
      // write would set it to null: a full run would create it.
      return at;
    }
  }
  return null;
}

/**
 * Check one stored row against the writes a full run would make to it.
 * Later writes win on shared fields, so each field is checked against the
 * last write that sets it. Returns null when the row is as a full run would
 * leave it, else a short reason.
 */
export function rowMismatch(stored, ops) {
  if (!stored) return 'row is missing';
  const sources = Array.isArray(stored.sources) ? stored.sources : [];
  for (const op of ops) {
    if (!sources.includes(op.source)) return `sources lacks ${op.source}`;
  }
  // Fold the writes the way merge does, then compare once.
  const merge = (into, from) => {
    for (const [k, v] of Object.entries(from)) {
      if (v === undefined) continue;
      const isMap = v !== null && typeof v === 'object' && !Array.isArray(v)
        && typeof v.toMillis !== 'function' && !(v instanceof Date);
      if (isMap) {
        if (into[k] === null || typeof into[k] !== 'object' || Array.isArray(into[k])) into[k] = {};
        merge(into[k], v);
      } else {
        into[k] = v;
      }
    }
    return into;
  };
  const expected = ops.reduce((acc, op) => merge(acc, op.data), {});
  const at = firstDifference(stored, expected);
  return at ? `field ${at} differs` : null;
}
