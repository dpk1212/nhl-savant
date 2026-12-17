/**
 * Stripe webhook: the events the live endpoint really sends, in both event formats.
 * Runs the real handler against stand-ins for Stripe, Firestore, OneSignal and GA4.
 * Usage: node tests/testStripeWebhookEvents.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

// ── Pure helpers ────────────────────────────────────────────────────────
const shape = require('../functions/src/stripeEventShape.js');
eq(shape.invoiceSubscriptionId({ subscription: 'sub_old' }), 'sub_old', 'old format: subscription on the bill');
eq(shape.invoiceSubscriptionId({ subscription: { id: 'sub_obj' } }), 'sub_obj', 'old format: expanded subscription');
eq(shape.invoiceSubscriptionId({ parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_new' } } }), 'sub_new', 'new format: subscription under parent');
eq(shape.invoiceSubscriptionId({ lines: { data: [{ parent: { subscription_item_details: { subscription: 'sub_line' } } }] } }), 'sub_line', 'new format: subscription on the line');
eq(shape.invoiceSubscriptionId({ lines: { data: [{ subscription: 'sub_oldline' }] } }), 'sub_oldline', 'old format: subscription on the line');
eq(shape.invoiceSubscriptionId({ id: 'in_oneoff', parent: null }), null, 'a one-off bill has no subscription');
eq(shape.invoiceSubscriptionId(null), null, 'no bill');
eq(shape.subscriptionPeriodEnd({ current_period_end: 1800000000 }), 1800000000, 'old format: period end on the subscription');
eq(shape.subscriptionPeriodEnd({ items: { data: [{ current_period_end: 1800000500 }] } }), 1800000500, 'new format: period end on the item');
eq(shape.subscriptionPeriodEnd({ current_period_end: 1800000000, items: { data: [{ current_period_end: 5 }] } }), 1800000000, 'the top-level value wins when present');
eq(shape.subscriptionPeriodEnd({ items: { data: [] } }), null, 'no period end');
eq(['active', 'trialing', 'past_due', 'canceled', 'unpaid', 'incomplete', 'paused', undefined].map((status) => shape.subscriptionGivesAccess({ status })), [true, true, false, false, false, false, false, false], 'only active and trialing give access');

// ── Stand-ins ───────────────────────────────────────────────────────────
const state = { users: {}, subs: {}, updates: [], purchases: [], tags: [], ladder: [], ladderResults: [], away: [], awayResults: [], friends: [], friendResults: [], failUpdates: false, earlierBills: [], billLists: [], failBillList: false };
const logged = [];

function userDoc(id) {
  return {
    id,
    data: () => state.users[id],
    ref: {
      update: async (fields) => {
        if (state.failUpdates) throw new Error('database unavailable');
        state.updates.push({ id, fields }); Object.assign(state.users[id], fields);
      },
    },
  };
}
const db = {
  collection: () => ({
    where: (field, op, value) => ({
      limit: () => ({
        get: async () => {
          const ids = Object.keys(state.users).filter((id) => state.users[id][field] === value);
          return { empty: ids.length === 0, docs: ids.slice(0, 1).map(userDoc) };
        },
      }),
    }),
    doc: (id) => ({
      set: async (fields) => { state.users[id] = { ...(state.users[id] || {}), ...fields }; state.updates.push({ id, fields }); },
      get: async () => ({ exists: !!state.users[id], data: () => state.users[id] }),
    }),
  }),
};
const firestore = () => db;
firestore.FieldValue = { serverTimestamp: () => 'now' };
firestore.Timestamp = { fromMillis: (ms) => ({ ms }) };

class StripeStandIn {
  constructor() {
    this.webhooks = { constructEvent: (raw) => JSON.parse(raw) };
    this.subscriptions = {
      retrieve: async (id) => {
        if (!state.subs[id]) throw new Error(`No such subscription: ${id}`);
        return state.subs[id];
      },
    };
    this.products = { retrieve: async () => ({ name: 'Elite', metadata: { tier: 'elite' } }) };
    // The subscription's paid bills, as the first-payment check asks for them.
    this.invoices = {
      list: (params) => {
        state.billLists.push(params);
        if (state.failBillList) throw new Error('Stripe unavailable');
        const rows = state.earlierBills;
        return { async* [Symbol.asyncIterator]() { yield* rows; } };
      },
    };
  }
}

const realLadder = require('../functions/src/sharpLadderSync.js');
const realFriends = require('../functions/src/sharpLadderReferrals.js');
const realGa4 = { shouldSendPurchase: (inv) => Number(inv?.amount_paid || 0) > 0 && !!inv?.id };
const standIns = {
  'firebase-functions/params': { defineSecret: () => ({ value: () => 'stand-in-ga-secret' }) },
  'firebase-functions': {
    config: () => ({}),
    runWith: () => ({ https: { onRequest: (fn) => fn } }),
  },
  'firebase-admin': { firestore },
  stripe: StripeStandIn,
  './onesignalTags': { syncOnesignalPaidTags: async (uid, tags) => { state.tags.push({ uid, ...tags }); } },
  './onesignalApps': { SHARPFLOW_REST_API_KEY: {} },
  './sharpLadderSync': {
    // Records the call, then runs the real thing. With no ladder_config
    // document it must come back 'off' having read and written nothing else.
    syncMemberSafely: async (args) => {
      const { uid, subscriptionId, invoiceId = null } = args;
      state.ladder.push({ uid, subscriptionId, invoiceId, full: args.full === true, wired: !!args.db && !!args.stripe });
      const result = await realLadder.syncMemberSafely(args);
      state.ladderResults.push(result);
      return result;
    },
    // The same for a subscription that has ended.
    markAwaySafely: async (args) => {
      state.away.push({ uid: args.uid, subscriptionId: args.subscriptionId, wired: !!args.db });
      const result = await realLadder.markAwaySafely(args);
      state.awayResults.push(result);
      return result;
    },
  },
  './sharpLadderReferrals': {
    // Friends: records the call, then runs the real thing. With no
    // ladder_config document it must come back having done nothing.
    noteFriendPaymentSafely: async (args) => {
      state.friends.push({ uid: args.uid, subscriptionId: args.subscriptionId, wired: !!args.db && !!args.stripe });
      const result = await realFriends.noteFriendPaymentSafely(args);
      state.friendResults.push(result);
      return result;
    },
  },
  './ga4MeasurementProtocol': {
    GA4_MP_API_SECRET: {},
    shouldSendPurchase: realGa4.shouldSendPurchase,
    // The real first-payment check (loaded further down, used only when a bill arrives).
    isFirstPayment: (...args) => ga4.isFirstPayment(...args),
    buildPurchasePayload: ({ clientId, invoice, tier, renewal }) => ({ event: renewal ? 'renewal' : 'purchase', clientId, invoiceId: invoice.id, cents: invoice.amount_paid, tier }),
    buildTrialStartPayload: (x) => x,
    sendGa4Once: async (_db, key, payload) => {
      if (state.purchases.some((p) => p.key === key)) return { ok: true, skipped: true, duplicate: true };
      state.purchases.push({ key, payload });
      return { ok: true };
    },
  },
};
const realLoad = Module._load;
Module._load = function load(request, ...rest) {
  if (Object.prototype.hasOwnProperty.call(standIns, request)) return standIns[request];
  return realLoad.call(this, request, ...rest);
};
process.env.STRIPE_SECRET_KEY = 'stand-in-key';
process.env.STRIPE_WEBHOOK_SECRET = 'stand-in-secret';

const realLog = { log: console.log, warn: console.warn, error: console.error };
const capture = (...args) => { logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')); };
console.log = capture; console.warn = capture; console.error = capture;

// The real purchase-event sender, loaded before its stand-in is asked for by the webhook.
const ga4 = require('../functions/src/ga4MeasurementProtocol.js');
const { handleStripeWebhook } = require('../functions/src/stripeWebhook.js');

async function send(type, object) {
  const res = { code: 200, body: null, status(c) { this.code = c; return this; }, send(b) { this.body = b; return this; }, json(b) { this.body = b; return this; } };
  await handleStripeWebhook({ headers: { 'stripe-signature': 'sig' }, rawBody: JSON.stringify({ type, data: { object } }) }, res);
  return res;
}
function reset(users, subs) {
  state.users = users; state.subs = subs; state.updates = []; state.purchases = []; state.tags = []; state.ladder = []; state.ladderResults = []; state.away = []; state.awayResults = []; state.friends = []; state.friendResults = []; state.failUpdates = false;
  state.earlierBills = []; state.billLists = []; state.failBillList = false;
}

// A stand-in for the ga4Sent collection, with Firestore's create-if-absent behaviour.
function sentStore() {
  const docs = new Map();
  return {
    docs,
    collection: () => ({
      doc: (id) => ({
        create: async (data) => {
          if (docs.has(id)) throw Object.assign(new Error('6 ALREADY_EXISTS: Document already exists'), { code: 6 });
          docs.set(id, data);
        },
        get: async () => ({ exists: docs.has(id) }),
        set: async (data) => { docs.set(id, data); },
        delete: async () => { docs.delete(id); },
      }),
    }),
  };
}
const slowFetch = (calls, okAfter = 0) => async () => {
  calls.push(1);
  await new Promise((r) => setTimeout(r, 5));
  return calls.length > okAfter ? { ok: true, status: 204 } : { ok: false, status: 500, text: async () => 'down' };
};
const payloadFor = (id) => ga4.buildPurchasePayload({ clientId: '1.2', invoice: { id, amount_paid: 2599, currency: 'usd' }, tier: 'elite' });

const FUTURE = Math.floor(Date.now() / 1000) + 20 * 86400;
const sub = (status, extra = {}) => ({ id: 'sub_1', customer: 'cus_1', status, metadata: { tier: 'elite', ga_client_id: '11.22' }, items: { data: [{ price: { id: 'price_m', product: 'prod_m', recurring: { interval: 'month' } }, current_period_end: FUTURE }] }, ...extra });
const member = (extra = {}) => ({ u1: { stripeCustomerId: 'cus_1', tier: 'elite', status: 'active', isActive: true, ...extra } });
const newBill = (extra = {}) => ({ id: 'in_1', customer: 'cus_1', amount_paid: 2599, currency: 'usd', parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1' } }, ...extra });
const oldBill = (extra = {}) => ({ id: 'in_1', customer: 'cus_1', amount_paid: 2599, currency: 'usd', subscription: 'sub_1', ...extra });

try {
  // 1. The event the live endpoint sends: invoice.paid in the new format.
  reset(member({ status: 'past_due' }), { sub_1: sub('active') });
  let res = await send('invoice.paid', newBill());
  eq(res.code, 200, 'invoice.paid is answered');
  eq(state.updates.map((u) => [u.id, u.fields.status, u.fields.isActive]), [['u1', 'active', true]], 'invoice.paid: a late payer is set back to active');
  eq(state.purchases, [{ key: 'purchase_in_1', payload: { event: 'purchase', clientId: '11.22', invoiceId: 'in_1', cents: 2599, tier: 'elite' } }], 'invoice.paid: one purchase is recorded, with the tier and client id from the subscription');
  eq(state.tags, [{ uid: 'u1', paid: true, tier: 'elite', status: 'active' }], 'invoice.paid: push tags follow');

  // 2. The same bill arriving under the other event name does not record a second purchase.
  res = await send('invoice.payment_succeeded', oldBill());
  eq([res.code, state.purchases.length], [200, 1], 'both event names for one bill: one purchase');

  // 3. The old event name and old format still work on their own.
  reset(member(), { sub_1: sub('active') });
  await send('invoice.payment_succeeded', oldBill());
  eq([state.updates.length, state.purchases.length, state.purchases[0].payload.tier], [1, 1, 'elite'], 'invoice.payment_succeeded, old format: handled as before');

  // 4. A $0 trial bill is "paid" but the member stays in trial and nothing is recorded as a purchase.
  reset(member({ status: 'trialing', isTrial: true }), { sub_1: sub('trialing') });
  await send('invoice.paid', newBill({ amount_paid: 0 }));
  eq(state.updates.map((u) => u.fields.status), ['trialing'], 'trial bill: status stays trialing');
  eq(state.users.u1.isTrial, true, 'trial bill: still marked as a trial');
  eq(state.purchases, [], 'trial bill: no purchase');

  // 5. A bill paid on a subscription that has ended does not hand access back.
  reset(member({ tier: 'free', status: 'canceled', isActive: false }), { sub_1: sub('canceled') });
  await send('invoice.paid', newBill());
  eq(state.updates, [], 'ended subscription: the member record is not touched');
  eq(state.users.u1.isActive, false, 'ended subscription: no access');
  eq(state.purchases.length, 1, 'ended subscription: the money is still recorded as a purchase');

  // 6. Past due and unpaid subscriptions are left alone too.
  for (const status of ['past_due', 'unpaid', 'incomplete', 'paused']) {
    reset(member({ status }), { sub_1: sub(status) });
    await send('invoice.paid', newBill());
    eq(state.updates, [], `${status} subscription: the member record is not touched`);
  }

  // 7. Stripe cannot give us the subscription: no guess about access.
  reset(member({ status: 'past_due' }), {});
  res = await send('invoice.paid', newBill());
  eq([res.code, state.updates.length], [200, 0], 'subscription not loaded: access left as it was');
  eq(state.purchases[0].payload.tier, 'elite', 'subscription not loaded: purchase uses the tier on record');

  // 8. A one-off bill with no subscription.
  reset(member(), { sub_1: sub('active') });
  await send('invoice.paid', { id: 'in_2', customer: 'cus_1', amount_paid: 500, currency: 'usd', parent: null });
  eq([state.updates.length, state.purchases.length], [0, 1], 'one-off bill: no access change');

  // 9. A bill for a customer we do not know.
  reset(member(), { sub_1: sub('active') });
  res = await send('invoice.paid', newBill({ customer: 'cus_unknown' }));
  eq([res.code, state.updates.length, state.purchases.length], [200, 0, 0], 'unknown customer: nothing written');

  // 10. Subscription events in the new format keep the renewal date.
  reset(member(), {});
  await send('customer.subscription.updated', sub('active'));
  eq(state.users.u1.currentPeriodEnd, new Date(FUTURE * 1000).toISOString(), 'subscription.updated, new format: renewal date is kept');
  ok(state.users.u1.daysRemaining >= 19 && state.users.u1.daysRemaining <= 21, 'subscription.updated, new format: days remaining is right');
  eq([state.users.u1.status, state.users.u1.isActive, state.users.u1.tier], ['active', true, 'elite'], 'subscription.updated: status and tier as before');

  reset(member(), {});
  await send('customer.subscription.updated', { ...sub('active'), current_period_end: FUTURE, items: { data: [{ price: { id: 'price_m', product: 'prod_m' } }] } });
  eq(state.users.u1.currentPeriodEnd, new Date(FUTURE * 1000).toISOString(), 'subscription.updated, old format: renewal date is kept');

  reset(member({ status: 'trialing' }), {});
  await send('customer.subscription.created', sub('trialing', { trial_end: FUTURE }));
  eq([state.users.u1.currentPeriodEnd, state.users.u1.status, state.users.u1.isTrial], [new Date(FUTURE * 1000).toISOString(), 'trialing', true], 'subscription.created, new format: renewal date is kept');

  reset(member(), {});
  await send('customer.subscription.updated', sub('past_due'));
  eq([state.users.u1.status, state.users.u1.isActive, state.users.u1.tier], ['past_due', false, 'free'], 'subscription.updated to past due: unchanged behaviour');

  // 11. Other handlers are untouched.
  reset(member(), {});
  await send('customer.subscription.deleted', sub('canceled'));
  eq([state.users.u1.tier, state.users.u1.isActive, state.users.u1.status], ['free', false, 'canceled'], 'subscription.deleted: unchanged behaviour');
  reset(member(), {});
  await send('invoice.payment_failed', newBill());
  eq([state.users.u1.status, state.users.u1.isActive], ['past_due', true], 'payment failed: unchanged behaviour');
  reset(member(), {});
  res = await send('invoice.upcoming', newBill());
  eq([res.code, state.updates.length], [200, 0], 'an event we do not handle: answered, nothing written');

  // 12. A paid bill we could not process is answered 500 so Stripe sends it again.
  reset(member({ status: 'past_due' }), { sub_1: sub('active') });
  state.failUpdates = true;
  res = await send('invoice.paid', newBill());
  eq([res.code, state.updates.length, state.purchases.length], [500, 0, 0], 'database down on a paid bill: answered 500, nothing half-done');
  state.failUpdates = false;
  res = await send('invoice.paid', newBill());
  eq([res.code, state.users.u1.status, state.purchases.length], [200, 'active', 1], 'the retry goes through and records one purchase');

  // 13. The real purchase-event sender: once per bill, even when two deliveries land together.
  {
    let store = sentStore();
    let calls = [];
    const both = await Promise.all([
      ga4.sendGa4Once(store, 'purchase_in_9', payloadFor('in_9'), { fetchImpl: slowFetch(calls) }),
      ga4.sendGa4Once(store, 'purchase_in_9', payloadFor('in_9'), { fetchImpl: slowFetch(calls) }),
    ]);
    eq(calls.length, 1, 'two deliveries of one bill at the same moment: one purchase sent');
    eq(both.filter((r) => r.duplicate).length, 1, 'the other is told it is a duplicate');
    const later = await ga4.sendGa4Once(store, 'purchase_in_9', payloadFor('in_9'), { fetchImpl: slowFetch(calls) });
    eq([later.duplicate, calls.length], [true, 1], 'a later repeat sends nothing');
    await ga4.sendGa4Once(store, 'purchase_in_10', payloadFor('in_10'), { fetchImpl: slowFetch(calls) });
    eq(calls.length, 2, 'a different bill is sent');

    store = sentStore();
    calls = [];
    const failing = slowFetch(calls, 1);
    const failed = await ga4.sendGa4Once(store, 'purchase_in_11', payloadFor('in_11'), { fetchImpl: failing });
    eq([failed.ok, store.docs.size], [false, 0], 'a failed send leaves no claim behind');
    const retried = await ga4.sendGa4Once(store, 'purchase_in_11', payloadFor('in_11'), { fetchImpl: failing });
    eq([retried.ok, calls.length, store.docs.size], [true, 2, 1], 'so the retry sends it');
    eq((await ga4.sendGa4Once(store, '', payloadFor('in_12'), { fetchImpl: failing })).skipped, true, 'no event id: nothing sent');
  }

  // 15. The Sharp Ladder is told about paid bills and subscription changes, and nothing else.
  reset(member(), { sub_1: sub('active') });
  await send('invoice.paid', newBill());
  eq(state.ladder, [{ uid: 'u1', subscriptionId: 'sub_1', invoiceId: 'in_1', full: true, wired: true }], 'ladder: told about a paid bill, and to rebuild from all of them');
  eq(state.friends, [{ uid: 'u1', subscriptionId: 'sub_1', wired: true }], 'ladder friends: told about the paid bill too');
  eq(state.friendResults, [{ done: false }], 'ladder friends: switched off, so nothing was done');
  eq(state.ladderResults, [{ mode: 'off', done: false }], 'ladder: with no switch document it is off and does nothing');
  eq(state.updates.length, 1, 'ladder off: the only write is the member status');
  reset(member(), {});
  await send('customer.subscription.updated', sub('active'));
  eq(state.ladder, [{ uid: 'u1', subscriptionId: 'sub_1', invoiceId: null, full: true, wired: true }], 'ladder: told when an active subscription changes');
  for (const [type, object, users] of [
    ['customer.subscription.updated', sub('past_due'), member()],
    ['customer.subscription.updated', sub('trialing'), member()],
    ['customer.subscription.deleted', sub('canceled'), member()],
    ['customer.subscription.created', sub('active'), member()],
    ['invoice.payment_failed', newBill(), member()],
    ['invoice.paid', newBill({ customer: 'cus_unknown' }), member()],
    ['invoice.paid', { id: 'in_2', customer: 'cus_1', amount_paid: 500, currency: 'usd', parent: null }, member()],
  ]) {
    reset(users, { sub_1: sub('active') });
    await send(type, object);
    eq(state.ladder, [], `ladder: not called for ${type} (${object.status || object.customer || 'one-off'})`);
    eq(state.friends, [], `ladder friends: not called for ${type}`);
    // A subscription that ends is the one event that marks the member's ladder record away.
    eq(state.away.length, type === 'customer.subscription.deleted' ? 1 : 0, `ladder: ${type === 'customer.subscription.deleted' ? 'told the subscription ended' : 'not told anything ended'} for ${type}`);
  }
  reset(member(), { sub_1: sub('active') });
  await send('customer.subscription.deleted', sub('canceled'));
  eq(state.away, [{ uid: 'u1', subscriptionId: 'sub_1', wired: true }], 'ladder: told which member and which subscription ended');
  eq(state.awayResults, [{ marked: false }], 'ladder: with no switch document it is off and marks nothing');
  eq([state.users.u1.tier, state.users.u1.isActive], ['free', false], 'and the member is still moved to the free tier as before');

  // 16. GA counts two things: a member's first real payment is a `purchase`, every later one a `renewal`.
  {
    const T = 1800000000;
    const MONTH = 30 * 86400;
    const events = () => state.purchases.map((p) => [p.key, p.payload.event]);
    const paidBill = (id, created, cents = 2599) => ({ id, amount_paid: cents, created, status: 'paid' });

    reset(member(), { sub_1: sub('active') });
    await send('invoice.paid', newBill({ created: T, billing_reason: 'subscription_create' }));
    eq(events(), [['purchase_in_1', 'purchase']], 'first bill on a subscription: purchase');
    eq(state.billLists, [{ subscription: 'sub_1', status: 'paid', limit: 100 }], 'Stripe is asked for the paid bills on that subscription');

    reset(member(), { sub_1: sub('active') });
    state.earlierBills = [paidBill('in_2', T + MONTH), paidBill('in_1', T)];
    await send('invoice.paid', newBill({ id: 'in_2', created: T + MONTH, billing_reason: 'subscription_cycle' }));
    eq(events(), [['purchase_in_2', 'renewal']], 'second bill: renewal');
    res = await send('invoice.payment_succeeded', oldBill({ id: 'in_2', created: T + MONTH, billing_reason: 'subscription_cycle' }));
    eq([res.code, events()], [200, [['purchase_in_2', 'renewal']]], 'the same bill under the other event name is not counted again under either name');

    reset(member(), { sub_1: sub('active') });
    state.earlierBills = [paidBill('in_2', T + 7 * 86400), paidBill('in_trial', T, 0)];
    await send('invoice.paid', newBill({ id: 'in_2', created: T + 7 * 86400, billing_reason: 'subscription_cycle' }));
    eq(events(), [['purchase_in_2', 'purchase']], 'first real bill after a free trial: purchase, the $0 trial bill does not count');

    reset(member(), { sub_1: sub('active') });
    state.earlierBills = [paidBill('in_2', T + MONTH), paidBill('in_1', T)];
    await send('invoice.paid', newBill({ id: 'in_1', created: T, billing_reason: 'subscription_create' }));
    eq(events(), [['purchase_in_1', 'purchase']], 'bills arriving out of order: the first one is still the purchase');
    await send('invoice.paid', newBill({ id: 'in_2', created: T + MONTH, billing_reason: 'subscription_cycle' }));
    eq(events(), [['purchase_in_1', 'purchase'], ['purchase_in_2', 'renewal']], 'and the later one is the renewal');

    reset(member(), { sub_1: sub('active') });
    state.earlierBills = [paidBill('in_1', T)];
    await send('invoice.paid', newBill({ id: 'in_3', billing_reason: 'subscription_cycle' }));
    eq(events(), [['purchase_in_3', 'renewal']], 'a bill with no date on it: any other paid bill makes it a renewal');

    // Stripe cannot be asked: go by the bill's own type, and the payment is still handled.
    for (const [reason, want] of [['subscription_cycle', 'renewal'], ['subscription_update', 'renewal'], ['subscription_create', 'purchase'], [undefined, 'purchase']]) {
      reset(member({ status: 'past_due' }), { sub_1: sub('active') });
      state.failBillList = true;
      res = await send('invoice.paid', newBill({ created: T, billing_reason: reason }));
      eq([res.code, state.users.u1.status, events()], [200, 'active', [['purchase_in_1', want]]], `bill list unavailable, bill type ${reason}: ${want}, and the payment is handled`);
    }

    reset(member(), { sub_1: sub('active') });
    await send('invoice.paid', { id: 'in_2', customer: 'cus_1', amount_paid: 500, currency: 'usd', parent: null });
    eq([events(), state.billLists.length], [[['purchase_in_2', 'purchase']], 0], 'one-off bill: purchase, and Stripe is not asked');

    reset(member({ status: 'trialing', isTrial: true }), { sub_1: sub('trialing') });
    await send('invoice.paid', newBill({ amount_paid: 0 }));
    eq([events(), state.billLists.length], [[], 0], '$0 trial bill: nothing sent, and Stripe is not asked');

    // The real payload: same details, two names.
    const bill = { id: 'in_7', amount_paid: 2308, currency: 'usd' };
    const first = ga4.buildPurchasePayload({ clientId: '1.2', invoice: bill, tier: 'elite' });
    const again = ga4.buildPurchasePayload({ clientId: '1.2', invoice: bill, tier: 'elite', renewal: true });
    eq([first.events[0].name, again.events[0].name], ['purchase', 'renewal'], 'the event names GA receives');
    eq(again.events[0].params, first.events[0].params, 'a renewal carries the same amount, currency, bill id and plan');
    eq([again.events[0].params.value, again.events[0].params.transaction_id, again.client_id], [23.08, 'in_7', '1.2'], 'and they are the bill’s own');
  }

  // 14. Nothing from the Stripe key or the webhook secret is ever logged.
  ok(logged.length > 20, 'the handler does log');
  ok(!logged.some((line) => line.includes('stand-in-k') || line.includes('stand-in-s') || line.includes('stand-in-ga')), 'no part of a key or secret appears in any log line');
} finally {
  Module._load = realLoad;
  Object.assign(console, realLog);
}

console.log(`testStripeWebhookEvents: ${n} checks passed`);
