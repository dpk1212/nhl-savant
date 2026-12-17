'use strict';

/**
 * The Sharp Ladder, friends: a member shares their invite code, and each
 * friend who joins with it and pays moves the member up the ladder
 * (RULES.referralSteps steps each, for the first RULES.referralsThatCount).
 *
 * Off unless ladder_config/program has { referrals: true } and the ladder
 * itself is not off.
 *
 * One document per friend, ladder_referrals/{friend uid}, written only here:
 *
 *   claimed    the friend used a member's code and has not paid yet
 *   pending    the friend's first real bill is paid and is in the wait
 *   granted    the wait passed with no refund or dispute: the member moved up
 *   rejected   it will never count (reason says why)
 *   lapsed     the member who invited them left before it counted
 *   expired    the friend never paid
 *
 * A friend can be claimed once, ever, and only before they first subscribe.
 * Nothing here can fail a payment: the webhook and the nightly check call the
 * ...Safely versions, which log and carry on.
 *
 * Stripe and Firestore are passed in, so this file has no credentials of its
 * own and runs the same under test.
 */

const crypto = require('crypto');
const L = require('./sharpLadder');
const G = require('./sharpLadderLedger');
const { MEMBERS, readConfig, syncMemberSafely } = require('./sharpLadderSync');

const REFERRALS = 'ladder_referrals';
const DAY = 24 * 60 * 60 * 1000;

function idOf(v) {
  if (!v) return null;
  return typeof v === 'string' ? v : v.id || null;
}

const iso = (ms) => new Date(ms).toISOString();

function open(config) {
  return config.mode !== 'off' && config.referrals === true;
}

/** A name for the friend on the member's record that does not say who they are. */
function friendTag(friendUid) {
  return crypto.createHash('sha256').update(`sharp-ladder-friend:${friendUid}`).digest('hex').slice(0, 16);
}

/** An email address with the parts people use to make a second one taken out. */
function plainEmail(email) {
  if (typeof email !== 'string' || !email.includes('@')) return null;
  const at = email.lastIndexOf('@');
  let name = email.slice(0, at).trim().toLowerCase();
  let host = email.slice(at + 1).trim().toLowerCase();
  if (!name || !host) return null;
  name = name.split('+')[0];
  if (host === 'googlemail.com') host = 'gmail.com';
  if (host === 'gmail.com') name = name.replace(/\./g, '');
  return name ? `${name}@${host}` : null;
}

/** Who is paying for a subscription: { customerId, email, card }. */
function payerOf(subscription) {
  const customer = subscription?.customer && typeof subscription.customer === 'object' ? subscription.customer : null;
  const method = [subscription?.default_payment_method, customer?.invoice_settings?.default_payment_method]
    .find((m) => m && typeof m === 'object') || null;
  return {
    customerId: idOf(subscription?.customer),
    email: plainEmail(customer?.email),
    card: method?.card?.fingerprint || null,
  };
}

/** Why two payers look like one person, or null when they do not. */
function samePerson(a, b) {
  if (a.customerId && a.customerId === b.customerId) return 'same_customer';
  if (a.email && a.email === b.email) return 'same_email';
  if (a.card && a.card === b.card) return 'same_card';
  return null;
}

/**
 * The friend's first real bill, from every paid bill their customer has.
 *
 *   { state: 'none' }                              nothing to judge yet (only a free-trial bill so far)
 *   { state: 'rejected', reason }                  it will never count
 *   { state: 'counts', invoiceId, paidAt, plan }   it counts, if it holds
 *
 * A free-trial bill is for nothing, so it is passed over. The first bill that
 * is for something must be paid at half the regular price or more: a bill
 * made free by a coupon does not count, and neither does a later one.
 */
function firstPayment(invoices, subscriptionId) {
  let mine = [];
  for (const inv of invoices || []) {
    const of = G.subscriptionOfInvoice(inv);
    if (of === subscriptionId) mine.push(inv);
    // Cash paid on any other subscription: this is not a new member.
    else if (Number(inv.amount_paid) > 0) return { state: 'rejected', reason: 'not_new' };
  }
  mine = mine
    .filter((inv) => (inv.status === 'paid' || inv.paid === true) && Number(inv.subtotal) > 0)
    .sort((a, b) => (a.created || 0) - (b.created || 0));
  const first = mine[0];
  if (!first) return { state: 'none' };
  const bill = G.billFromInvoice(first);
  if (bill.billingReason !== 'subscription_create' && bill.billingReason !== 'subscription_cycle') return { state: 'rejected', reason: 'not_a_plan_bill' };
  if (!bill.plan || !L.PLANS[bill.plan]) return { state: 'none' };
  if (bill.amountPaid < Math.ceil(L.PLANS[bill.plan].list * L.RULES.referralMinShare)) return { state: 'rejected', reason: 'under_half_price' };
  return { state: 'counts', invoiceId: bill.id, paidAt: bill.paidAt, plan: bill.plan };
}

