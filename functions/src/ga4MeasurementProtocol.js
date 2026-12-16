/**
 * GA4 Measurement Protocol helper for server-side purchase / trial events.
 *
 * Dale must create a Measurement Protocol API secret in GA Admin:
 *   Admin → Data streams → NHL Savant (G-CD4CG06J6B) → Measurement Protocol API secrets
 * Then store it as a Firebase Functions secret named GA4_MP_API_SECRET:
 *   firebase functions:secrets:set GA4_MP_API_SECRET
 * Redeploy the Stripe webhook after setting the secret.
 *
 * When the secret is missing or empty, every call no-ops (safe for local/dev).
 * Never send email, uid, or other PII in event params.
 */

const { defineSecret } = require('firebase-functions/params');

const GA4_MP_API_SECRET = defineSecret('GA4_MP_API_SECRET');
const GA4_MEASUREMENT_ID = process.env.GA4_MEASUREMENT_ID || 'G-CD4CG06J6B';

function readApiSecret() {
  try {
    return String(GA4_MP_API_SECRET.value() || '').trim();
  } catch {
    return '';
  }
}

/** True when amount_paid is a real charge (trials and $0 invoices are skipped). */
function shouldSendPurchase(invoice) {
  const paid = Number(invoice?.amount_paid || 0);
  return Number.isFinite(paid) && paid > 0 && !!invoice?.id;
}

function buildPurchasePayload({ clientId, invoice, tier }) {
  const value = Number(invoice.amount_paid) / 100;
  const currency = String(invoice.currency || 'usd').toUpperCase();
  const plan = String(tier || 'unknown');
  return {
    client_id: String(clientId || '555.555'),
    events: [
      {
        name: 'purchase',
        params: {
          transaction_id: String(invoice.id),
          value,
          currency,
          items: [
            {
              item_id: plan,
              item_name: plan,
              item_category: 'subscription',
              price: value,
              quantity: 1,
            },
          ],
        },
      },
    ],
  };
}

function buildTrialStartPayload({ clientId, sessionId, tier }) {
  return {
    client_id: String(clientId || '555.555'),
    events: [
      {
        name: 'trial_start',
        params: {
          transaction_id: String(sessionId || ''),
          items: [
            {
              item_id: String(tier || 'unknown'),
              item_name: String(tier || 'unknown'),
              item_category: 'subscription',
              quantity: 1,
            },
          ],
        },
      },
    ],
  };
}

/**
 * POST one GA4 MP payload. No-ops when the API secret is unset.
 * @returns {Promise<{ ok: boolean, skipped?: boolean, status?: number }>}
 */
async function sendGa4Mp(payload, { fetchImpl = fetch } = {}) {
  const apiSecret = readApiSecret();
  if (!apiSecret) {
    console.log('[GA4 MP] skipped — GA4_MP_API_SECRET not set');
    return { ok: true, skipped: true };
  }
  if (!payload?.client_id || !payload?.events?.length) {
    console.warn('[GA4 MP] skipped — empty payload');
    return { ok: true, skipped: true };
  }

  const url =
    `https://www.google-analytics.com/mp/collect` +
    `?measurement_id=${encodeURIComponent(GA4_MEASUREMENT_ID)}` +
    `&api_secret=${encodeURIComponent(apiSecret)}`;

  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      console.warn(`[GA4 MP] HTTP ${res.status}: ${text.slice(0, 200)}`);
      return { ok: false, status: res.status };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    console.warn('[GA4 MP] send failed (non-fatal):', err.message || err);
    return { ok: false };
  }
}

/** Firestore's "document already exists" from create(). */
function alreadyExists(err) {
  return err?.code === 6 || err?.code === 'already-exists' || /already exists/i.test(String(err?.message || ''));
}

/**
 * Send once per eventId. The ga4Sent/{eventId} document is created before
 * the send, and create() fails if it is already there, so two deliveries of
 * the same bill arriving at the same moment cannot both send. If the send
 * fails the claim is removed so a later retry can try again.
 * Admin SDK bypasses Firestore rules.
 */
async function sendGa4Once(db, eventId, payload, opts) {
  if (!eventId) return { ok: true, skipped: true };
  // Nothing to send without the secret: do not leave a claim behind.
  if (!readApiSecret()) return sendGa4Mp(payload, opts);

  const ref = db.collection('ga4Sent').doc(String(eventId));
  let claimed = false;
  try {
    await ref.create({
      at: new Date().toISOString(),
      event: payload?.events?.[0]?.name || null,
      measurementId: GA4_MEASUREMENT_ID,
    });
    claimed = true;
  } catch (err) {
    if (alreadyExists(err)) {
      console.log(`[GA4 MP] already sent ${eventId}`);
      return { ok: true, skipped: true, duplicate: true };
    }
    console.warn('[GA4 MP] idempotency write failed:', err.message || err);
  }

  const result = await sendGa4Mp(payload, opts);
  if (claimed && (result.skipped || !result.ok)) {
    try {
      await ref.delete();
    } catch (err) {
      console.warn('[GA4 MP] could not release claim:', err.message || err);
    }
  }
  return result;
}

module.exports = {
  GA4_MP_API_SECRET,
  GA4_MEASUREMENT_ID,
  shouldSendPurchase,
  buildPurchasePayload,
  buildTrialStartPayload,
  sendGa4Mp,
  sendGa4Once,
  readApiSecret,
};
