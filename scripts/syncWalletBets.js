/**
 * syncWalletBets.js — append/upsert every observed wallet bet into a
 * Firestore collection for long-term tracking and analytics.
 *
 * Data sources (merged into a single doc per real-world bet):
 *   A. sharp_action_positions  (each doc = one wallet's bet, with real
 *      invested $, odds, settledPnl, outcome — Source of Truth for $).
 *   B. v8Scoring.walletDetails on sharpFlow{Picks,Spreads,Totals}
 *      (quality snapshot at pick-generation time — roiNorm, walletBase,
 *      rank, contribution, sizeRatio, convictionMult).
 *
 * Doc id: `${date}_${gameKey}_${market}_${side}_${walletShort}`
 * Collection: walletBets (override with --collection=xxx).
 *
 * Both sources upsert with `merge: true`, so running this repeatedly
 * layers new info (e.g. a pending pick becomes graded on a later run).
 *
 * 2026-11-29 — only rows that changed are written. Every run still builds
 * every row; each stored row carries a signature of what the sync last
 * wrote to it, and a row whose signature matches is skipped. A changed row
 * gets all of its writes again, in the same order, so it ends as a full run
 * would leave it. See scripts/lib/walletBetsChanged.js.
 *
 * Usage:
 *   node scripts/syncWalletBets.js                 # dry run (prints counts and what would be written)
 *   node scripts/syncWalletBets.js --write         # write new and changed rows
 *   node scripts/syncWalletBets.js --write --full  # write every row, as before 2026-11-29
 *   node scripts/syncWalletBets.js --verify        # read-only: is every stored row as a full run would leave it?
 *   node scripts/syncWalletBets.js --write --since=2026-04-17
 *   node scripts/syncWalletBets.js --write --collection=walletBetsDev
 */

import 'dotenv/config';
import admin from 'firebase-admin';
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import {
  WALLET_BETS_SIG_FIELD,
  planWalletBetWrites,
  rowMismatch,
} from './lib/walletBetsChanged.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── CLI args ───────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const WRITE = argv.includes('--write');
const FULL = argv.includes('--full');
const VERIFY = argv.includes('--verify');
const sinceArg = argv.find(a => a.startsWith('--since='));
const SINCE = sinceArg ? sinceArg.split('=')[1] : '2026-04-17';
const collectionArg = argv.find(a => a.startsWith('--collection='));
const TARGET = collectionArg ? collectionArg.split('=')[1] : 'walletBets';

// ── Firestore init ─────────────────────────────────────────────────
if (!admin.apps.length) {
  const sakPath = join(__dirname, '..', 'serviceAccountKey.json');
  if (existsSync(sakPath)) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(readFileSync(sakPath, 'utf8'))) });
  } else {
    admin.initializeApp({
      credential: admin.credential.cert({
        project_id: process.env.VITE_FIREBASE_PROJECT_ID,
        client_email: process.env.FIREBASE_CLIENT_EMAIL,
        private_key: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      }),
    });
  }
}
const db = admin.firestore();

const OPPOSITE = { home: 'away', away: 'home', over: 'under', under: 'over' };
const americanToDecimal = (odds) => (odds > 0 ? 1 + odds / 100 : 1 + 100 / Math.abs(odds));
const flatProfit = (odds, outcome) => {
  if (outcome === 'WIN') return +(americanToDecimal(odds) - 1).toFixed(3);
  if (outcome === 'LOSS') return -1;
  return null;
};

