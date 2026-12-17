'use strict';

/**
 * Sharp Ladder nightly check. Runs the sweep once a night.
 *
 * Does nothing while the ladder switch (ladder_config/program) is off.
 * To run it by hand, run its Cloud Scheduler job.
 *
 * The Stripe key comes from Secret Manager (LADDER_STRIPE_KEY), which must
 * exist before this function is deployed.
 */

const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');
const Stripe = require('stripe');
const { sweep } = require('./sharpLadderSweep');
const { settle } = require('./sharpLadderReferrals');

const LADDER_STRIPE_KEY = defineSecret('LADDER_STRIPE_KEY');

exports.ladderNightly = onSchedule({
  schedule: '30 4 * * *',
  timeZone: 'America/New_York',
  secrets: [LADDER_STRIPE_KEY],
  timeoutSeconds: 540,
  memory: '512MiB',
  retryCount: 0,
}, async () => {
  const db = admin.firestore();
  const stripe = new Stripe(LADDER_STRIPE_KEY.value());
  const totals = await sweep({ db, stripe });
  console.log('[ladder] nightly check', JSON.stringify(totals));
  // Friends: invites whose wait is over. Does nothing unless friends are switched on.
  const friends = await settle({ db, stripe });
  if (friends.open) console.log('[ladder] nightly friends', JSON.stringify(friends));
});
