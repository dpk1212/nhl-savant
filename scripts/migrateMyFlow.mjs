/**
 * One-time move of My Flow from the single preview doc
 * (user_sharp_actions/{uid}_flow) to flow_members/{uid}, its positions
 * subcollection, and flow_handles. Positions keep the time they were made
 * as their stamp. A name moves only if it passes the rules and is free;
 * otherwise the member keeps the generated one. The old doc is left in
 * place, marked migratedAt. Safe to run again: anything already moved is
 * skipped.
 *
 *   node scripts/migrateMyFlow.mjs            dry run
 *   node scripts/migrateMyFlow.mjs --write
 */
import admin from 'firebase-admin';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleProblem, normalizeHandle } from '../src/lib/flowHandles.js';
import { readPrefs } from '../src/lib/myFlowPrefs.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WRITE = process.argv.includes('--write');

function initFirebase() {
  if (!admin.apps.length) {
    const sak = join(REPO_ROOT, 'serviceAccountKey.json');
    admin.initializeApp({
      credential: admin.credential.cert(existsSync(sak)
        ? JSON.parse(readFileSync(sak, 'utf8'))
        : {
          project_id: process.env.VITE_FIREBASE_PROJECT_ID,
          client_email: process.env.FIREBASE_CLIENT_EMAIL,
          private_key: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
        }),
    });
  }
  return admin.firestore();
}

async function main() {
  const db = initFirebase();
  const { Timestamp } = admin.firestore;
  const snap = await db.collection('user_sharp_actions').where('flowDoc', '==', true).get();
  let members = 0;
  let moved = 0;
  for (const d of snap.docs) {
    if (!d.id.endsWith('_flow')) continue;
    const uid = d.id.slice(0, -'_flow'.length);
    const x = d.data();
    const memberRef = db.collection('flow_members').doc(uid);
    const existing = await memberRef.get();
    const have = new Set((await memberRef.collection('positions').get()).docs.map((p) => p.id));
    const positions = Object.values(x.positions || {}).filter((p) => p && p.id && !have.has(p.id));

    let handle = null;
    const h = normalizeHandle(x.handle);
    if (h && !handleProblem(h, { uid }) && !existing.data()?.handle) {
      const claim = await db.collection('flow_handles').doc(h).get();
      if (!claim.exists || claim.data().uid === uid) handle = h;
    }
    console.log(`${uid.slice(0, 6)}… ${positions.length} positions to move, name ${handle || '(generated)'}${existing.exists ? ', member doc exists' : ''}`);
    members++;
    moved += positions.length;
    if (!WRITE) continue;

    if (handle) await db.collection('flow_handles').doc(handle).set({ uid, at: Timestamp.now() });
    await memberRef.set({
      ...(handle ? { handle } : {}),
      ...(existing.data()?.prefs ? {} : { prefs: readPrefs(x.prefs) }),
      ...(x.alerted && !existing.data()?.alerted ? { alerted: x.alerted } : {}),
    }, { merge: true });
    for (let i = 0; i < positions.length; i += 400) {
      const batch = db.batch();
      for (const p of positions.slice(i, i + 400)) {
        const at = Number.isFinite(p.createdAt) ? p.createdAt : Date.now();
        batch.set(memberRef.collection('positions').doc(p.id), { ...p, stampedAt: Timestamp.fromMillis(at), migrated: true });
      }
      await batch.commit();
    }
    await d.ref.set({ migratedAt: Timestamp.now() }, { merge: true });
  }
  console.log(`[migrate-my-flow] ${members} members, ${moved} positions ${WRITE ? 'moved' : 'to move (dry run)'}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
