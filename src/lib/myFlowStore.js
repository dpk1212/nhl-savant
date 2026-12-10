/**
 * Where a member's My Flow positions are kept during the preview: one doc,
 * user_sharp_actions/{uid}_flow, under the owner-only rule the Watchlist
 * already uses, so the preview needs no rules or functions deploy.
 *
 * Before launch this moves to a positions collection written by a Cloud
 * Function that stamps the price itself (see the My Flow spec).
 */
import { doc, getDoc, setDoc, deleteField } from 'firebase/firestore';
import { makeHandle } from './myFlow.js';

const docRef = (db, uid) => doc(db, 'user_sharp_actions', `${uid}_flow`);

export async function loadFlow(db, uid) {
  const snap = await getDoc(docRef(db, uid));
  const data = snap.exists() ? snap.data() : {};
  return {
    handle: data.handle || makeHandle(uid),
    positions: Object.values(data.positions || {}),
  };
}

export async function savePosition(db, uid, handle, pos) {
  await setDoc(docRef(db, uid), {
    userId: uid,
    handle,
    positions: { [pos.id]: { ...pos, updatedAt: Date.now() } },
  }, { merge: true });
}

export async function removePosition(db, uid, id) {
  await setDoc(docRef(db, uid), { positions: { [id]: deleteField() } }, { merge: true });
}
