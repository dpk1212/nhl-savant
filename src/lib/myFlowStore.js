/**
 * Where a member's My Flow positions are kept during the preview: one doc,
 * user_sharp_actions/{uid}_flow, under the owner-only rule the Watchlist
 * already uses, so the preview needs no rules or functions deploy.
 * `flowDoc: true` lets the alert job find these docs with one query.
 *
 * Before launch this moves to a positions collection written by a Cloud
 * Function that stamps the price itself (see the My Flow spec).
 */
import { doc, getDoc, setDoc, deleteField, deleteDoc } from 'firebase/firestore';
import { makeHandle } from './myFlow.js';

export const DEFAULT_PREFS = {
  display: 'units',
  unitDollars: null,
  alerts: { locks: true, results: true, weekly: true },
  hidden: false,
  seenAt: null,
  seenAch: null,
  seenWeek: null,
  inboxSeenAt: null,
  feed: [],
};

/** 3 to 20 characters: lowercase letters, numbers, dashes, underscores. */
export function cleanHandle(text) {
  const h = String(text || '').trim().toLowerCase().replace(/\s+/g, '-');
  return /^[a-z0-9][a-z0-9_-]{2,19}$/.test(h) ? h : null;
}

const docRef = (db, uid) => doc(db, 'user_sharp_actions', `${uid}_flow`);

export function readPrefs(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const dollars = Number(p.unitDollars);
  return {
    display: p.display === 'dollars' ? 'dollars' : 'units',
    unitDollars: Number.isFinite(dollars) && dollars > 0 ? Math.round(dollars) : null,
    alerts: { ...DEFAULT_PREFS.alerts, ...(p.alerts || {}) },
    hidden: p.hidden === true,
    seenAt: Number.isFinite(p.seenAt) ? p.seenAt : null,
    seenAch: p.seenAch && typeof p.seenAch === 'object' ? p.seenAch : null,
    seenWeek: typeof p.seenWeek === 'string' ? p.seenWeek : null,
    inboxSeenAt: Number.isFinite(p.inboxSeenAt) ? p.inboxSeenAt : null,
    feed: Array.isArray(p.feed) ? p.feed.filter((f) => f && typeof f.id === 'string' && Number.isFinite(f.at)).slice(-30) : [],
  };
}

export async function loadFlow(db, uid) {
  const snap = await getDoc(docRef(db, uid));
  const data = snap.exists() ? snap.data() : {};
  return {
    handle: data.handle || makeHandle(uid),
    positions: Object.values(data.positions || {}),
    prefs: readPrefs(data.prefs),
  };
}

/** Leaves the handle alone: only saveHandle writes it, so a tab still showing an old name cannot undo a rename. */
export async function savePosition(db, uid, handle, pos) {
  await setDoc(docRef(db, uid), {
    userId: uid,
    flowDoc: true,
    positions: { [pos.id]: { ...pos, updatedAt: Date.now() } },
  }, { merge: true });
}

export async function removePosition(db, uid, id) {
  await setDoc(docRef(db, uid), { positions: { [id]: deleteField() } }, { merge: true });
}

export async function saveHandle(db, uid, handle) {
  const h = cleanHandle(handle);
  if (!h) throw new Error('bad handle');
  await setDoc(docRef(db, uid), { userId: uid, flowDoc: true, handle: h }, { merge: true });
  return h;
}

/** Removes every My Flow position and setting for this member. */
export async function deleteFlow(db, uid) {
  await deleteDoc(docRef(db, uid));
}

/** Leaves the handle alone, as savePosition does. */
export async function savePrefs(db, uid, handle, prefs) {
  await setDoc(docRef(db, uid), { userId: uid, flowDoc: true, prefs: readPrefs(prefs) }, { merge: true });
}
