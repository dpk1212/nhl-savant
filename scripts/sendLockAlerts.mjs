/**
 * sendLockAlerts.mjs — Push paid users when a LOCKED pick freezes at T−15.
 *
 * Runs after syncPickStateAuthoritative in the market cron. For each live
 * side with lockStage=LOCKED that has entered the T−15 freeze window and
 * has not yet been alerted, sends OneSignal push filtered by lock preference:
 *   paid=all | paid=true (legacy) → every staked lock
 *   paid=edge11 → only when stamped EDGE ≥ 11
 *
 * Usage:
 *   node scripts/sendLockAlerts.mjs
 *   node scripts/sendLockAlerts.mjs --dry-run
 *   node scripts/sendLockAlerts.mjs --date=2026-07-09
 *   # Owner-only test (no Firestore stamp; never hits paid audience):
 *   node scripts/sendLockAlerts.mjs --test-owner --force
 *   node scripts/sendLockAlerts.mjs --test-owner --force --side=2026-07-09_SOC_mar_fra:home
 *
 * Env:
 *   ONESIGNAL_APP_ID (default: NHL Savant prod app)
 *   ONESIGNAL_REST_API_KEY (required for live sends)
 *   FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY / VITE_FIREBASE_PROJECT_ID
 *   or serviceAccountKey.json
 */

import 'dotenv/config';
import { config as loadEnv } from 'dotenv';
import { createHash } from 'crypto';
import admin from 'firebase-admin';
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import {
  AGS_V12_DISPLAY_TIERS,
  AGS_V12_PATH_TO_DISPLAY,
  AGS_V12_STAKE_TIER_META,
} from '../src/lib/ags.js';
import {
  LOCK_ALERT_EDGE_MIN,
  fullAudienceReached,
  onesignalFiltersForEdge,
  sideLockAlertEdge,
} from '../src/lib/lockAlertMode.js';
import { UNIT_DISPLAY_SCALE, scaleUnits } from '../src/lib/unitDisplayScale.js';
import {
  formatLockAlertPickText,
  lockAlertSealSidePatch,
  lockIsT15Shop,
  planLockAlertSeal,
  sideBoardProb,
} from '../src/lib/t15BestLock.js';
import { lookupPinnGame } from './lib/ufcFighters.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..');

// Load functions/.env for local OneSignal REST key (not committed to root .env).
if (existsSync(join(REPO_ROOT, 'functions', '.env'))) {
  loadEnv({ path: join(REPO_ROOT, 'functions', '.env'), override: false });
}

const T_MINUS_15_MIN_MS = 15 * 60 * 1000;
/** Drop a stale in-flight claim so a crashed send can retry. */
const CLAIM_TTL_MS = 2 * 60 * 1000;
/** Keep push alive for asleep iPhones / delayed Safari web push. Old 900s
 *  TTL expired before the phone woke (Guardians arrived late, then vanished). */
const PUSH_TTL_SEC = Number(process.env.ONESIGNAL_LOCK_TTL_SEC || 7200);
const SEND_STAGGER_MS = 750;
/** Gap between locks so Safari/iOS does not collapse a slate into one banner. */
const LOCK_GAP_MS = 8000;
const LOCK_ICON = 'https://sharpflowhq.com/icons/icon-192.png';
/** Retry a full-book send that OneSignal accepted for nobody. Then stop. */
// If the market cron hiccups across the freeze boundary, still deliver after
// first pitch. 10m was too tight when Actions was dead across T−15
// (Barcelona 2026-08-27: safety net last ran 12:08 PM, freeze at 2:45 PM).
const GRACE_AFTER_COMMENCE_MS = 20 * 60 * 1000;
const HEARTBEAT_COL = 'ops';
const HEARTBEAT_ID = 'lockAlertHeartbeat';
const TEMPLATE_ID = '451e41a3-2bdf-4758-a779-ec59a8fecf36';
const APP_ID = process.env.ONESIGNAL_APP_ID || 'd8fcb504-8d29-4354-a9e4-8b612d3eafeb';
const REST_KEY = process.env.ONESIGNAL_REST_API_KEY || '';
const SITE_URL = 'https://sharpflowhq.com/#/';
/** Owner Firebase uid — External ID for OneSignal owner-only tests. */
const OWNER_UID = 'TJs6JFr8JxXRzCsMmNMC8MIOtYw2';

