'use strict';

/**
 * Sharp Ladder, friends: a signed-in visitor who arrived with a member's
 * invite code tells us so, before they subscribe.
 *
 * It only ever writes one small document (ladder_referrals/{their uid}) and
 * does nothing while friends are switched off. It is not part of checkout:
 * if it fails, signing up and paying work exactly as before.
 *
 * Frontend usage:
 *   await httpsCallable(functions, 'claimLadderReferral')({ code: 'ABCD2345' });
 *   -> { ok: true } or { ok: false, reason }
 */

const functions = require('firebase-functions');
const admin = require('firebase-admin');
const { claim } = require('./sharpLadderReferrals');

exports.claimLadderReferral = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be signed in');
  }
  const code = typeof data?.code === 'string' ? data.code.trim().toUpperCase().slice(0, 16) : '';
  try {
    return await claim({ db: admin.firestore(), uid: context.auth.uid, code });
  } catch (err) {
    console.error(`[ladder] invite claim failed: ${String(err?.message || err).slice(0, 200)}`);
    return { ok: false, reason: 'error' };
  }
});
