'use strict';

/**
 * The Sharp Ladder, connected: reads a member's bills and subscription from
 * Stripe, keeps their ladder record in Firestore, and (only when switched on)
 * sets the discount that makes their next bill right.
 *
 * The switch is the Firestore document ladder_config/program:
 *
 *   { mode: 'off' }                        nothing happens (also the default
 *                                          when the document is missing or
 *                                          cannot be read)
 *   { mode: 'shadow' }                     records are kept and the answer is
 *                                          worked out, but Stripe is never
 *                                          changed
 *   { mode: 'on', only: ['uid', ...] }     live for the listed members only;
 *                                          everyone else stays in shadow
 *   { mode: 'on', everyone: true }         live for everyone
 *   { ..., referrals: true }               friends count as well: members get
 *                                          an invite code, and a friend who
 *                                          joins with it moves them up
 *                                          (sharpLadderReferrals.js). Off
 *                                          unless this is set.
 *   { mode: 'remove' }                     the way back out: here it behaves
 *                                          like shadow (Stripe is never
 *                                          changed), and the sweep takes the
 *                                          ladder discount off everyone
 *
 * Stripe and Firestore are passed in, so this file has no credentials of its
 * own and runs the same under test.
 */

const L = require('./sharpLadder');
const G = require('./sharpLadderLedger');

const MODES = ['off', 'shadow', 'on', 'remove'];
const CONFIG = { collection: 'ladder_config', doc: 'program' };
const MEMBERS = 'ladder_members';

async function readConfig(db) {
  try {
    const snap = await db.collection(CONFIG.collection).doc(CONFIG.doc).get();
    const data = (snap.exists && snap.data()) || {};
    return {
      mode: MODES.includes(data.mode) ? data.mode : 'off',
      only: Array.isArray(data.only) ? data.only.filter((x) => typeof x === 'string') : [],
      everyone: data.everyone === true,
      referrals: data.referrals === true,
    };
  } catch (err) {
    return { mode: 'off', only: [], everyone: false, referrals: false };
  }
}

/** The mode that applies to one member. */
function modeFor(config, uid) {
  if (config.mode !== 'on') return config.mode;
  return config.everyone || config.only.includes(uid) ? 'on' : 'shadow';
}

function idOf(v) {
  if (!v) return null;
  return typeof v === 'string' ? v : v.id || null;
}

/** What the account page reads, alongside the full record. */
function summaryOf(state, extra) {
  return {
    v: 1,
    plan: state.plan,
    eligible: state.eligible,
    reason: state.reason,
    payments: state.payments,
    tenure: state.tenure,
    lead: state.lead,
    position: state.position,
    tier: state.tier,
    atFloor: state.atFloor,
    club: state.club,
    listCents: state.listCents,
    nextBillCents: state.nextBillCents,
    thenCents: state.thenCents,
    savedCents: state.savedCents,
    unreadable: state.unreadable || 0,
    nextTier: state.nextTier,
    ...extra,
  };
}

