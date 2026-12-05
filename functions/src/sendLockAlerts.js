/**
 * T-15 lock alerts — Cloud Scheduler path.
 *
 * GitHub Actions 5-min cron silently dropped for hours (2026-08-27 Barcelona
 * TOP lock: last safety-net run 12:08 PM ET, T-15 at 2:45 PM). Fetch loop can
 * also cancel across freeze. This function runs every 2 minutes on GCP
 * Cloud Scheduler and does not depend on Actions staying alive.
 */

const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onRequest } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');
const { createHash } = require('crypto');
const {
  SHARPFLOW_REST_API_KEY,
  SHARPFLOW_APP_ID,
  sharpflowRestKey,
} = require('./onesignalApps');

const T_MINUS_15_MIN_MS = 15 * 60 * 1000;
const GRACE_AFTER_COMMENCE_MS = 20 * 60 * 1000;
const CLAIM_TTL_MS = 2 * 60 * 1000;
const PUSH_TTL_SEC = 7200;
const LOCK_GAP_MS = 8000;
const LOCK_ICON = 'https://sharpflowhq.com/icons/icon-192.png';
const LOCK_ALERT_EDGE_MIN = 11;
const APP_ID = process.env.ONESIGNAL_APP_ID || 'd8fcb504-8d29-4354-a9e4-8b612d3eafeb';
const SITE_URL = 'https://sharpflowhq.com/#/';
// Data is read from nhlsavant.com on purpose. That is the copy the fetch
// loop publishes first; sharpflowhq.com is copied from it at the end of
// each cycle. Member-facing links above use the new address.
const PINNACLE_URL = 'https://nhlsavant.com/pinnacle_history.json';
const POLY_URL = 'https://nhlsavant.com/polymarket_data.json';
const HEARTBEAT_PATH = { col: 'ops', id: 'lockAlertHeartbeat' };

const COLLECTIONS = [
  { name: 'sharpFlowPicks', market: 'ML' },
  { name: 'sharpFlowSpreads', market: 'SPREAD' },
  { name: 'sharpFlowTotals', market: 'TOTAL' },
];

function restKey() {
  return process.env.ONESIGNAL_REST_API_KEY || '';
}

function etHour(now = new Date()) {
  const hour = Number(
    now.toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }),
  );
  return Number.isFinite(hour) ? hour : -1;
}

