/**
 * Server-side OneSignal tag sync for subscription entitlement.
 *
 * Keeps tag paid honest when users cancel and never reopen the app.
 * Uses REST API: PATCH /apps/{app_id}/users/by/external_id/{uid}
 *
 * Only writes the single tag `paid` — org plan hits entitlements-tag-limit
 * if we send tier/email/lock_alerts extras.
 *
 * Values:
 *   all | edge11 | false  (legacy true treated as all)
 * When marking paid, preserve edge11/all; migrate true → all; default all.
 * When marking free, always false.
 *
 * Env: ONESIGNAL_APP_ID, ONESIGNAL_REST_API_KEY
 *
 * Two OneSignal apps exist (see onesignalApps.js). The older app is synced
 * exactly as before and its result is what callers get back. The SharpFlow app
 * is then synced best-effort with the secret ONESIGNAL_SHARPFLOW_REST_API_KEY;
 * if that is empty it is skipped with a warning.
 */

const { SHARPFLOW_APP_ID, sharpflowRestKey } = require('./onesignalApps');

const APP_ID = process.env.ONESIGNAL_APP_ID || 'd8fcb504-8d29-4354-a9e4-8b612d3eafeb';
const REST_KEY = process.env.ONESIGNAL_REST_API_KEY || '';

function paidTagForEntitlement(current) {
  if (current === 'edge11_c') return 'edge11_c';
  if (current === 'edge11') return 'edge11';
  if (current === 'all_c') return 'all_c';
  if (current === 'all' || current === 'true') return 'all';
  return 'all';
}

async function fetchPaidTag(externalId, appId = APP_ID, restKey = REST_KEY) {
  const url = `https://api.onesignal.com/apps/${appId}/users/by/external_id/${encodeURIComponent(externalId)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Key ${restKey}` },
  });
  if (res.status === 404) return { exists: false, paid: null };
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GET ${res.status}: ${text}`);
  }
  const json = await res.json().catch(() => ({}));
  const paid = json?.properties?.tags?.paid ?? json?.tags?.paid ?? null;
  return { exists: true, paid };
}

/**
 * @param {string} externalId Firebase uid
 * @param {{ paid: boolean, tier?: string, status?: string }} opts
 */
async function syncOneApp(externalId, opts, { appId, restKey, label }) {
  if (!externalId) return { ok: false, reason: 'no_uid' };
  if (!restKey) {
    console.warn(`[OneSignal] ${label} REST API key not set — skip tag sync`);
    return { ok: false, reason: 'no_key' };
  }

  let paidValue = 'false';
  if (opts.paid) {
    try {
      const current = await fetchPaidTag(externalId, appId, restKey);
      paidValue = paidTagForEntitlement(current.paid);
    } catch (err) {
      console.warn('[OneSignal] could not read current tag — skip write (do not default all):', err.message || err);
      return { ok: false, reason: 'get_tag_failed' };
    }
  }

  const tags = { paid: paidValue };

  const url = `https://api.onesignal.com/apps/${appId}/users/by/external_id/${encodeURIComponent(externalId)}`;
  try {
    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${restKey}`,
      },
      body: JSON.stringify({ properties: { tags } }),
    });
    if (res.status === 404) {
      console.log(`[OneSignal] ${label}: no user for external_id=${externalId} (404)`);
      return { ok: true, reason: 'no_onesignal_user' };
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      console.error(`[OneSignal] ${label} tag sync failed ${res.status}: ${text}`);
      return { ok: false, reason: `http_${res.status}` };
    }
    console.log(`[OneSignal] ${label} tags synced for ${externalId}: paid=${tags.paid}`);
    return { ok: true, paid: tags.paid };
  } catch (err) {
    console.error(`[OneSignal] ${label} tag sync error:`, err.message || err);
    return { ok: false, reason: 'network' };
  }
}

async function syncOnesignalPaidTags(externalId, opts) {
  // Older app first, unchanged. This is the result callers see.
  const legacy = await syncOneApp(externalId, opts, { appId: APP_ID, restKey: REST_KEY, label: 'nhlsavant app' });
  try {
    await syncOneApp(externalId, opts, {
      appId: SHARPFLOW_APP_ID,
      restKey: sharpflowRestKey(),
      label: 'SharpFlow app',
    });
  } catch (err) {
    console.warn('[OneSignal] SharpFlow app tag sync failed (non-fatal):', err.message || err);
  }
  return legacy;
}

module.exports = { syncOnesignalPaidTags };