function sameExceptTime(a, b) {
  if (!a || !b) return false;
  const strip = ({ updatedAt, applied, lastError, ...rest }) => rest; // eslint-disable-line no-unused-vars
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

/**
 * Bring one member up to date.
 *
 *   invoiceId   a bill that was just paid
 *   full        read every paid bill from Stripe and rebuild the record.
 *               The webhook and the nightly check both do this, so a record
 *               is always Stripe's own history and never a running tally.
 *
 * Returns { mode, done, state, wants, applied, error }.
 * Never throws for a Stripe update that fails: the error is kept on the
 * record and the next run tries again.
 */
async function syncMember({ db, stripe, uid, subscriptionId, invoiceId = null, full = false, now = Date.now(), log = console }) {
  const config = await readConfig(db);
  const mode = modeFor(config, uid);
  if (mode === 'off' || !uid || !subscriptionId) return { mode, done: false };

  const subscription = await stripe.subscriptions.retrieve(subscriptionId, { expand: ['discounts', 'customer'] });
  const customer = subscription.customer && typeof subscription.customer === 'object' ? subscription.customer : null;
  const customerId = idOf(subscription.customer);
  const plan = G.planOfSubscription(subscription);
  if (!plan) return { mode, done: false, reason: 'no_plan' };

  const invoices = [];
  if (full) {
    for await (const inv of stripe.invoices.list({ customer: customerId, status: 'paid', limit: 100, expand: ['data.discounts', 'data.charge'] })) {
      invoices.push(inv);
    }
  }
  // The bill that was just paid is always read by id as well, in case
  // Stripe's list has not caught up with it yet.
  if (invoiceId && !invoices.some((inv) => inv.id === invoiceId)) {
    invoices.push(await stripe.invoices.retrieve(invoiceId, { expand: ['discounts', 'charge'] }));
  }
  // Only this subscription's bills count. A member who left and signed up
  // again has a new subscription, and starts over.
  const bills = G.billsOfSubscription(invoices.filter((inv) => idOf(inv.customer) === customerId), subscriptionId);

  const ref = db.collection(MEMBERS).doc(uid);
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const held = snap.exists ? snap.data() : null;
    const before = held?.record || G.emptyRecord();
    // Bills held from an earlier subscription are never carried into this one.
    const startsOver = !!held && typeof held.subscriptionId === 'string' && held.subscriptionId !== subscriptionId;
    let record = full || held?.subscriptionId !== subscriptionId ? { ...before, bills: {} } : before;
    // Neither are steps earned from friends: leave and come back starts over.
    if (startsOver) record = { ...record, boosts: [], friendsPaying: 0, clubLostAt: null };
    for (const bill of bills) record = G.recordBill(record, bill).record;

    const discounts = G.discountsOn(subscription, customer);
    const state = G.memberState(record, { plan, discounts, now });
    const would = G.subscriptionChange(subscription, state, { customer });
    const doc = {
      ...summaryOf(state, {
        mode,
        subscriptionId,
        wants: would.change ? would.want || 'none' : null,
        // Does Stripe already hold the price this record shows? The account
        // page shows a ladder price only when it does.
        priceSet: G.priceIsSet(subscription, state, { customer }),
        updatedAt: new Date(now).toISOString(),
        // Friends: the member's invite code and how many friends have counted
        // or are still in the wait. Only while friends are switched on.
        ...(config.referrals ? {
          refCode: L.referralCode(uid),
          friendsCounted: L.friendsCounted(record.boosts),
          friendsWaiting: held && !startsOver && Number.isInteger(held.friendsWaiting) ? held.friendsWaiting : 0,
        } : {}),
      }),
      record,
      applied: held?.applied ?? null,
      lastError: held?.lastError ?? null,
    };
    // Written whole, not merged, so a rebuilt record never keeps stale bills.
    if (!sameExceptTime(held, doc)) tx.set(ref, doc);
    return { state, would };
  });

  const out = { mode, done: true, state: result.state, wants: result.would.change ? result.would.want || 'none' : null, applied: false };
  if (mode !== 'on' || !result.would.change) return out;

  const current = G.discountsOn(subscription, customer).filter((d) => d.on === 'subscription').map((d) => d.id).sort().join('+') || 'none';
  try {
    await stripe.subscriptions.update(
      subscriptionId,
      { discounts: result.would.discounts.length ? result.would.discounts : '', proration_behavior: 'none' },
      { idempotencyKey: `ladder:${subscriptionId}:${current}>${out.wants}` },
    );
    await ref.set({ applied: { wants: out.wants, at: new Date(now).toISOString() }, lastError: null, priceSet: true }, { merge: true });
    out.applied = true;
  } catch (err) {
    const message = String(err?.message || err).slice(0, 300);
    log.error(`[ladder] could not update subscription for ${uid}: ${message}`);
    await ref.set({ lastError: { message, at: new Date(now).toISOString() } }, { merge: true }).catch(() => {});
    out.error = message;
  }
  return out;
}

/**
 * For callers that must never fail because of the ladder (the Stripe
 * webhook). Any error is logged and swallowed.
 */
async function syncMemberSafely(args) {
  try {
    return await syncMember(args);
  } catch (err) {
    (args.log || console).error(`[ladder] sync failed for ${args.uid}: ${err?.message || err}`);
    return { mode: 'unknown', done: false, error: String(err?.message || err) };
  }
}

/**
 * A member's subscription has ended (or they are no longer an active member).
 * Their record is marked `away`, so the account page stops showing a ladder
 * price: if they sign up again they start over. Nothing in Stripe is touched.
 *
 *   subscriptionId   when given, only a record for that subscription is
 *                    marked, so a late event about an older subscription can
 *                    never mark the current one.
 *
 * The next sync of an active subscription writes the record whole again,
 * which clears the mark. Returns { marked }.
 */
async function markAway({ db, uid, subscriptionId = null, now = Date.now() }) {
  const config = await readConfig(db);
  if (config.mode === 'off' || !uid) return { marked: false };
  const ref = db.collection(MEMBERS).doc(uid);
  const snap = await ref.get();
  const held = snap.exists ? snap.data() : null;
  if (!held || held.away === true) return { marked: false };
  if (subscriptionId && held.subscriptionId !== subscriptionId) return { marked: false };
  await ref.set({ away: true, priceSet: false, awayAt: new Date(now).toISOString() }, { merge: true });
  return { marked: true };
}

/** For the webhook: never throws. */
async function markAwaySafely(args) {
  try {
    return await markAway(args);
  } catch (err) {
    (args.log || console).error(`[ladder] could not mark ${args.uid} away: ${err?.message || err}`);
    return { marked: false, error: String(err?.message || err) };
  }
}

module.exports = { MODES, CONFIG, MEMBERS, readConfig, modeFor, summaryOf, syncMember, syncMemberSafely, markAway, markAwaySafely };