const argv = process.argv.slice(2);
const DRY_RUN = argv.includes('--dry-run');
const TEST_OWNER = argv.includes('--test-owner');
const FORCE = argv.includes('--force');
const dateArg = argv.find((a) => a.startsWith('--date='));
const sideArg = argv.find((a) => a.startsWith('--side='));
const TARGET_DATE = dateArg
  ? dateArg.split('=')[1]
  : new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const FORCE_SIDE = sideArg ? sideArg.split('=').slice(1).join('=') : null; // docId:sideKey

const COLLECTIONS = [
  { name: 'sharpFlowPicks', market: 'ML' },
  { name: 'sharpFlowSpreads', market: 'SPREAD' },
  { name: 'sharpFlowTotals', market: 'TOTAL' },
];

function commenceMs(val) {
  if (val == null) return null;
  if (typeof val === 'number') return val;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val._seconds === 'number') return val._seconds * 1000;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string') {
    const t = new Date(val).getTime();
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

function initFirebase() {
  if (!admin.apps.length) {
    const sakPath = join(REPO_ROOT, 'serviceAccountKey.json');
    if (existsSync(sakPath)) {
      admin.initializeApp({
        credential: admin.credential.cert(JSON.parse(readFileSync(sakPath, 'utf8'))),
      });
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
  db.settings({ ignoreUndefinedProperties: true });
  return db;
}

function loadPinnHistory() {
  const p = join(REPO_ROOT, 'public', 'pinnacle_history.json');
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
}

function loadPolyBoard() {
  const p = join(REPO_ROOT, 'public', 'polymarket_data.json');
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
}

function alertTicket(pick, sideKey, market, pinnHistory, polyBoard, now) {
  const sd = pick.sides?.[sideKey] || {};
  const ct = commenceMs(pick.commenceTime);
  const gameStarted = ct != null && now >= ct;
  const game = polyBoard?.[pick.sport]?.[pick.gameKey] || null;
  return planLockAlertSeal({
    sd,
    pinnGame: lookupPinnGame(pinnHistory, pick.sport, pick.gameKey),
    marketType: market,
    side: sideKey,
    pickDate: pick.date || TARGET_DATE,
    gameStarted,
    sport: pick.sport,
    boardProb: gameStarted ? null : sideBoardProb(game, sideKey),
  });
}

function alertPickText(pick, sideKey, market, ticket) {
  const sd = pick.sides?.[sideKey] || {};
  const team = ticket?.team
    || sd.lock?.team
    || sd.peak?.team
    || (sideKey === 'away' ? pick.away : sideKey === 'home' ? pick.home : sideKey);
  return formatLockAlertPickText({
    market,
    sideKey,
    line: ticket?.line,
    team,
    away: pick.away,
    home: pick.home,
  });
}

async function commitAlertShop(db, col, docId, sideKey, plan, now) {
  const ref = db.collection(col).doc(docId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const fresh = snap.data()?.sides?.[sideKey];
    if (!fresh) return { ...plan, write: false, reason: 'missing_side' };
    if (fresh.v8_ticketSealedAt || lockIsT15Shop(fresh.lock)) {
      const lock = fresh.lock || {};
      return {
        write: false,
        reason: 'already_sealed',
        line: Number.isFinite(Number(lock.line)) ? Number(lock.line) : plan.line,
        odds: Number.isFinite(Number(lock.odds)) ? Number(lock.odds) : plan.odds,
        book: lock.book || plan.book || null,
        team: lock.team || plan.team || null,
      };
    }
    if (!plan.write) return plan;
    const patch = lockAlertSealSidePatch(plan, fresh, now);
    if (!patch) return { ...plan, write: false, reason: 'no_patch' };
    tx.set(ref, {
      sides: { [sideKey]: patch },
      lastWriteAt: now,
      lastAction: 'lock_alert_shop',
    }, { merge: true });
    return plan;
  });
}

/** Units actually at risk on the Locked Picks board (v12 stake). */
function sideStakeUnits(sd) {
  const u = Number(sd?.finalUnits ?? sd?.v8_finalUnits ?? sd?.v8_agsV12UnitsApplied);
  return Number.isFinite(u) ? u : 0;
}

/**
 * Only alert plays that are real staked locks on the board — same bar as
 * Locked Picks (finalUnits > 0 + a product stake tier). Blocks ghost LOCKED
 * sides (legacy v9 totals, MONITORING 0u, FADE) that used to ping everyone.
 */
function isStakedLockedSide(sd) {
  if (!sd || sd.superseded) return false;
  if (sd.lockStage !== 'LOCKED') return false;
  const tier = typeof sd.v8_hcStakeTier === 'string' ? sd.v8_hcStakeTier : null;
  if (tier === 'MONITORING' || tier === 'FADE') return false;
  // Do NOT require AGS_V12_PATH_TO_DISPLAY — a new path (CONFIRMED-Q1, etc.)
  // used to silently skip a live lock until the map was updated.
  if (!(sideStakeUnits(sd) > 0)) return false;
  const health = sd.health?.status || sd.status;
  if (health === 'MUTED' || health === 'CANCELLED' || health === 'COMPLETED') return false;
  return true;
}

function isAlertableSide(sd) {
  if (!isStakedLockedSide(sd)) return false;
  if (!TEST_OWNER && (sd.lockAlertSentAt || sd.lockAlertMessageId)) return false;
  return true;
}

function claimTimestampMs(val) {
  if (val == null) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val._seconds === 'number') return val._seconds * 1000;
  return null;
}

