/**
 * Puts real, already-graded Sharp Flow plays from the last ten days into the
 * owner's My Flow, as tails and fades, so the preview has a record to show.
 * Prices, stakes, start times and results come from the pick docs; a fade
 * uses the other side's recorded price and is only made when there is one.
 * Every seeded position carries seed: true.
 *
 *   node scripts/seedOwnerFlow.mjs            dry run: prints what it would write
 *   node scripts/seedOwnerFlow.mjs --write    writes to user_sharp_actions/{owner}_flow
 *   node scripts/seedOwnerFlow.mjs --remove   deletes the seeded positions only
 */
import admin from 'firebase-admin';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { etDate, payout, positionId } from '../src/lib/myFlow.js';
import { stakeLevel } from '../src/lib/stakeLevel.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OWNER_UID = 'TJs6JFr8JxXRzCsMmNMC8MIOtYw2';
const COLLECTIONS = { sharpFlowPicks: 'ml', sharpFlowSpreads: 'spread', sharpFlowTotals: 'total' };
const TARGET = 16;
const FADES = 5;
const WRITE = process.argv.includes('--write');
const REMOVE = process.argv.includes('--remove');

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

const num = (v) => (Number.isFinite(Number(v)) && Number(v) !== 0 ? Number(v) : null);
const nick = (t) => String(t || '').trim().split(/\s+/).pop();
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const flip = (o) => (o === 'WIN' ? 'LOSS' : o === 'LOSS' ? 'WIN' : o);

