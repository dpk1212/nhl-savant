#!/usr/bin/env node
/**
 * My Flow alerts: a member's tail or fade locked, its result, and the
 * Sunday-night week, read from flow_members/{uid} and its positions;
 * `alerted` on the member doc is written here only (the rules keep members
 * from changing it). Audience is each member's Firebase uid as a OneSignal
 * external_id (both web apps), the same as My Sharp alerts.
 *
 * Dry run unless --send is passed. No workflow runs this yet: turning it
 * on is a decision for the owner, starting with --owner-only.
 *
 *   node scripts/sendMyFlowAlerts.mjs                     print what would go out
 *   node scripts/sendMyFlowAlerts.mjs --send --owner-only only the owner's alerts
 *   node scripts/sendMyFlowAlerts.mjs --send              every member with My Flow
 *
 * Env: FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY, VITE_FIREBASE_PROJECT_ID
 *      ONESIGNAL_REST_API_KEY, ONESIGNAL_SHARPFLOW_REST_API_KEY (live sends)
 */
import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import admin from 'firebase-admin';
import { planFlowAlerts, docDatesFor } from '../src/lib/myFlowAlerts.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const SEND = argv.includes('--send');
const OWNER_ONLY = argv.includes('--owner-only');
const OWNER_UID = 'TJs6JFr8JxXRzCsMmNMC8MIOtYw2';
const APP_ID = process.env.ONESIGNAL_APP_ID || 'd8fcb504-8d29-4354-a9e4-8b612d3eafeb';
const REST_KEY = process.env.ONESIGNAL_REST_API_KEY || '';
const SHARPFLOW_APP_ID = process.env.ONESIGNAL_SHARPFLOW_APP_ID || 'baa0a48e-3eab-42fb-b708-9c5f3d58fa0d';
const SHARPFLOW_REST_KEY = process.env.ONESIGNAL_SHARPFLOW_REST_API_KEY || '';
const SITE_URL = 'https://sharpflowhq.com/#/';
const ICON = 'https://sharpflowhq.com/icons/icon-192.png';
const COLLECTIONS = ['sharpFlowPicks', 'sharpFlowSpreads', 'sharpFlowTotals'];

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

const pushKey = (uid, key) => createHash('sha256').update(`myflow|${uid}|${key}`).digest('hex').slice(0, 32);

async function postPush({ appId, key, uid, alert }) {
  const res = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Key ${key}`,
      'Idempotency-Key': pushKey(uid, `${appId}|${alert.key}`),
    },
    body: JSON.stringify({
      app_id: appId,
      target_channel: 'push',
      include_aliases: { external_id: [uid] },
      headings: { en: alert.title },
      contents: { en: alert.body },
      url: SITE_URL,
      ttl: alert.type === 'lock' ? 1800 : 21600,
      chrome_web_icon: ICON,
      firefox_icon: ICON,
      web_push_topic: pushKey(uid, alert.key),
      name: `My Flow ${alert.type}`,
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || (json.errors && !json.id)) throw new Error(`OneSignal ${res.status}: ${JSON.stringify(json.errors || res.statusText)}`);
  return json.id || null;
}

async function main() {
  const db = initFirebase();
  const now = Date.now();
  const pnlPath = join(REPO_ROOT, 'public', 'sharp-flow-pnl.json');
  const pnlPicks = existsSync(pnlPath) ? (JSON.parse(readFileSync(pnlPath, 'utf8')).picks || []) : [];

  const lockedPicks = {};
  const dates = docDatesFor(now);
  for (const col of COLLECTIONS) {
    const snap = await db.collection(col).where('date', 'in', dates).get();
    snap.forEach((d) => { lockedPicks[d.id] = d.data(); });
  }

  const flowSnap = await db.collection('flow_members').get();
  let planned = 0;
  let sent = 0;
  for (const docSnap of flowSnap.docs) {
    const uid = docSnap.id;
    if (OWNER_ONLY && uid !== OWNER_UID) continue;
    const posSnap = await docSnap.ref.collection('positions').get();
    const data = { ...docSnap.data(), positions: Object.fromEntries(posSnap.docs.map((p) => [p.id, { ...p.data(), id: p.id }])) };
    const alerts = planFlowAlerts({ flowDoc: data, lockedPicks, pnlPicks, now });
    if (!alerts.length) continue;
    planned += alerts.length;
    for (const a of alerts) {
      console.log(`${SEND ? 'SEND' : 'DRY '} ${uid.slice(0, 6)}… ${a.type.padEnd(6)} ${a.title} | ${a.body}`);
      if (!SEND) continue;
      if (!REST_KEY && !SHARPFLOW_REST_KEY) throw new Error('No OneSignal key set');
      try {
        if (REST_KEY) await postPush({ appId: APP_ID, key: REST_KEY, uid, alert: a });
        if (SHARPFLOW_REST_KEY) await postPush({ appId: SHARPFLOW_APP_ID, key: SHARPFLOW_REST_KEY, uid, alert: a });
        await docSnap.ref.set({ alerted: { [a.key]: now } }, { merge: true });
        sent++;
      } catch (err) {
        console.warn(`  failed: ${err.message || err}`);
      }
    }
  }
  console.log(`[my-flow-alerts] ${flowSnap.size} members, ${planned} alerts planned, ${sent} sent${SEND ? '' : ' (dry run)'}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
