/**
 * Builds the Beat the Sharps board and writes it as api/my-flow-board.json
 * under --out (the public pages folder the data cycle already publishes).
 *
 * Each run first brings every member's ledger (flow_ledger/{uid}, server
 * only) up to date from their stamped positions and the pick docs, then
 * ranks from the ledgers, so nothing a member edits in their own docs
 * changes the board (src/lib/myFlowLedger.js). A public name counts only
 * if flow_handles holds it for that member. Hidden members are left out.
 * Never fails the cycle: on any error it writes nothing and the last board
 * stays up.
 *
 *   node scripts/buildMyFlowBoard.mjs --out <dir> [--pnl public/sharp-flow-pnl.json]
 */
import admin from 'firebase-admin';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { indexPnl, makeHandle } from '../src/lib/myFlow.js';
import { buildBoard, memberKey } from '../src/lib/myFlowBoard.js';
import { ledgerPositions, stampMs, updateLedger } from '../src/lib/myFlowLedger.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, dflt = null) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const OUT = arg('--out');
const PNL = arg('--pnl', join(REPO_ROOT, 'public/sharp-flow-pnl.json'));
const PICK_COL = { ml: 'sharpFlowPicks', spread: 'sharpFlowSpreads', total: 'sharpFlowTotals' };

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

/** Pick docs by id, read in batches from the collection for each market. */
async function readPicks(db, wanted) {
  const out = {};
  for (const [mt, ids] of Object.entries(wanted)) {
    const col = PICK_COL[mt] || PICK_COL.ml;
    const list = [...ids];
    for (let i = 0; i < list.length; i += 200) {
      const refs = list.slice(i, i + 200).map((id) => db.collection(col).doc(id));
      const snaps = refs.length ? await db.getAll(...refs) : [];
      for (const s of snaps) if (s.exists) out[s.id] = s.data();
    }
  }
  return out;
}

async function main() {
  if (!OUT) throw new Error('--out is required');
  const now = Date.now();
  const pnl = JSON.parse(readFileSync(PNL, 'utf8'));
  const pnlPicks = Array.isArray(pnl) ? pnl : pnl.picks || [];
  const pnlIndex = indexPnl(pnlPicks);
  const db = initFirebase();

  const [memberSnap, posSnap, ledgerSnap] = await Promise.all([
    db.collection('flow_members').get(),
    db.collectionGroup('positions').get(),
    db.collection('flow_ledger').get(),
  ]);
  const positionsBy = new Map();
  for (const d of posSnap.docs) {
    const parent = d.ref.parent.parent;
    if (!parent || parent.parent.id !== 'flow_members') continue;
    if (!positionsBy.has(parent.id)) positionsBy.set(parent.id, []);
    positionsBy.get(parent.id).push({ ...d.data(), id: d.id });
  }
  const ledgers = new Map(ledgerSnap.docs.map((d) => [d.id, d.data()]));

  // Pick docs for every position not yet frozen and graded in its ledger.
  const wanted = {};
  const want = (mt, id) => { if (id) (wanted[mt] ||= new Set()).add(id); };
  for (const [uid, list] of positionsBy) {
    const entries = ledgers.get(uid)?.entries || {};
    for (const p of list) {
      const e = entries[p.id];
      if (!e || !e.side || now < e.commenceMs) want(p.marketType || 'ml', p.docId);
    }
  }
  for (const l of ledgers.values()) {
    for (const e of Object.values(l.entries || {})) if (!e.side) want(e.marketType || 'ml', e.docId);
  }
  const picks = await readPicks(db, wanted);

  // A name counts only if flow_handles holds it for this member.
  const claims = await Promise.all(memberSnap.docs.map((d) => {
    const h = d.data().handle;
    return h ? db.collection('flow_handles').doc(h).get() : Promise.resolve(null);
  }));

  const members = [];
  let writes = 0;
  for (const [i, d] of memberSnap.docs.entries()) {
    const uid = d.id;
    const m = d.data();
    const c = claims[i];
    const handle = c && c.exists && c.data().uid === uid ? m.handle : makeHandle(uid);
    const { ledger, changed } = updateLedger({
      prev: ledgers.get(uid) || null,
      positions: positionsBy.get(uid) || [],
      picks,
      pnlIndex,
      wipeAt: stampMs(m.wipeAt),
      now,
    });
    if (changed) { await db.collection('flow_ledger').doc(uid).set(ledger); writes++; }
    members.push({ handle, key: memberKey(uid), hidden: !!m.prefs?.hidden, positions: ledgerPositions(ledger) });
  }

  const board = buildBoard({ members, pnlPicks, now });
  const file = join(OUT, 'api', 'my-flow-board.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(board));
  renameSync(`${file}.tmp`, file);
  console.log(`my-flow-board: ${board.members} members, ${board.entrants} this week, ${board.qualified} ranked, line ${board.line.units}u, ${writes} ledgers updated`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(`my-flow-board failed: ${e.message}`); process.exit(1); });