function etDate(now = new Date()) {
  return now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

function commenceMs(val) {
  if (val == null) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val._seconds === 'number') return val._seconds * 1000;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string') {
    const t = new Date(val).getTime();
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

function claimTimestampMs(val) {
  return commenceMs(val);
}

function sideStakeUnits(sd) {
  const u = Number(sd?.finalUnits ?? sd?.v8_finalUnits ?? sd?.v8_agsV12UnitsApplied);
  return Number.isFinite(u) ? u : 0;
}

function isStakedLockedSide(sd) {
  if (!sd || sd.superseded) return false;
  if (sd.lockStage !== 'LOCKED') return false;
  const tier = typeof sd.v8_hcStakeTier === 'string' ? sd.v8_hcStakeTier : '';
  if (tier === 'MONITORING' || tier === 'FADE') return false;
  if (!(sideStakeUnits(sd) > 0)) return false;
  const health = sd.health?.status || sd.status;
  if (health === 'MUTED' || health === 'CANCELLED' || health === 'COMPLETED') return false;
  return true;
}

function sideLockAlertEdge(sd, priorAg = 50) {
  if (!sd) return null;
  if (Number.isFinite(sd.v8_winnerAlignEdge)) return Number(sd.v8_winnerAlignEdge);
  if (Number.isFinite(sd.v8_winnerAlignMeanFor)) {
    const ag = Number.isFinite(sd.v8_winnerAlignMeanAg)
      ? Number(sd.v8_winnerAlignMeanAg)
      : priorAg;
    return Number(sd.v8_winnerAlignMeanFor) - ag;
  }
  return null;
}

function scaleUnits(units, scale) {
  const u = Number(units);
  if (!Number.isFinite(u) || u === 0) return Number.isFinite(u) ? u : 0;
  if (scale !== 'conservative') return u;
  return Math.round(u * 50) / 100;
}

function onesignalFiltersForEdge(edge, scale = 'full') {
  if (scale === 'conservative') {
    const filters = [
      { field: 'tag', key: 'paid', relation: '=', value: 'all_c' },
    ];
    if (Number.isFinite(edge) && edge >= LOCK_ALERT_EDGE_MIN) {
      filters.push({ operator: 'OR' });
      filters.push({ field: 'tag', key: 'paid', relation: '=', value: 'edge11_c' });
    }
    return filters;
  }
  const filters = [
    { field: 'tag', key: 'paid', relation: '=', value: 'all' },
    { operator: 'OR' },
    { field: 'tag', key: 'paid', relation: '=', value: 'true' },
  ];
  if (Number.isFinite(edge) && edge >= LOCK_ALERT_EDGE_MIN) {
    filters.push({ operator: 'OR' });
    filters.push({ field: 'tag', key: 'paid', relation: '=', value: 'edge11' });
  }
  return filters;
}

let shopApiPromise = null;
function shopApi() {
  if (!shopApiPromise) shopApiPromise = import('./shop/t15BestLock.mjs');
  return shopApiPromise;
}

function pinnGameFor(history, sport, gameKey) {
  const bucket = history?.[sport];
  if (!bucket || !gameKey || typeof bucket !== 'object') return null;
  return bucket[gameKey] || null;
}

async function loadPublishedPinnacle() {
  const res = await fetch(PINNACLE_URL, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`pinnacle board ${res.status}`);
  return res.json();
}

async function loadPublishedPoly() {
  const res = await fetch(POLY_URL, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`polymarket board ${res.status}`);
  return res.json();
}

/**
 * Write the shop onto lock before the push, unless a seal already landed.
 * Returns the ticket the push should name.
 */
async function commitLockAlertShop(db, col, docId, sideKey, plan, now) {
  const { lockAlertSealSidePatch, lockIsT15Shop } = await shopApi();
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

function formatUnits(u) {
  if (!Number.isFinite(u) || u <= 0) return null;
  const n = Math.round(u * 100) / 100;
  return Number.isInteger(n) ? `${n}u` : `${n}u`;
}

function fullAudienceReached(result) {
  return Boolean(result?.id);
}

function lockAlertTopic(docId, sideKey, scale) {
  const hash = createHash('sha1').update(`${docId}|${sideKey}|${scale}`).digest('hex').slice(0, 20);
  return `lk${hash}`;
}

function lockAlertIdempotencyKey(col, docId, sideKey, date, scale = 'full') {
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

function hasFreshClaim(sd, now) {
  const ms = claimTimestampMs(sd?.lockAlertClaimAt);
  return ms != null && now - ms < CLAIM_TTL_MS;
}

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
      { sides: { [sideKey]: { lockAlertClaimAt: now } } },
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
          [sideKey]: { lockAlertClaimAt: admin.firestore.FieldValue.delete() },
        },
      },
      { merge: true },
    );
}

