/**
 * Where a member's My Flow lives:
 *   flow_members/{uid}                 handle, prefs (alerted is the server's)
 *   flow_members/{uid}/positions/{id}  one doc per tail or fade
 *   flow_handles/{name}                { uid }: who holds a public name
 *
 * Every create, and every change to the stance, stake or price, carries
 * stampedAt = serverTimestamp(), which firestore.rules holds to the
 * request time. The hourly board build (scripts/buildMyFlowBoard.mjs)
 * keeps its own ledger from those stamps and grades from the pick docs,
 * so nothing a member edits afterwards changes the public board.
 *
 * Until scripts/migrateMyFlow.mjs has run for a member, the old single doc
 * (user_sharp_actions/{uid}_flow) is read as well, read-only.
 */
import {
  collection, deleteDoc, doc, getDoc, getDocs, runTransaction, serverTimestamp, setDoc, writeBatch,
} from 'firebase/firestore';
import { makeHandle } from './myFlow.js';
import { handleProblem, normalizeHandle } from './flowHandles.js';
import { CORE_FIELDS, DEFAULT_PREFS, needsStamp, readPrefs } from './myFlowPrefs.js';

export { CORE_FIELDS, DEFAULT_PREFS, needsStamp, readPrefs };



/** A cleaned name, or null when it cannot be used. */
export function cleanHandle(text) {
  const h = normalizeHandle(text);
  return handleProblem(h) ? null : h;
}

const memberRef = (db, uid) => doc(db, 'flow_members', uid);
const posRef = (db, uid, id) => doc(db, 'flow_members', uid, 'positions', id);
const legacyRef = (db, uid) => doc(db, 'user_sharp_actions', `${uid}_flow`);



export async function loadFlow(db, uid) {
  const [mSnap, pSnap, lSnap] = await Promise.all([
    getDoc(memberRef(db, uid)),
    getDocs(collection(db, 'flow_members', uid, 'positions')),
    getDoc(legacyRef(db, uid)).catch(() => null),
  ]);
  const m = mSnap.exists() ? mSnap.data() : {};
  const legacy = lSnap && lSnap.exists() ? lSnap.data() : {};
  const byId = new Map(Object.values(legacy.positions || {}).map((p) => [p.id, { ...p, legacy: true }]));
  pSnap.forEach((d) => byId.set(d.id, { ...d.data(), id: d.id }));
  return {
    handle: m.handle || legacy.handle || makeHandle(uid),
    positions: [...byId.values()],
    prefs: readPrefs(m.prefs || legacy.prefs),
  };
}

/**
 * prev: the position before this save (null for a new one). A new
 * position or a change to its core is stamped by the server.
 */
export async function savePosition(db, uid, handle, pos, prev = null) {
  const { legacy: _legacy, stampedAt: _stamped, ...data } = pos;
  if (needsStamp(pos, prev) || pos.legacy) {
    await setDoc(posRef(db, uid, pos.id), { ...data, stampedAt: serverTimestamp(), updatedAt: Date.now() });
  } else {
    await setDoc(posRef(db, uid, pos.id), { ...data, updatedAt: Date.now() }, { merge: true });
  }
}

export async function removePosition(db, uid, id) {
  await deleteDoc(posRef(db, uid, id));
}

/**
 * Claims `handle` for this member and releases the old one, all or
 * nothing. Throws an Error whose message is 'format', 'reserved',
 * 'blocked' or 'taken'.
 */
export async function saveHandle(db, uid, handle) {
  const h = normalizeHandle(handle);
  const problem = handleProblem(h);
  if (problem) throw new Error(problem);
  await runTransaction(db, async (tx) => {
    const claim = doc(db, 'flow_handles', h);
    const [c, m] = await Promise.all([tx.get(claim), tx.get(memberRef(db, uid))]);
    if (c.exists() && c.data().uid !== uid) throw new Error('taken');
    const old = m.exists() ? m.data().handle : null;
    if (!c.exists()) tx.set(claim, { uid, at: serverTimestamp() });
    if (old && old !== h) tx.delete(doc(db, 'flow_handles', old));
    tx.set(memberRef(db, uid), { handle: h }, { merge: true });
  });
  return h;
}

/**
 * Removes every position and setting. wipeAt goes first: the rules allow
 * deleting started positions only within ten minutes of it, and the board
 * build clears its ledger when it sees it.
 */
export async function deleteFlow(db, uid) {
  await setDoc(memberRef(db, uid), { prefs: readPrefs(null), wipeAt: serverTimestamp() }, { merge: true });
  const snap = await getDocs(collection(db, 'flow_members', uid, 'positions'));
  const docs = snap.docs;
  for (let i = 0; i < docs.length; i += 400) {
    const batch = writeBatch(db);
    docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  await deleteDoc(legacyRef(db, uid)).catch(() => {});
}

export async function savePrefs(db, uid, handle, prefs) {
  await setDoc(memberRef(db, uid), { prefs: readPrefs(prefs) }, { merge: true });
}
