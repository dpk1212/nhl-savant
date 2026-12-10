/**
 * GA4 Measurement Protocol payload helpers (functions).
 * Usage: node tests/testGa4MeasurementProtocol.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  shouldSendPurchase,
  buildPurchasePayload,
  buildTrialStartPayload,
  sendGa4Mp,
} = require('../functions/src/ga4MeasurementProtocol.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.equal(a, b, m); n++; };

ok(!shouldSendPurchase({ id: 'in_1', amount_paid: 0 }), 'trial $0 invoice skipped');
ok(!shouldSendPurchase({ amount_paid: 799 }), 'missing id skipped');
ok(shouldSendPurchase({ id: 'in_1', amount_paid: 799 }), 'paid invoice sends');

const purchase = buildPurchasePayload({
  clientId: '123.456',
  invoice: { id: 'in_abc', amount_paid: 2599, currency: 'usd' },
  tier: 'elite',
});
eq(purchase.client_id, '123.456', 'client_id');
eq(purchase.events[0].name, 'purchase', 'event name');
eq(purchase.events[0].params.transaction_id, 'in_abc', 'transaction_id');
eq(purchase.events[0].params.value, 25.99, 'value dollars');
eq(purchase.events[0].params.currency, 'USD', 'currency');
eq(purchase.events[0].params.items[0].item_id, 'elite', 'plan item');

const trial = buildTrialStartPayload({ clientId: '1.2', sessionId: 'cs_x', tier: 'scout' });
eq(trial.events[0].name, 'trial_start', 'trial event');
eq(trial.events[0].params.transaction_id, 'cs_x', 'session as transaction_id');

// Secret absent → no-op (defineSecret throws / empty in this process)
const skipped = await sendGa4Mp(purchase);
ok(skipped.skipped === true || skipped.ok === true, 'missing secret no-ops safely');

console.log(`testGa4MeasurementProtocol: ${n} assertions ok`);
