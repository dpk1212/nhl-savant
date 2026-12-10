/**
 * Builds the Beat the Sharps board from every member's My Flow doc and
 * writes it as api/my-flow-board.json under --out (the public pages folder
 * the data cycle already publishes). Handles only; members who hid
 * themselves are left out. Never fails the cycle: on any error it writes
 * nothing and the last board stays up.
 *
 *   node scripts/buildMyFlowBoard.mjs --out <dir> [--pnl public/sharp-flow-pnl.json]
 */
import admin from 'firebase-admin';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeHandle } from '../src/lib/myFlow.js';
import { buildBoard, memberKey } from '../src/lib/myFlowBoard.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, dflt = null) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const OUT = arg('--out');
const PNL = arg('--pnl', join(REPO_ROOT, 'public/sharp-flow-pnl.json'));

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
  if (!OUT) throw new Error('--out is required');
  const pnl = JSON.parse(readFileSync(PNL, 'utf8'));
  const pnlPicks = Array.isArray(pnl) ? pnl : pnl.picks || [];
  const db = initFirebase();
  const snap = await db.collection('user_sharp_actions').where('flowDoc', '==', true).get();
  const members = snap.docs
    .filter((d) => d.id.endsWith('_flow'))
    .map((d) => {
      const x = d.data();
      const uid = d.id.slice(0, -'_flow'.length);
      return { handle: x.handle || makeHandle(uid), key: memberKey(uid), hidden: !!x.prefs?.hidden, positions: Object.values(x.positions || {}) };
    });
  const board = buildBoard({ members, pnlPicks, now: Date.now() });
  const file = join(OUT, 'api', 'my-flow-board.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(board));
  renameSync(`${file}.tmp`, file);
  console.log(`my-flow-board: ${board.members} members, ${board.entrants} this week, ${board.qualified} ranked, line ${board.line.units}u`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(`my-flow-board failed: ${e.message}`); process.exit(1); });