function hasFreshClaim(sd, now) {
  const ms = claimTimestampMs(sd?.lockAlertClaimAt);
  return ms != null && now - ms < CLAIM_TTL_MS;
}

/** Deterministic UUID v5 so two overlapping crons share one OneSignal idempotency key. */
function lockAlertTopic(docId, sideKey, scale) {
  const hash = createHash('sha1').update(`${docId}|${sideKey}|${scale}`).digest('hex').slice(0, 20);
  return `lk${hash}`;
}

function lockAlertIdempotencyKey(col, docId, sideKey, date, scale = UNIT_DISPLAY_SCALE.FULL) {
  const hash = createHash('sha1')
    // Fixed seed, not an address. Changing it changes every key and would
    // let a lock already sent be sent again.
    .update('lock-alert.nhlsavant.com')
    .update(`${date}|${col}|${docId}|${sideKey}|${scale}`)
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Win the send before hitting OneSignal. Two workflows (market cron + 5-min
 * safety net) used to both read lockAlertSentAt empty, both POST, then both
 * stamp — duplicate pushes at the same second.
 */
async function claimLockAlert(db, col, docId, sideKey, now) {
  const ref = db.collection(col).doc(docId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const sd = snap.data()?.sides?.[sideKey];
    if (!sd) return false;
    if (sd.lockAlertSentAt || sd.lockAlertMessageId) return false;
    if (hasFreshClaim(sd, now)) return false;
    tx.set(
      ref,
      {
        sides: {
          [sideKey]: { lockAlertClaimAt: now },
        },
      },
      { merge: true },
    );
    return true;
  });
}

async function releaseLockAlertClaim(db, col, docId, sideKey) {
  await db
    .collection(col)
    .doc(docId)
    .set(
      {
        sides: {
          [sideKey]: {
            lockAlertClaimAt: admin.firestore.FieldValue.delete(),
          },
        },
      },
      { merge: true },
    );
}

/**
 * Parse display-tier Win % from DAILY_AGSU_REPORT.md (same table as Tier Performance).
 * Returns Map displayKey → { label, winPct, record } e.g. MAX → { label:'MAX PLAY', winPct:77.8, record:'7-2' }
 *
 * Section header has evolved (v12abc → v12abcde …) — match on "By Stake Tier"
 * under the Paths A/B/C/D/E scoreboard, not a frozen version string.
 */
