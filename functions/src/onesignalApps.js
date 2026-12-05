/**
 * The two OneSignal web apps.
 *
 * OneSignal binds each web app to one site address, so we run two:
 *   - "NHL Savant App": locked to https://nhlsavant.com (older subscribers)
 *   - "SharpFlow":      https://sharpflowhq.com (new subscribers)
 *
 * The older app is configured exactly as before (env vars). The SharpFlow
 * REST key is a Firebase secret. If it is missing or empty every caller skips
 * the SharpFlow app and the older app keeps working.
 */

const { defineSecret } = require('firebase-functions/params');

const SHARPFLOW_REST_API_KEY = defineSecret('ONESIGNAL_SHARPFLOW_REST_API_KEY');

const LEGACY_APP_ID = process.env.ONESIGNAL_APP_ID || 'd8fcb504-8d29-4354-a9e4-8b612d3eafeb';
// App ids are public (they ship in index.html), so this one is not a secret.
const SHARPFLOW_APP_ID = process.env.ONESIGNAL_SHARPFLOW_APP_ID || 'baa0a48e-3eab-42fb-b708-9c5f3d58fa0d';

function sharpflowRestKey() {
  try {
    return String(SHARPFLOW_REST_API_KEY.value() || '').trim();
  } catch (err) {
    return '';
  }
}

module.exports = {
  SHARPFLOW_REST_API_KEY,
  LEGACY_APP_ID,
  SHARPFLOW_APP_ID,
  sharpflowRestKey,
};