/**
 * A signed-in person used an invite code. Returns { ok, reason }.
 * Only someone who has never subscribed can be claimed, and only once.
 */
async function claim({ db, uid, code, now = Date.now() }) {
  const config = await readConfig(db);
  if (!open(config)) return { ok: false, reason: 'closed' };
  if (!uid || !L.isReferralCode(code)) return { ok: false, reason: 'bad_code' };
  if (L.referralCode(uid) === code) return { ok: false, reason: 'own_code' };

  const found = await db.collection(MEMBERS).where('refCode', '==', code).limit(2).get();
  if (found.docs.length !== 1) return { ok: false, reason: 'unknown_code' };
  const referrer = found.docs[0];
  const held = referrer.data() || {};
  if (referrer.id === uid) return { ok: false, reason: 'own_code' };
  if (held.away === true || typeof held.subscriptionId !== 'string') return { ok: false, reason: 'unknown_code' };

  const [own, user] = await Promise.all([db.collection(MEMBERS).doc(uid).get(), db.collection('users').doc(uid).get()]);
  const u = (user.exists && user.data()) || {};
  if (own.exists || u.isActive === true || (typeof u.subscriptionId === 'string' && u.subscriptionId)) return { ok: false, reason: 'not_new' };

  const ref = db.collection(REFERRALS).doc(uid);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) return { ok: false, reason: 'already_claimed' };
    tx.set(ref, { v: 1, code, referrerUid: referrer.id, status: 'claimed', claimedAt: iso(now) });
    return { ok: true, reason: null };
  });
}

/** How many of a member's friends are in the wait, written to the member's record for the account page. */
async function recountWaiting({ db, referrerUid }) {
  const snap = await db.collection(REFERRALS).where('referrerUid', '==', referrerUid).get();
  const waiting = snap.docs.filter((d) => (d.data() || {}).status === 'pending').length;
  const ref = db.collection(MEMBERS).doc(referrerUid);
  const held = await ref.get();
  if (held.exists && (held.data() || {}).friendsWaiting !== waiting) await ref.set({ friendsWaiting: waiting }, { merge: true });
  return waiting;
}

/**
 * A member's bill was just paid. If they were invited and this is their first
 * real bill, start the wait (or turn the invite down for good).
 * Returns { done, status, reason }.
 */
async function noteFriendPayment({ db, stripe, uid, subscriptionId, now = Date.now() }) {
  if (!uid || !subscriptionId) return { done: false };
  const config = await readConfig(db);
  if (!open(config)) return { done: false };
  const ref = db.collection(REFERRALS).doc(uid);
  const snap = await ref.get();
  const r = snap.exists ? snap.data() : null;
  if (!r || r.status !== 'claimed') return { done: false };

  const settle = async (status, extra) => {
    await ref.set({ status, ...extra, updatedAt: iso(now) }, { merge: true });
    return { done: true, status, reason: extra.reason || null };
  };

  const subscription = await stripe.subscriptions.retrieve(subscriptionId, { expand: ['customer.invoice_settings.default_payment_method', 'default_payment_method'] });
  const customerId = idOf(subscription.customer);
  const invoices = [];
  for await (const inv of stripe.invoices.list({ customer: customerId, status: 'paid', limit: 100 })) invoices.push(inv);
  const first = firstPayment(invoices.filter((inv) => idOf(inv.customer) === customerId), subscriptionId);
  if (first.state === 'none') return { done: false };
  if (first.state === 'rejected') return settle('rejected', { reason: first.reason });

  // The member who invited them must still be on the subscription they had.
  const member = await db.collection(MEMBERS).doc(r.referrerUid).get();
  const m = member.exists ? member.data() : null;
  if (!m || m.away === true || typeof m.subscriptionId !== 'string') return settle('lapsed', { reason: 'member_left' });
  const theirs = await stripe.subscriptions.retrieve(m.subscriptionId, { expand: ['customer.invoice_settings.default_payment_method', 'default_payment_method'] });
  const same = samePerson(payerOf(subscription), payerOf(theirs));
  if (same) return settle('rejected', { reason: same });

  const out = await settle('pending', {
    reason: null,
    subscriptionId,
    invoiceId: first.invoiceId,
    plan: first.plan,
    paidAt: iso(first.paidAt),
    holdsUntil: iso(first.paidAt + L.RULES.referralHoldDays * DAY),
    referrerSubscriptionId: m.subscriptionId,
  });
  await recountWaiting({ db, referrerUid: r.referrerUid });
  return out;
}

/** For the webhook: never throws. */
async function noteFriendPaymentSafely(args) {
  try {
    return await noteFriendPayment(args);
  } catch (err) {
    (args.log || console).error(`[ladder] friend payment not noted for ${args.uid}: ${String(err?.message || err).slice(0, 200)}`);
    return { done: false, error: String(err?.message || err) };
  }
}