function loadDisplayTierWinRates() {
  const reportPath = join(REPO_ROOT, 'DAILY_AGSU_REPORT.md');
  const out = new Map();
  if (!existsSync(reportPath)) return out;
  const md = readFileSync(reportPath, 'utf8');
  // Prefer the product path ladder table; fall back to any "By Stake Tier" H3.
  const markers = [
    /###\s+v12[a-z]*\s*—\s*By Stake Tier[^\n]*/i,
    /###\s+[^\n]*By Stake Tier[^\n]*/i,
  ];
  let start = -1;
  for (const re of markers) {
    const m = md.match(re);
    if (m && m.index != null) {
      start = m.index;
      break;
    }
  }
  if (start < 0) return out;
  // Stop before the granular-by-path table so we don't match SUPER/TOP path rows.
  const rest = md.slice(start, start + 4000);
  const granularAt = rest.search(/####\s*Granular/i);
  const chunk = granularAt > 0 ? rest.slice(0, granularAt) : rest.slice(0, 2500);
  for (const dt of AGS_V12_DISPLAY_TIERS) {
    // Row: | MAX PLAY (SUPER) | 6u | 13 | 10-3 | 76.9% | …
    const re = new RegExp(
      `\\|\\s*${dt.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^|]*\\|[^|]*\\|[^|]*\\|\\s*([\\d-]+)\\s*\\|\\s*([\\d.]+)%`,
    );
    const m = chunk.match(re);
    if (m) {
      out.set(dt.key, {
        label: dt.label,
        record: m[1].trim(),
        winPct: Number(m[2]),
      });
    }
  }
  return out;
}

/** Format stake units for push copy (4 → "4u", 5.4 → "5.4u"). */
function formatUnits(u) {
  if (!Number.isFinite(u) || u <= 0) return null;
  const n = Math.round(u * 100) / 100;
  const s = Number.isInteger(n) ? String(n) : String(n);
  return `${s}u`;
}

function tierLineForSide(sd, tierStats, scale = UNIT_DISPLAY_SCALE.FULL) {
  const path = typeof sd?.v8_hcStakeTier === 'string' ? sd.v8_hcStakeTier : null;
  if (!path) return null;
  const displayKey = AGS_V12_PATH_TO_DISPLAY[path];
  if (!displayKey) return null;
  const meta = AGS_V12_STAKE_TIER_META[path];
  const label = meta?.label || displayKey;
  const units = scaleUnits(sideStakeUnits(sd), scale);
  const unitsText = formatUnits(units);
  const stats = tierStats.get(displayKey);
  const parts = [stats?.label || label];
  if (unitsText) parts.push(unitsText);
  if (stats && Number.isFinite(stats.winPct)) {
    parts.push(`${stats.winPct.toFixed(1)}% WR`);
    return {
      label: stats.label || label,
      winPct: stats.winPct,
      record: stats.record || null,
      units,
      unitsText,
      text: parts.join(' · '),
    };
  }
  return {
    label,
    winPct: null,
    record: null,
    units,
    unitsText,
    text: parts.join(' · '),
  };
}

function buildContents({ pickText, tier }) {
  if (tier?.text) {
    return `${pickText} just locked — ${tier.text}. ~15 min to gametime.`;
  }
  return `${pickText} just locked — ~15 min to gametime. Tap for the card.`;
}

async function sendOneSignal({ pickText, detail, tier, edge, idempotencyKey, topic, scale = UNIT_DISPLAY_SCALE.FULL }) {
  if (!REST_KEY) {
    throw new Error('ONESIGNAL_REST_API_KEY is not set');
  }
  const contentsEn = buildContents({ pickText, tier });
  const isTop = Number.isFinite(edge) && edge >= LOCK_ALERT_EDGE_MIN;
  // Do NOT use template_id for the body. The dashboard template
  // ("{{pick}} just locked — ~15 min…") was winning over contents and
  // stripping tier WR. Send headings/contents explicitly; keep custom_data
  // for analytics / future template use.
  const body = {
    app_id: APP_ID,
    target_channel: 'push',
    custom_data: {
      pick: pickText,
      detail: detail || '',
      tier: tier?.label || '',
      units: tier?.unitsText || '',
      tierWinPct: tier?.winPct != null ? String(tier.winPct) : '',
      tierRecord: tier?.record || '',
      edge: Number.isFinite(edge) ? String(edge) : '',
      lockMode: isTop ? 'edge11+' : 'all',
      unitScale: scale,
      templateId: TEMPLATE_ID, // reference only — not applied
    },
    contents: { en: contentsEn },
    headings: { en: isTop ? 'Sharp Flow · Top lock' : 'Sharp Flow · Locked' },
    url: SITE_URL,
    ttl: PUSH_TTL_SEC,
    priority: 10,
    chrome_web_icon: LOCK_ICON,
    firefox_icon: LOCK_ICON,
    chrome_web_badge: LOCK_ICON,
    web_push_topic: topic || `lock-${Date.now()}`,
    name: `${TEST_OWNER ? 'TEST ' : ''}Lock: ${pickText}`.slice(0, 128),
  };

  if (TEST_OWNER) {
    // Owner-only — never use paid audience filter for tests.
    body.include_aliases = { external_id: [OWNER_UID] };
  } else {
    body.filters = onesignalFiltersForEdge(edge, { scale });
  }

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Key ${REST_KEY}`,
  };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

  const res = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.errors ? JSON.stringify(json.errors) : res.statusText;
    throw new Error(`OneSignal ${res.status}: ${msg}`);
  }
  if (json.errors && !json.id) {
    throw new Error(`OneSignal rejected: ${JSON.stringify(json.errors)}`);
  }
  return json;
}

async function main() {
  const MANUAL = argv.includes('--manual');
  if (!MANUAL && !DRY_RUN && !TEST_OWNER) {
    console.log('Lock alerts are sent only by Cloud Scheduler (sendLockAlerts). This script does not send.');
    process.exit(0);
  }
  const now = Date.now();
  console.log(`\n=== sendLockAlerts — ${TARGET_DATE} ===`);
  console.log(
    `Mode: ${DRY_RUN ? 'DRY RUN' : 'LIVE'}${TEST_OWNER ? ' · TEST-OWNER only' : ''} · app ${APP_ID}`,
  );
  if (TEST_OWNER) {
    console.log(`Audience: external_id=${OWNER_UID} (no paid filter, no Firestore stamp)`);
  }
  if (FORCE) console.log('Force: ignore T−15 window / already-sent (test path)');
  console.log(`Lock modes: paid=all|true → all locks · paid=edge11 → EDGE≥${LOCK_ALERT_EDGE_MIN}`);

  if (!DRY_RUN && !REST_KEY) {
    console.error('Missing ONESIGNAL_REST_API_KEY — aborting (use --dry-run to inspect only)');
    process.exit(1);
  }

  const tierStats = loadDisplayTierWinRates();
  console.log(
    'Tier WR loaded:',
    [...tierStats.entries()].map(([k, v]) => `${k}=${v.winPct}%`).join(', ') || '(none)',
  );

  const db = initFirebase();
  const pinnHistory = loadPinnHistory();
  const polyBoard = loadPolyBoard();
  const stats = {
    examined: 0,
    candidates: 0,
    sent: 0,
    skipped_not_frozen: 0,
    skipped_started: 0,
    skipped_already: 0,
    skipped_not_locked: 0,
    skipped_unstaked: 0,
    skipped_force_filter: 0,
    skipped_no_commence: 0,
    skipped_claimed: 0,
    errors: 0,
  };

  for (const { name: col, market } of COLLECTIONS) {
    const snap = await db.collection(col).where('date', '==', TARGET_DATE).get();
    for (const docSnap of snap.docs) {
      const pick = { _id: docSnap.id, ...docSnap.data() };
      if (pick.status === 'COMPLETED') continue;
      const ct = commenceMs(pick.commenceTime);
      const sides = pick.sides || {};

      for (const [sideKey, sd] of Object.entries(sides)) {
        stats.examined++;
        if (!sd || sd.superseded) continue;
        if (sd.lockStage !== 'LOCKED') {
          stats.skipped_not_locked++;
          continue;
        }
        if (!isStakedLockedSide(sd)) {
          stats.skipped_unstaked++;
          continue;
        }
        if (!TEST_OWNER && (sd.lockAlertSentAt || sd.lockAlertMessageId)) {
          stats.skipped_already++;
          continue;
        }
        if (!isAlertableSide(sd)) continue;

        if (FORCE_SIDE) {
          const want = `${pick._id}:${sideKey}`;
          if (want !== FORCE_SIDE) {
            stats.skipped_force_filter++;
            continue;
          }
        }

        if (!FORCE) {
          if (ct == null) {
            stats.skipped_no_commence++;
            console.warn(`  ⚠ ${col}/${pick._id} ${sideKey}: LOCKED but no commenceTime — skip`);
            continue;
          }
          if (now < ct - T_MINUS_15_MIN_MS) {
            stats.skipped_not_frozen++;
            continue;
          }
          // Was hard-stop at commence — that dropped Sox/Mets today when the
          // fetch loop was cancelled across T−15. Grace keeps the push alive
          // through a late cycle; still skip once the grace expires.
          if (now > ct + GRACE_AFTER_COMMENCE_MS) {
            stats.skipped_started++;
            continue;
          }
          if (now > ct) {
            console.log(
              `  ⏱ ${col}/${pick._id} ${sideKey}: past commence but inside ${GRACE_AFTER_COMMENCE_MS / 60000}m grace — still sending`,
            );
          }
        }

        stats.candidates++;
        let ticket = alertTicket(pick, sideKey, market, pinnHistory, polyBoard, now);
        const pickText = alertPickText(pick, sideKey, market, ticket);
        const edge = sideLockAlertEdge(sd);
        const fullTier = tierLineForSide(sd, tierStats, UNIT_DISPLAY_SCALE.FULL);
        const consTier = tierLineForSide(sd, tierStats, UNIT_DISPLAY_SCALE.CONSERVATIVE);
        const audience =
          Number.isFinite(edge) && edge >= LOCK_ALERT_EDGE_MIN
            ? `all+edge11 (EDGE ${edge.toFixed(1)})`
            : `all only${Number.isFinite(edge) ? ` (EDGE ${edge.toFixed(1)})` : ' (EDGE n/a)'}`;
        console.log(`  → ${DRY_RUN ? 'WOULD SEND' : 'SEND'} ${col}/${pick._id} ${sideKey}`);
        console.log(
          `     path=${sd.v8_hcStakeTier || '—'} · full=${fullTier?.unitsText || formatUnits(sideStakeUnits(sd)) || '0u'} · cons=${consTier?.unitsText || '—'} · audience=${audience}`,
        );
        console.log(`     full: ${buildContents({ pickText, tier: fullTier })}`);
        console.log(`     cons: ${buildContents({ pickText, tier: consTier })}`);

        if (DRY_RUN) continue;

        if (!TEST_OWNER) {
          const claimed = await claimLockAlert(db, col, pick._id, sideKey, now);
          if (!claimed) {
            stats.skipped_claimed++;
            console.log(`    · skipped (already claimed or sent) ${col}/${pick._id} ${sideKey}`);
            continue;
          }
        }

        try {
          if (!TEST_OWNER && ticket.write) {
            ticket = await commitAlertShop(db, col, pick._id, sideKey, ticket, now);
          }
          const sentText = alertPickText(pick, sideKey, market, ticket);
          if (sentText !== pickText) {
            console.log(`     line: ${pickText} → ${sentText} (${ticket.reason})`);
          }
          let ownerScale = UNIT_DISPLAY_SCALE.FULL;
          if (TEST_OWNER) {
            try {
              const ownerSnap = await db.collection('users').doc(OWNER_UID).get();
              ownerScale = ownerSnap.exists
                ? (ownerSnap.data()?.unitDisplayScale === UNIT_DISPLAY_SCALE.CONSERVATIVE
                  ? UNIT_DISPLAY_SCALE.CONSERVATIVE
                  : UNIT_DISPLAY_SCALE.FULL)
                : UNIT_DISPLAY_SCALE.FULL;
            } catch (_) { /* default full */ }
          }
          const scales = TEST_OWNER
            ? [ownerScale]
            : [UNIT_DISPLAY_SCALE.FULL, UNIT_DISPLAY_SCALE.CONSERVATIVE];
          let result = null;
          let fullResult = null;
          for (const scale of scales) {
            const tier = scale === UNIT_DISPLAY_SCALE.CONSERVATIVE ? consTier : fullTier;
            const detail = tier?.text ? ` ${tier.text}.` : ' Open Sharp Flow.';
            result = await sendOneSignal({
              pickText: sentText,
              detail,
              tier,
              edge,
              idempotencyKey: lockAlertIdempotencyKey(col, pick._id, sideKey, TARGET_DATE, scale),
              topic: lockAlertTopic(pick._id, sideKey, scale),
              scale,
            });
            if (scale === UNIT_DISPLAY_SCALE.FULL) fullResult = result;
            console.log(`    · ${scale} message ${result?.id || '(no id)'} recipients=${result?.recipients ?? '?'}`);
            if (scales.length > 1) await new Promise((r) => setTimeout(r, SEND_STAGGER_MS));
          }
          if (!TEST_OWNER && !fullAudienceReached(fullResult)) {
            throw new Error(`OneSignal returned no notification id (recipients=${fullResult?.recipients ?? 0})`);
          }
          const messageId = fullResult?.id || result?.id || null;
          // Never stamp Firestore on owner-only tests — production cron still owns idempotency.
          if (!TEST_OWNER) {
            await db
              .collection(col)
              .doc(pick._id)
              .set(
                {
                  sides: {
                    [sideKey]: {
                      lockAlertSentAt: now,
                      lockAlertMessageId: messageId,
                      lockAlertEdge: Number.isFinite(edge) ? edge : null,
                      lockAlertClaimAt: admin.firestore.FieldValue.delete(),
                      lockAlertSource: 'actions',
                    },
                  },
                  lastAction: 'lock_alert_sent',
                },
                { merge: true },
              );
          }
          stats.sent++;
          console.log(`    ✓ message ${messageId || '(no id)'} recipients=${fullResult?.recipients ?? result.recipients ?? '?'}`);
          await new Promise((r) => setTimeout(r, LOCK_GAP_MS));
        } catch (err) {
          stats.errors++;
          console.error(`    ✗ ${err.message || err}`);
          if (!TEST_OWNER) {
            try {
              await releaseLockAlertClaim(db, col, pick._id, sideKey);
            } catch (releaseErr) {
              console.error(`    ✗ claim release: ${releaseErr.message || releaseErr}`);
            }
          }
        }

        // Owner test: send at most one notification.
        if (TEST_OWNER && stats.sent > 0) {
          console.log('\n--- summary ---');
          console.log(JSON.stringify(stats, null, 2));
          return;
        }
      }
    }
  }

  try {
    await db
      .collection(HEARTBEAT_COL)
      .doc(HEARTBEAT_ID)
      .set(
        {
          ...stats,
          date: TARGET_DATE,
          lastRunAt: now,
          lastRunIso: new Date(now).toISOString(),
          source: TEST_OWNER ? 'test-owner' : DRY_RUN ? 'dry-run' : 'actions',
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
  } catch (hbErr) {
    console.warn('heartbeat write failed:', hbErr.message || hbErr);
  }

  console.log('\n--- summary ---');
  console.log(JSON.stringify(stats, null, 2));
  if (stats.errors > 0) process.exitCode = 1;
  if (TEST_OWNER && !DRY_RUN && stats.sent === 0) {
    console.error('TEST-OWNER: nothing sent — try --force and/or --side=docId:sideKey');
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