function commenceMs(v) {
  if (!v) return null;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

function units(sd) {
  return Number(sd.finalUnits ?? sd.v8_agsUnitsApplied ?? sd.peak?.units ?? sd.lock?.units) || 0;
}

function cancelled(sd) {
  return !!(sd.superseded || sd.health?.status === 'CANCELLED' || sd.health?.status === 'MUTED'
    || sd.lockStage === 'SHADOW' || sd.result?.tracked === true);
}

const price = (sd) => num(sd?.lock?.odds) ?? num(sd?.peak?.odds) ?? num(sd?.odds);
const line = (sd) => (Number.isFinite(sd?.lock?.line) ? sd.lock.line : Number.isFinite(sd?.peak?.line) ? sd.peak.line : null);

function label(mt, key, sd, d) {
  if (mt === 'total') {
    const ou = /under/i.test(key) || /^under/i.test(sd.team || '') ? 'Under' : 'Over';
    const l = line(sd);
    return l == null ? null : `${ou} ${Math.abs(l)}`;
  }
  const team = sd.team || (key === 'away' ? d.away : key === 'home' ? d.home : null);
  if (!team) return null;
  if (mt === 'ml') return `${nick(team)} ML`;
  const l = line(sd);
  return l == null ? null : `${nick(team)} ${signed(l)}`;
}

async function loadPlays(db) {
  const today = etDate(Date.now());
  const days = Array.from({ length: 10 }, (_, i) => etDate(Date.now() - (i + 1) * 864e5)).filter((d) => d < today);
  const plays = [];
  for (const [col, mt] of Object.entries(COLLECTIONS)) {
    const snap = await db.collection(col).where('date', 'in', days).get();
    for (const doc of snap.docs) {
      const d = doc.data();
      const start = commenceMs(d.commenceTime);
      if (!start || !d.sides) continue;
      for (const [key, sd] of Object.entries(d.sides)) {
        const u = units(sd);
        const outcome = sd.result?.outcome;
        if (sd.status !== 'COMPLETED' || cancelled(sd) || u <= 0 || !['WIN', 'LOSS', 'PUSH'].includes(outcome)) continue;
        const odds = price(sd);
        const sel = label(mt, key, sd, d);
        if (!odds || !sel) continue;
        const otherKey = Object.keys(d.sides).find((k) => k !== key && k !== 'draw');
        const other = otherKey ? d.sides[otherKey] : null;
        const oppOdds = other ? price(other) : null;
        const oppSel = other ? label(mt, otherKey, other, d) : null;
        plays.push({
          docId: doc.id, sideKey: key, date: d.date, sport: d.sport || sd.sport || null, marketType: mt,
          team: sd.team || null, away: d.away || null, home: d.home || null, commenceMs: start,
          selection: sel, odds, units: u, outcome,
          fade: oppOdds && oppSel && d.sport !== 'SOC' ? { odds: oppOdds, selection: oppSel } : null,
        });
      }
    }
  }
  return plays.sort((a, b) => a.commenceMs - b.commenceMs);
}

/** Spread across the days, a believable mix: mostly tails, a few fades. */
function choose(plays) {
  const byDay = new Map();
  for (const p of plays) byDay.set(p.date, [...(byDay.get(p.date) || []), p]);
  const out = [];
  const days = [...byDay.keys()].sort().reverse();
  let fades = 0;
  for (let round = 0; out.length < TARGET && round < 10; round++) {
    for (const day of days) {
      if (out.length >= TARGET) break;
      const list = (byDay.get(day) || []).filter((p) => !out.some((o) => o.docId === p.docId));
      const wantFade = fades < FADES && (out.length % 3 === 2);
      const pick = wantFade
        ? list.find((p) => p.fade) || list[0]
        : [...list].sort((a, b) => b.units - a.units)[round % Math.max(1, list.length)];
      if (!pick) continue;
      const stance = wantFade && pick.fade ? 'fade' : 'tail';
      if (stance === 'fade') fades++;
      out.push({ ...pick, stance });
    }
  }
  return out;
}

function toPosition(p, i, now) {
  const tail = p.stance === 'tail';
  const playKey = `${p.docId}:${p.sideKey}`;
  const odds = tail ? p.odds : p.fade.odds;
  const u = tail ? p.units : Math.min(2, p.units);
  const lead = [25, 45, 90, 150, 240][i % 5];
  const level = stakeLevel(p.units);
  return {
    id: positionId(playKey),
    playKey,
    docId: p.docId,
    sideKey: p.sideKey,
    stance: p.stance,
    date: p.date,
    sport: p.sport,
    marketType: p.marketType,
    team: p.team,
    away: p.away,
    home: p.home,
    commenceMs: p.commenceMs,
    selection: tail ? p.selection : p.fade.selection,
    playLabel: p.selection,
    odds,
    book: null,
    units: u,
    ourUnits: p.units,
    level: level ? level.name : null,
    phase: 'pre_lock',
    vsBoard: tail ? 'with' : 'against',
    sharpsWith: [],
    sharpsAgainst: [],
    toWin: Math.round(payout(u, odds) * 100) / 100,
    createdAt: p.commenceMs - lead * 60000,
    settled: { side: p.outcome, at: now },
    seed: true,
    updatedAt: now,
  };
}

async function main() {
  const db = initFirebase();
  const ref = db.collection('user_sharp_actions').doc(`${OWNER_UID}_flow`);
  if (REMOVE) {
    const snap = await ref.get();
    const seeded = Object.entries(snap.data()?.positions || {}).filter(([, p]) => p?.seed).map(([id]) => id);
    if (seeded.length) await ref.set({ positions: Object.fromEntries(seeded.map((id) => [id, admin.firestore.FieldValue.delete()])) }, { merge: true });
    console.log(`removed ${seeded.length} seeded positions`);
    return;
  }
  const plays = await loadPlays(db);
  console.log(`${plays.length} graded staked plays in the last ten days, ${plays.filter((p) => p.fade).length} with a price on the other side`);
  const now = Date.now();
  const positions = choose(plays).map((p, i) => toPosition(p, i, now));
  let units = 0;
  for (const p of positions) {
    const res = p.stance === 'fade' ? flip(p.settled.side) : p.settled.side;
    const pl = res === 'WIN' ? payout(p.units, p.odds) : res === 'LOSS' ? -p.units : 0;
    units += pl;
    console.log([p.date, p.sport, p.stance.toUpperCase(), p.selection, p.odds, `${p.units}u`, res, pl.toFixed(2)].join(' | '));
  }
  console.log(`${positions.length} positions, ${positions.filter((p) => p.stance === 'fade').length} fades, net ${units.toFixed(2)}u`);
  if (!WRITE) { console.log('dry run; pass --write to save'); return; }
  await ref.set({
    userId: OWNER_UID,
    flowDoc: true,
    positions: Object.fromEntries(positions.map((p) => [p.id, p])),
  }, { merge: true });
  console.log(`wrote ${positions.length} positions to user_sharp_actions/${OWNER_UID}_flow`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