async function postNotification({ appId, key, idempotencyKey, pickText, tierText, unitsText, edge, topic, scale }) {
  const isTop = Number.isFinite(edge) && edge >= LOCK_ALERT_EDGE_MIN;
  const contentsEn = tierText
    ? `${pickText} just locked — ${tierText}. ~15 min to gametime.`
    : `${pickText} just locked — ~15 min to gametime. Tap for the card.`;
  const body = {
    app_id: appId,
    target_channel: 'push',
    custom_data: {
      pick: pickText,
      units: unitsText || '',
      edge: Number.isFinite(edge) ? String(edge) : '',
      lockMode: isTop ? 'edge11+' : 'all',
      unitScale: scale,
    },
    contents: { en: contentsEn },
    headings: { en: isTop ? 'Sharp Flow · Top lock' : 'Sharp Flow · Locked' },
    url: SITE_URL,
    ttl: PUSH_TTL_SEC,
    priority: 10,
    chrome_web_icon: LOCK_ICON,
    firefox_icon: LOCK_ICON,
    chrome_web_badge: LOCK_ICON,
    web_push_topic: topic,
    name: `Lock: ${pickText}`.slice(0, 128),
    filters: onesignalFiltersForEdge(edge, scale),
  };

  const res = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Key ${key}`,
      'Idempotency-Key': idempotencyKey,
    },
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

// Older app (nhlsavant.com subscribers). Behaves exactly as before.
async function sendOneSignal({ pickText, tierText, unitsText, edge, idempotencyKey, topic, scale = 'full' }) {
  const key = restKey();
  if (!key) throw new Error('ONESIGNAL_REST_API_KEY is not set');
  return postNotification({
    appId: APP_ID, key, idempotencyKey, pickText, tierText, unitsText, edge, topic, scale,
  });
}

// SharpFlow app (sharpflowhq.com subscribers). Different idempotency seed so a
// key can never collide with the older app. Same tag filters, same payload.
function sharpflowIdempotencyKey(col, docId, sideKey, date, scale) {
  const hash = createHash('sha1')
    .update('lock-alert.sharpflowhq.com')
    .update(`${date}|${col}|${docId}|${sideKey}|${scale}`)
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Send one lock alert to the SharpFlow app, full audience then conservative.
 * Never throws and never blocks the older app: a missing key or any failure is
 * logged and the caller carries on. Each app targets its own subscribers by
 * tag, so one device is only reached by the app it subscribed through.
 */
async function sendSharpflowAlerts({ col, docId, sideKey, date, pickText, edge, full, conservative }) {
  const key = sharpflowRestKey();
  if (!key) {
    logger.warn('ONESIGNAL_SHARPFLOW_REST_API_KEY is empty - skipping SharpFlow app push');
    return { skipped: 'no_key' };
  }
  const out = {};
  for (const [scale, part] of [['full', full], ['conservative', conservative]]) {
    try {
      const result = await postNotification({
        appId: SHARPFLOW_APP_ID,
        key,
        idempotencyKey: sharpflowIdempotencyKey(col, docId, sideKey, date, scale),
        pickText,
        tierText: part.tierText,
        unitsText: part.unitsText,
        edge,
        topic: lockAlertTopic(docId, sideKey, scale),
        scale,
      });
      out[scale] = result?.id || null;
      logger.info(`sent SharpFlow ${scale} ${col}/${docId} ${sideKey} message=${result?.id} recipients=${result?.recipients ?? '?'}`);
    } catch (err) {
      const msg = String(err.message || err);
      if (msg.includes('not subscribed')) {
        logger.info(`no SharpFlow ${scale} subscribers ${col}/${docId} ${sideKey}`);
      } else {
        logger.error(`SharpFlow ${scale} push failed ${col}/${docId} ${sideKey}: ${msg}`);
      }
      out[scale] = null;
    }
  }
  return out;
}

async function writeHeartbeat(db, payload) {
  await db
    .collection(HEARTBEAT_PATH.col)
    .doc(HEARTBEAT_PATH.id)
    .set(
      {
        ...payload,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
}

async function runLockAlerts({ forceWindow = false } = {}) {
  const db = admin.firestore();
  const now = Date.now();
  const date = etDate(new Date(now));
  const hour = etHour(new Date(now));
  const stats = {
    date,
    examined: 0,
    sent: 0,
    claimed: 0,
    skipped_not_frozen: 0,
    skipped_started: 0,
    skipped_already: 0,
    skipped_claimed: 0,
    skipped_no_commence: 0,
    errors: 0,
    source: 'cloud_scheduler',
  };

  // Lock pushes start at 6:00 AM ET. Tennis and CS2 freeze before the old 9:00 gate.
  if (!forceWindow && (hour < 6 || hour > 23)) {
    stats.skipped_hours = true;
    await writeHeartbeat(db, { ...stats, lastRunAt: now, lastRunIso: new Date(now).toISOString() });
    return stats;
  }

  if (!restKey()) {
    stats.errors = 1;
    stats.error = 'ONESIGNAL_REST_API_KEY missing';
    logger.error(stats.error);
    await writeHeartbeat(db, { ...stats, lastRunAt: now, lastRunIso: new Date(now).toISOString() });
    throw new Error(stats.error);
  }

  let pinnHistory = null;
  let pinnLoad = null;
  let polyBoard = null;
  let polyLoad = null;
  const board = () => {
    if (pinnHistory) return Promise.resolve(pinnHistory);
    if (!pinnLoad) {
      pinnLoad = loadPublishedPinnacle()
        .then((json) => { pinnHistory = json; return json; })
        .catch((err) => {
          logger.error(`pinnacle board unavailable: ${err.message || err}`);
          stats.board = 'miss';
          pinnHistory = {};
          return pinnHistory;
        });
    }
    return pinnLoad;
  };
  const poly = () => {
    if (polyBoard) return Promise.resolve(polyBoard);
    if (!polyLoad) {
      polyLoad = loadPublishedPoly()
        .then((json) => { polyBoard = json; return json; })
        .catch((err) => {
          logger.error(`polymarket board unavailable: ${err.message || err}`);
          stats.polyBoard = 'miss';
          polyBoard = {};
          return polyBoard;
        });
    }
    return polyLoad;
  };

  for (const { name: col, market } of COLLECTIONS) {
    const snap = await db.collection(col).where('date', '==', date).get();
    for (const docSnap of snap.docs) {
      const pick = { _id: docSnap.id, ...docSnap.data() };
      if (pick.status === 'COMPLETED') continue;
      const ct = commenceMs(pick.commenceTime);
      const sides = pick.sides || {};

      for (const [sideKey, sd] of Object.entries(sides)) {
        stats.examined++;
        if (!isStakedLockedSide(sd)) continue;
        if (sd.lockAlertSentAt || sd.lockAlertMessageId) {
          stats.skipped_already++;
          continue;
        }
        if (ct == null) {
          stats.skipped_no_commence++;
          logger.warn(`LOCKED ${col}/${pick._id} ${sideKey} has no commenceTime`);
          continue;
        }
        if (now < ct - T_MINUS_15_MIN_MS) {
          stats.skipped_not_frozen++;
          continue;
        }
        if (now > ct + GRACE_AFTER_COMMENCE_MS) {
          stats.skipped_started++;
          continue;
        }
        const claimed = await claimLockAlert(db, col, pick._id, sideKey, now);
        if (!claimed) {
          stats.skipped_claimed++;
          continue;
        }
        stats.claimed++;

        const { formatLockAlertPickText, planLockAlertSeal, sideBoardProb } = await shopApi();
        const gameStarted = now >= ct;
        const history = gameStarted ? null : await board();
        const polyJson = gameStarted ? null : await poly();
        const game = polyJson?.[pick.sport]?.[pick.gameKey] || null;
        let ticket = planLockAlertSeal({
          sd,
          pinnGame: pinnGameFor(history, pick.sport, pick.gameKey),
          marketType: market,
          side: sideKey,
          pickDate: pick.date || date,
          gameStarted,
          sport: pick.sport,
          boardProb: gameStarted ? null : sideBoardProb(game, sideKey),
        });
        if (ticket.write) {
          try {
            ticket = await commitLockAlertShop(db, col, pick._id, sideKey, ticket, now);
            if (ticket.write) stats.shopped = (stats.shopped || 0) + 1;
          } catch (shopErr) {
            logger.error(`shop write failed ${col}/${pick._id} ${sideKey}: ${shopErr.message || shopErr}`);
            ticket = planLockAlertSeal({ sd, gameStarted: true });
          }
        }
        const team = ticket.team
          || sd.lock?.team
          || sd.peak?.team
          || (sideKey === 'away' ? pick.away : sideKey === 'home' ? pick.home : sideKey);
        const pickText = formatLockAlertPickText({
          market,
          sideKey,
          line: ticket.line,
          team,
          away: pick.away,
          home: pick.home,
        });
        logger.info(`lock line ${col}/${pick._id} ${sideKey} ${ticket.reason} ${pickText}`);
        const units = sideStakeUnits(sd);
        const tier = typeof sd.v8_hcStakeTier === 'string' ? sd.v8_hcStakeTier : '';
        const edge = sideLockAlertEdge(sd);
        const stamp = (messageId) => db.collection(col).doc(pick._id).set({
          sides: {
            [sideKey]: {
              lockAlertSentAt: now,
              lockAlertMessageId: messageId,
              lockAlertEdge: Number.isFinite(edge) ? edge : null,
              lockAlertClaimAt: admin.firestore.FieldValue.delete(),
              lockAlertSource: 'cloud_scheduler',
            },
          },
          lastAction: 'lock_alert_sent',
        }, { merge: true });
        // SharpFlow app (sharpflowhq.com subscribers): started alongside the
        // older app's send. Never throws, so it cannot block or change it.
        const sfUnitsFull = formatUnits(scaleUnits(units, 'full'));
        const sfUnitsCons = formatUnits(scaleUnits(units, 'conservative'));
        const sharpflowSend = sendSharpflowAlerts({
          col,
          docId: pick._id,
          sideKey,
          date,
          pickText,
          edge,
          full: {
            tierText: [tier || null, sfUnitsFull].filter(Boolean).join(' · '),
            unitsText: sfUnitsFull,
          },
          conservative: {
            tierText: [tier || null, sfUnitsCons].filter(Boolean).join(' · '),
            unitsText: sfUnitsCons,
          },
        }).then((r) => { if (r && (r.full || r.conservative)) stats.sharpflow_sent = (stats.sharpflow_sent || 0) + 1; })
          .catch((e) => logger.error(`SharpFlow send crashed: ${e.message || e}`));
        try {
          const unitsText = formatUnits(scaleUnits(units, 'full'));
          const tierText = [tier || null, unitsText].filter(Boolean).join(' · ');
          const fullResult = await sendOneSignal({
            pickText,
            tierText,
            unitsText,
            edge,
            idempotencyKey: lockAlertIdempotencyKey(col, pick._id, sideKey, date, 'full'),
            topic: lockAlertTopic(pick._id, sideKey, 'full'),
            scale: 'full',
          });
          if (!fullAudienceReached(fullResult)) {
            throw new Error(`OneSignal returned no notification id (recipients=${fullResult?.recipients ?? 0})`);
          }
          await stamp(fullResult.id);
          stats.sent++;
          logger.info(`sent full ${col}/${pick._id} ${sideKey} message=${fullResult.id} recipients=${fullResult.recipients ?? '?'}`);

          try {
            const consUnits = formatUnits(scaleUnits(units, 'conservative'));
            const consTier = [tier || null, consUnits].filter(Boolean).join(' · ');
            const consResult = await sendOneSignal({
              pickText,
              tierText: consTier,
              unitsText: consUnits,
              edge,
              idempotencyKey: lockAlertIdempotencyKey(col, pick._id, sideKey, date, 'conservative'),
              topic: lockAlertTopic(pick._id, sideKey, 'conservative'),
              scale: 'conservative',
            });
            logger.info(`sent conservative ${col}/${pick._id} ${sideKey} message=${consResult?.id} recipients=${consResult?.recipients ?? '?'}`);
          } catch (scaleErr) {
            const msg = String(scaleErr.message || scaleErr);
            if (msg.includes('not subscribed')) {
              logger.info(`no conservative subscribers ${col}/${pick._id} ${sideKey}`);
            } else {
              logger.error(`conservative failed after full was stamped ${col}/${pick._id} ${sideKey}: ${msg}`);
            }
          }
          await new Promise((r) => setTimeout(r, LOCK_GAP_MS));
        } catch (err) {
          stats.errors++;
          logger.error(`send failed ${col}/${pick._id} ${sideKey}: ${err.message || err}`);
          try {
            await releaseLockAlertClaim(db, col, pick._id, sideKey);
          } catch (releaseErr) {
            logger.error(`claim release failed: ${releaseErr.message || releaseErr}`);
          }
        } finally {
          await sharpflowSend;
        }
      }
    }
  }

  await writeHeartbeat(db, { ...stats, lastRunAt: now, lastRunIso: new Date(now).toISOString() });
  return stats;
}

exports.sendLockAlerts = onSchedule(
  {
    schedule: 'every 2 minutes',
    timeZone: 'America/New_York',
    memory: '512MiB',
    timeoutSeconds: 300,
    maxInstances: 1,
    secrets: [SHARPFLOW_REST_API_KEY],
  },
  async () => {
    logger.info('sendLockAlerts scheduler tick');
    const stats = await runLockAlerts();
    logger.info('sendLockAlerts done', stats);
    return stats;
  },
);

exports.triggerLockAlerts = onRequest({ secrets: [SHARPFLOW_REST_API_KEY] }, async (req, res) => {
  const token = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
    || String(req.query.key || '').trim();
  if (!restKey() || token !== restKey()) {
    res.status(401).json({ ok: false, error: 'unauthorized' });
    return;
  }
  try {
    const stats = await runLockAlerts({ forceWindow: true });
    res.status(200).json({ ok: true, stats });
  } catch (err) {
    logger.error(err);
    res.status(500).json({ ok: false, error: String(err.message || err) });
  }
});
