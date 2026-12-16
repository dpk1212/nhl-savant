'use strict';

/**
 * Sharp Flow finance collector. Its own function group, separate from the sports functions.
 *
 *   finCollect  every minute       new trades (four reads a minute) and one price snapshot
 *   finSweep    every ten minutes  market list, results, and a re-read that catches anything missed
 *
 * Both only read public Polymarket and Coinbase endpoints and only write the fin_ collections.
 */
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');
const { request } = require('./src/http');
const { runCollect, runSweep } = require('./src/collector');
const { FirestoreStore } = require('./src/store/firestore');

admin.initializeApp();

const store = () => new FirestoreStore({ db: admin.firestore(), FieldValue: admin.firestore.FieldValue });
const log = (...parts) => logger.info(parts.join(' '));

// One copy at a time, on a small slice of a processor. A missed minute is picked up by the next run.
const shared = { cpu: 'gcf_gen1', maxInstances: 1, concurrency: 1, retryCount: 0 };

exports.finCollect = onSchedule({ ...shared, schedule: 'every 1 minutes', memory: '256MiB', timeoutSeconds: 110 }, async () => {
  const stats = await runCollect({ store: store(), http: request, log });
  logger.info('finCollect', stats);
});

exports.finSweep = onSchedule({ ...shared, schedule: 'every 10 minutes', memory: '512MiB', timeoutSeconds: 300 }, async () => {
  const stats = await runSweep({ store: store(), http: request, log });
  logger.info('finSweep', stats);
});