// Doc id for a wallet-bet — stable across both sources so they merge.
//
// Firestore document IDs CANNOT contain '/' (it's parsed as a path
// separator). MLB total markets occasionally produce gameKeys with
// "o/u 8.5" embedded in them (a quirk of how the upstream data labels
// over/under lines), which crashed the whole sync batch on 2026-05-20+.
// We map any '/' to '-' and any control/path-illegal char to '_' to
// keep the ID Firestore-safe while preserving readability. This change
// is backward-compatible: previously-written IDs that contained no
// slashes hash to the exact same string, so existing docs continue to
// merge. The only IDs that change are the ones that were previously
// failing to write at all (so there's nothing to orphan).
function betDocId({ date, gameKey, market, side, walletShort }) {
  const raw = `${date}_${gameKey}_${market}_${side}_${walletShort}`;
  return raw
    .replace(/\//g, '-')          // 'o/u' → 'o-u'
    .replace(/[\x00-\x1f\x7f]/g, '_'); // strip control chars defensively
}

// ── Source B: sharp_action_positions ───────────────────────────────
// Each doc is ONE wallet's ONE real bet. This is authoritative for
// dollar invested, odds, and settled PnL.
async function pullFromPositions() {
  const snap = await db.collection('sharp_action_positions')
    .where('date', '>=', SINCE)
    .get();
  const rows = [];
  snap.forEach(doc => {
    const d = doc.data();
    if (!d.wallet || !d.date || !d.marketType || !d.side) return;
    const walletShort = d.walletShort || String(d.wallet).slice(0, 6);
    // Derive gameKey from doc id if not present — format is e.g.
    // `2026-04-17_MLB_atl_phi_<hash>_ML_home`. We stash only the
    // game-identifying segment: `${date}_${sport}_${away}_${home}`.
    const gameKey = [d.date, d.sport, d.away, d.home].filter(Boolean).join('_').toLowerCase();
    const outcome = d.status === 'GRADED'
      ? (d.result === 'WIN' ? 'WIN' : d.result === 'LOSS' ? 'LOSS' : d.result || 'PENDING')
      : 'PENDING';
    const invested = Number(d.invested ?? d.size ?? 0);
    const settledPnl = d.status === 'GRADED' ? Number(d.settledPnl ?? 0) : null;
    const oddsAmerican = d.pinnacleOdds ?? null; // American odds if stored
    const flatPnl = oddsAmerican ? flatProfit(oddsAmerican, outcome) : null;

    rows.push({
      id: betDocId({ date: d.date, gameKey, market: d.marketType, side: d.side, walletShort }),
      source: 'positions',
      data: {
        walletShort,
        walletAddress: d.wallet,
        date: d.date,
        sport: d.sport || null,
        market: d.marketType,
        side: d.side,
        teamName: d.teamName || null,
        gameKey,
        homeTeam: d.home || null,
        awayTeam: d.away || null,
        outcome,
        invested,
        avgPrice: d.avgPrice ?? null,       // Polymarket entry price
        pinnacleOdds: d.pinnacleOdds ?? null,
        pinnacleImplied: d.pinnacleImplied ?? null,
        closingPinnacleOdds: d.closingPinnacleOdds ?? null,
        clv: d.clv ?? null,
        settledPnl,
        settledPrice: d.settledPrice ?? null,
        flatPnl,
        // Position-specific context
        position: {
          size: d.size ?? null,
          leaderboardRank: d.leaderboardRank ?? null,
          tier: d.tier ?? null,
          sportROI: d.sportROI ?? null,
          sportPnlTotal: d.sportPnlTotal ?? null,
          sportVol: d.sportVol ?? null,
          sportsLbPercentileTop: d.sportsLbPercentileTop ?? null,
          betMultiplier: d.betMultiplier ?? null,
          label: d.label ?? null,
          firstSeen: d.firstSeen ?? null,
          // Vault/Shadow classification — treat missing (pre-shadow docs)
          // as VAULT so historical walletBets stay consistent.
          qualificationTier: d.qualificationTier || (d.vaultQualified === false ? 'SHADOW' : 'VAULT'),
          vaultQualified: d.vaultQualified !== false,
        },
        sourceDocs: {
          positionsDocId: doc.id,
        },
      },
    });
  });
  return rows;
}

// ── Source A: walletDetails on sharpFlow picks ─────────────────────
// Each sharpFlow pick side stores an array of sharp wallets that were
// influential when the pick was generated. We grade per-wallet by
// comparing the wallet's side to the winning side (derived via
// home↔away / over↔under since only one side is tracked).
async function pullFromWalletDetails() {
  const rows = [];
  for (const [col, market] of [
    ['sharpFlowPicks', 'ML'],
    ['sharpFlowSpreads', 'SPREAD'],
    ['sharpFlowTotals', 'TOTAL'],
  ]) {
    const snap = await db.collection(col).where('date', '>=', SINCE).get();
    for (const doc of snap.docs) {
      const d = doc.data();
      const sides = d.sides || {};
      // Winning side (if graded). For PENDING we still want to emit
      // wallet rows so the bet is tracked.
      let winningSide = null;
      let graded = false;
      for (const sk of Object.keys(sides)) {
        const oc = sides[sk].result?.outcome;
        if (oc === 'WIN') { winningSide = sk; graded = true; break; }
        if (oc === 'LOSS' && OPPOSITE[sk]) { winningSide = OPPOSITE[sk]; graded = true; break; }
      }

      // Derive a stable gameKey. Doc IDs look like
      // `2026-04-18_MLB_bal_cle` / `..._spread` / `..._total`.
      const gameKey = (doc.id || '').replace(/_(spread|total)$/, '').toLowerCase();
      const seen = new Set();
      for (const [sideKey, side] of Object.entries(sides)) {
        const peak = side.peak || side.lock;
        const wd = peak?.v8Scoring?.walletDetails;
        if (!Array.isArray(wd)) continue;
        const oddsForThisSide = peak.odds ?? null;
        const consensusSide = peak.v8Scoring?.consensusSide ?? sideKey;
        for (const w of wd) {
          if (!w.wallet || !w.side) continue;
          const key = `${doc.id}_${w.wallet}`;
          if (seen.has(key)) continue;
          seen.add(key);

          const betOdds = sides[w.side]?.peak?.odds ?? sides[w.side]?.lock?.odds ?? oddsForThisSide;
          const outcome = !graded
            ? 'PENDING'
            : (w.side === winningSide ? 'WIN' : 'LOSS');
          const flatPnl = betOdds != null ? flatProfit(betOdds, outcome) : null;

          rows.push({
            id: betDocId({ date: d.date, gameKey, market, side: w.side, walletShort: w.wallet }),
            source: 'walletDetails',
            data: {
              walletShort: w.wallet,
              date: d.date,
              sport: d.sport || null,
              market,
              side: w.side,
              gameKey,
              outcome,
              pinnacleOdds: betOdds,
              flatPnl,
              pickSnapshot: {
                walletBase: w.walletBase ?? null,
                roiNorm: w.roiNorm ?? null,
                rankNorm: w.rankNorm ?? null,
                pnlNorm: w.pnlNorm ?? null,
                rank: w.rank ?? null,
                lifetimeRoi: w.roi ?? null,
                lifetimePnl: w.pnl ?? null,
                source: w.source ?? null,
                invested: w.invested ?? null,
                contribution: w.contribution ?? null,
                sizeRatio: w.sizeRatio ?? null,
                convictionMult: w.convictionMult ?? null,
                isConsensusSide: w.side === consensusSide,
                capturedAt: d.date,
              },
              sourceDocs: {
                [`walletDetailsDocId_${col}`]: doc.id,
              },
            },
          });
        }
      }
    }
  }
  return rows;
}

// ── Upsert with merge, chunked in batches of 400 ───────────────────
// Each write adds its source to `sources` and stamps updatedAt, as before.
// The signature goes on a row's last write only (sig is null otherwise).
async function upsertAll(writes) {
  let count = 0;
  let batch = db.batch();
  let batchSize = 0;
  for (const { id, source, data, sig } of writes) {
    const ref = db.collection(TARGET).doc(id);
    batch.set(ref, {
      ...data,
      sources: admin.firestore.FieldValue.arrayUnion(source),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      ...(sig ? { [WALLET_BETS_SIG_FIELD]: sig } : {}),
    }, { merge: true });
    batchSize++;
    count++;
    if (batchSize >= 400) {
      await batch.commit();
      console.log(`  committed ${count} docs…`);
      batch = db.batch();
      batchSize = 0;
    }
  }
  if (batchSize > 0) await batch.commit();
  return count;
}

// Stored signatures, one small read per row. Any failure returns null and
// the caller writes every row, as the sync always did.
async function readStoredSigs() {
  try {
    const snap = await db.collection(TARGET).select(WALLET_BETS_SIG_FIELD).get();
    const sigs = new Map();
    snap.forEach((d) => {
      const sig = d.get(WALLET_BETS_SIG_FIELD);
      if (typeof sig === 'string' && sig) sigs.set(d.id, sig);
    });
    return { sigs, stored: snap.size };
  } catch (err) {
    console.warn(`::warning::could not read stored signatures (${err.message}); writing every row`);
    return null;
  }
}

// Read-only: every stored row against the writes a full run would make.
async function verifyAll(allRows) {
  const opsById = new Map();
  for (const r of allRows) {
    if (!opsById.has(r.id)) opsById.set(r.id, []);
    opsById.get(r.id).push({ source: r.source, data: r.data });
  }
  const snap = await db.collection(TARGET).get();
  const stored = new Map();
  snap.forEach((d) => stored.set(d.id, d.data()));
  let ok = 0;
  const bad = [];
  for (const [id, ops] of opsById) {
    const why = rowMismatch(stored.get(id), ops);
    if (why) bad.push(`${id}: ${why}`);
    else ok += 1;
  }
  console.log(`\nVerify (read-only): ${opsById.size} rows built, ${stored.size} rows stored.`);
  console.log(`  as a full run would leave them: ${ok}`);
  console.log(`  different:                      ${bad.length}`);
  // What kind of difference, and on which bet dates. A run that has just
  // finished should leave only bets that moved in the minutes since.
  const tally = (key) => {
    const m = new Map();
    for (const line of bad) { const k = key(line); m.set(k, (m.get(k) || 0) + 1); }
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(' · ');
  };
  if (bad.length) {
    console.log(`  by reason:   ${tally((l) => l.slice(l.lastIndexOf(': ') + 2))}`);
    console.log(`  by bet date: ${tally((l) => l.slice(0, 10))}`);
  }
  for (const line of bad.slice(0, 15)) console.log(`    ${line}`);
  return bad.length;
}

(async () => {
  console.log(`syncWalletBets → collection=${TARGET}  since=${SINCE}  write=${WRITE}`);
  console.log('');
  console.log('Pulling sharp_action_positions…');
  const positionsRows = await pullFromPositions();
  console.log(`  → ${positionsRows.length} position records`);
  console.log('Pulling walletDetails from sharpFlow picks/spreads/totals…');
  const wdRows = await pullFromWalletDetails();
  console.log(`  → ${wdRows.length} walletDetails records`);

  // De-duplicate by doc id (positions first — they carry $ info; then
  // walletDetails adds pickSnapshot on top via merge).
  const byId = new Map();
  for (const r of positionsRows) byId.set(r.id, r);
  for (const r of wdRows) {
    if (byId.has(r.id)) {
      // Merge shallowly — same doc, different source. Keep both upserts
      // so a single batch.set call covers each. Actually Firestore
      // merge: true handles nested merging, so we can just run both.
      byId.set(r.id + '__wd', r);
    } else {
      byId.set(r.id, r);
    }
  }

  // Re-expand (we deliberately queued both source writes per doc).
  const allRows = [...positionsRows, ...wdRows];
  const uniqueDocs = new Set(allRows.map(r => r.id));
  console.log('');
  console.log('Summary');
  console.log(`  total upsert ops: ${allRows.length}`);
  console.log(`  unique doc ids:   ${uniqueDocs.size}`);
  // Outcome breakdown
  const pending = allRows.filter(r => r.data.outcome === 'PENDING').length;
  const wins = allRows.filter(r => r.data.outcome === 'WIN').length;
  const losses = allRows.filter(r => r.data.outcome === 'LOSS').length;
  console.log(`  outcome breakdown: WIN=${wins}  LOSS=${losses}  PENDING=${pending}`);
  const withSettled = allRows.filter(r => r.data.settledPnl != null).length;
  const totalSettled = allRows.filter(r => r.data.settledPnl != null)
    .reduce((s, r) => s + (r.data.settledPnl || 0), 0);
  console.log(`  settled dollar PnL: $${totalSettled.toLocaleString(undefined, { maximumFractionDigits: 0 })} across ${withSettled} positions`);

  if (VERIFY) {
    const different = await verifyAll(allRows);
    process.exit(different ? 2 : 0);
  }

  // Which rows changed since the last run wrote them.
  const storedSigs = FULL ? null : await readStoredSigs();
  const full = FULL || !storedSigs;
  const plan = planWalletBetWrites(allRows, storedSigs?.sigs ?? new Map(), { full });
  console.log('');
  if (full) {
    console.log(`  writing every row (${FULL ? '--full' : 'signatures unreadable'}): ${plan.writes.length} writes`);
  } else {
    console.log(`  stored rows read:  ${storedSigs.stored} (${storedSigs.sigs.size} with a signature)`);
    console.log(`  rows unchanged:    ${plan.unchangedRows}`);
    console.log(`  rows changed:      ${plan.changedRows}`);
    console.log(`  rows new or unsigned: ${plan.newRows}`);
    console.log(`  writes this run:   ${plan.writes.length} of ${allRows.length}`);
  }

  if (!WRITE) {
    console.log('\n(Dry run — pass --write to upsert into Firestore.)');
    process.exit(0);
  }

  console.log(`\nUpserting into \`${TARGET}\`…`);
  const n = await upsertAll(plan.writes);
  console.log(`✓ Upserted ${n} docs into \`${TARGET}\` (rows: ${plan.rowCount}, unchanged and skipped: ${plan.unchangedRows}).`);
  process.exit(0);
})();