/**
 * The wait is over for one friend: check the bill held, and move the member up.
 * Returns the status it ended on.
 */
async function settleOne({ db, stripe, doc, now, log }) {
  const r = doc.data() || {};
  const ref = db.collection(REFERRALS).doc(doc.id);
  const end = async (status, reason) => {
    await ref.set({ status, reason, updatedAt: iso(now), ...(status === 'granted' ? { grantedAt: iso(now) } : {}) }, { merge: true });
    return status;
  };

  const invoice = await stripe.invoices.retrieve(r.invoiceId, { expand: ['charge'] });
  const bill = G.billFromInvoice(invoice);
  if (!bill.paid || bill.refunded || bill.disputed) return end('rejected', 'refunded_or_disputed');

  const memberRef = db.collection(MEMBERS).doc(r.referrerUid);
  const tag = friendTag(doc.id);
  const moved = await db.runTransaction(async (tx) => {
    const snap = await tx.get(memberRef);
    const m = snap.exists ? snap.data() : null;
    // Left, or left and came back on a new subscription: they started over.
    if (!m || m.away === true || m.subscriptionId !== r.referrerSubscriptionId) return false;
    const record = m.record || G.emptyRecord();
    const boosts = Array.isArray(record.boosts) ? record.boosts : [];
    if (!boosts.some((b) => b.kind === 'referral' && b.id === tag)) {
      tx.set(memberRef, { record: { ...record, boosts: [...boosts, { kind: 'referral', id: tag, at: now, steps: L.RULES.referralSteps }] } }, { merge: true });
    }
    return true;
  });
  if (!moved) return end('lapsed', 'member_left');

  const status = await end('granted', null);
  // Work out the member's new price now (and set it in Stripe when the ladder is on for them).
  await syncMemberSafely({ db, stripe, uid: r.referrerUid, subscriptionId: r.referrerSubscriptionId, full: true, now, log });
  return status;
}

/**
 * The nightly part: friends whose wait is over, friends whose first bill the
 * webhook may have missed, and invites that were never used.
 * Returns totals. Never throws.
 */
async function settle({ db, stripe, now = Date.now(), log = console }) {
  const totals = { open: false, waiting: 0, granted: 0, rejected: 0, lapsed: 0, expired: 0, started: 0, errors: 0 };
  try {
    const config = await readConfig(db);
    if (!open(config)) return totals;
    totals.open = true;
    const touched = new Set();

    const claimed = await db.collection(REFERRALS).where('status', '==', 'claimed').get();
    for (const doc of claimed.docs) {
      try {
        const r = doc.data() || {};
        const member = await db.collection(MEMBERS).doc(doc.id).get();
        const m = member.exists ? member.data() : null;
        if (m && m.away !== true && typeof m.subscriptionId === 'string') {
          const out = await noteFriendPayment({ db, stripe, uid: doc.id, subscriptionId: m.subscriptionId, now });
          if (out.status === 'pending') totals.started += 1;
          else if (out.status === 'rejected') totals.rejected += 1;
          else if (out.status === 'lapsed') totals.lapsed += 1;
          if (out.done) continue;
        }
        if (now - Date.parse(r.claimedAt) > L.RULES.referralClaimDays * DAY) {
          await db.collection(REFERRALS).doc(doc.id).set({ status: 'expired', reason: 'never_paid', updatedAt: iso(now) }, { merge: true });
          totals.expired += 1;
        }
      } catch (err) {
        totals.errors += 1;
        log.error(`[ladder] friends: could not look at a claimed invite: ${String(err?.message || err).slice(0, 200)}`);
      }
    }

    const pending = await db.collection(REFERRALS).where('status', '==', 'pending').get();
    for (const doc of pending.docs) {
      const r = doc.data() || {};
      if (!(Date.parse(r.holdsUntil) <= now)) { totals.waiting += 1; continue; }
      try {
        const status = await settleOne({ db, stripe, doc, now, log });
        totals[status] += 1;
        touched.add(r.referrerUid);
      } catch (err) {
        totals.errors += 1;
        totals.waiting += 1;
        log.error(`[ladder] friends: could not settle an invite: ${String(err?.message || err).slice(0, 200)}`);
      }
    }
    for (const referrerUid of touched) {
      try {
        await recountWaiting({ db, referrerUid });
      } catch (err) {
        totals.errors += 1;
        log.error(`[ladder] friends: could not recount a member's waiting friends: ${String(err?.message || err).slice(0, 200)}`);
      }
    }
  } catch (err) {
    totals.errors += 1;
    log.error(`[ladder] friends: nightly part failed: ${String(err?.message || err).slice(0, 200)}`);
  }
  return totals;
}

module.exports = {
  REFERRALS, friendTag, plainEmail, payerOf, samePerson, firstPayment,
  claim, recountWaiting, noteFriendPayment, noteFriendPaymentSafely, settle,
};
