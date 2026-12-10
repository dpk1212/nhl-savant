/**
 * My Flow security rules against the Firestore emulator: stamps, the start
 * time, frozen positions, names, wipes. Needs Java and, in any folder:
 *   npm i firebase-tools@13 @firebase/rules-unit-testing@3 firebase@10
 *   npx firebase emulators:exec --only firestore --project demo-myflow "node <repo>/tests/rules/myFlowRules.test.mjs"
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp, writeBatch } from 'firebase/firestore';

const OWNER = 'TJs6JFr8JxXRzCsMmNMC8MIOtYw2';
const env = await initializeTestEnvironment({
  projectId: 'demo-myflow',
  firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
});
const now = Date.now();
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'sharpFlowPicks', 'future'), { commenceTime: now + 3600000, date: 'x' });
  await setDoc(doc(db, 'sharpFlowPicks', 'started'), { commenceTime: now - 600000, date: 'x' });
  await setDoc(doc(db, 'flow_members', 'alice', 'positions', 'old'), { stance: 'tail', units: 2, odds: -110, docId: 'started', marketType: 'ml', stampedAt: Timestamp.fromMillis(now - 3600000) });
  await setDoc(doc(db, 'flow_handles', 'taken-name'), { uid: 'bob' });
});
const alice = env.authenticatedContext('alice').firestore();
const mallory = env.authenticatedContext('mallory').firestore();
const owner = env.authenticatedContext(OWNER).firestore();
const pos = (docId, extra = {}) => ({ stance: 'tail', units: 2, odds: -110, docId, marketType: 'ml', stampedAt: serverTimestamp(), ...extra });
let n = 0;
const ok = async (p, m) => { await assertSucceeds(p); n++; console.log('  allow', m); };
const no = async (p, m) => { await assertFails(p); n++; console.log('  deny ', m); };

await ok(setDoc(doc(alice, 'flow_members', 'alice', 'positions', 'p1'), pos('future')), 'tail before the start, server stamp');
await no(setDoc(doc(alice, 'flow_members', 'alice', 'positions', 'p2'), pos('started')), 'tail after the start');
await no(setDoc(doc(alice, 'flow_members', 'alice', 'positions', 'p3'), pos('future', { stampedAt: Timestamp.fromMillis(now - 864e5) })), 'a back-dated stamp');
await no(setDoc(doc(alice, 'flow_members', 'alice', 'positions', 'p4'), pos('future', { units: 50 })), '50 units');
await no(setDoc(doc(mallory, 'flow_members', 'alice', 'positions', 'p5'), pos('future')), 'writing someone else\u2019s positions');
await ok(setDoc(doc(alice, 'flow_members', 'alice', 'positions', 'old'), { myOdds: -105, settled: { side: 'WIN' } }, { merge: true }), 'own price and cache after the start');
await no(setDoc(doc(alice, 'flow_members', 'alice', 'positions', 'old'), { units: 5 }, { merge: true }), 'changing the stake after the start');
await no(setDoc(doc(alice, 'flow_members', 'alice', 'positions', 'old'), { units: 5, stampedAt: serverTimestamp() }, { merge: true }), 're-stamping after the start');
await ok(setDoc(doc(alice, 'flow_members', 'alice', 'positions', 'p1'), { units: 3, stampedAt: serverTimestamp() }, { merge: true }), 'changing the stake before the start, re-stamped');
await no(setDoc(doc(alice, 'flow_members', 'alice', 'positions', 'p1'), { units: 4 }, { merge: true }), 'changing the stake without a stamp');
await no(deleteDoc(doc(alice, 'flow_members', 'alice', 'positions', 'old')), 'deleting a started position');
await ok(deleteDoc(doc(alice, 'flow_members', 'alice', 'positions', 'p1')), 'removing before the start');

await ok(setDoc(doc(alice, 'flow_members', 'alice'), { prefs: { hidden: false } }, { merge: true }), 'saving settings');
await no(setDoc(doc(alice, 'flow_members', 'alice'), { alerted: { x: 1 } }, { merge: true }), 'writing alerted');
await no(setDoc(doc(alice, 'flow_members', 'alice'), { handle: 'some-name' }, { merge: true }), 'a name without a claim');
await no(setDoc(doc(alice, 'flow_handles', 'taken-name'), { uid: 'alice', at: serverTimestamp() }), 'claiming a taken name');
await no(setDoc(doc(alice, 'flow_handles', 'sharp-flow-x'), { uid: 'alice', at: serverTimestamp() }), 'a reserved name');
await no(setDoc(doc(alice, 'flow_handles', 'big-sh1t'), { uid: 'alice', at: serverTimestamp() }), 'an offensive name');
await ok(setDoc(doc(owner, 'flow_handles', 'sharp-flow-dale'), { uid: OWNER, at: serverTimestamp() }), 'the owner\u2019s reserved name');
await ok(runTransaction(alice, async (tx) => {
  tx.set(doc(alice, 'flow_handles', 'lucky-otter'), { uid: 'alice', at: serverTimestamp() });
  tx.set(doc(alice, 'flow_members', 'alice'), { handle: 'lucky-otter' }, { merge: true });
}), 'claim and set a name together');
await ok(runTransaction(alice, async (tx) => {
  tx.set(doc(alice, 'flow_handles', 'calm-heron'), { uid: 'alice', at: serverTimestamp() });
  tx.delete(doc(alice, 'flow_handles', 'lucky-otter'));
  tx.set(doc(alice, 'flow_members', 'alice'), { handle: 'calm-heron' }, { merge: true });
}), 'rename: release the old name');
await no(deleteDoc(doc(mallory, 'flow_handles', 'calm-heron')), 'releasing someone else\u2019s name');
await no(getDoc(doc(mallory, 'flow_members', 'alice')), 'reading someone else\u2019s My Flow');
await no(getDoc(doc(alice, 'flow_ledger', 'alice')), 'reading the ledger');

await ok(setDoc(doc(alice, 'flow_members', 'alice'), { prefs: {}, wipeAt: serverTimestamp() }, { merge: true }), 'starting a wipe');
await ok(deleteDoc(doc(alice, 'flow_members', 'alice', 'positions', 'old')), 'deleting a started position during a wipe');

await env.cleanup();
console.log(`rules: ${n} checks passed`);
assert.ok(n > 20);
