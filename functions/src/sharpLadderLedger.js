'use strict';

/**
 * The Sharp Ladder ledger: one member's bill history, and what it means for
 * their next bill.
 *
 * Pure. No Stripe calls, no database, no clock of its own. The caller fetches
 * the bill and the subscription from Stripe by id (so the format is the one
 * this code's Stripe client is pinned to, with `discounts` and `charge`
 * expanded), hands them in here, stores the record that comes back, and makes
 * the one subscription change it is told to make.
 *
 * The record keeps every bill, keyed by its Stripe id, and the step is always
 * worked out again from the whole history. So the same event arriving twice,
 * events arriving out of order, and a refund arriving months later all land
 * on the same answer.
 */

const L = require('./sharpLadder');

const PLAN_OF_INTERVAL = { week: 'week', month: 'month', year: 'year' };

/** Coupon ids on a bill. An id we cannot read is 'unknown', which never counts as a ladder coupon. */
function couponIdsOf(invoice) {
  const out = [];
  for (const d of invoice.discounts || []) {
    if (d && typeof d === 'object') out.push(d.coupon?.id || 'unknown');
    else if (d) out.push('unknown');
  }
  if (!out.length && invoice.discount) out.push(invoice.discount.coupon?.id || 'unknown');
  const taken = (invoice.total_discount_amounts || []).reduce((s, a) => s + (Number(a.amount) || 0), 0);
  if (!out.length && taken > 0) out.push('unknown');
  return out;
}

/**
 * The subscription a bill belongs to, or null when the bill does not say.
 * Steps belong to one subscription: a member who leaves and signs up again
 * starts over, so only the current subscription's bills are ever counted.
 */
function subscriptionOfInvoice(invoice) {
  const v = invoice?.subscription || invoice?.parent?.subscription_details?.subscription || null;
  if (!v) return null;
  return typeof v === 'string' ? v : v.id || null;
}

/**
 * The bills that count for a subscription, out of everything a customer paid.
 *   - a bill of this subscription is kept
 *   - a bill of another subscription (an earlier time as a member) is dropped
 *   - a subscription bill that does not say which subscription it belongs to
 *     is kept with no plan, which holds it as unreadable: the price is then
 *     left alone until it is looked at, rather than guessed
 */
function billsOfSubscription(invoices, subscriptionId) {
  const out = [];
  for (const inv of invoices || []) {
    const of = subscriptionOfInvoice(inv);
    const bill = billFromInvoice(inv);
    if (of === subscriptionId) out.push(bill);
    else if (!of && (bill.billingReason === 'subscription_create' || bill.billingReason === 'subscription_cycle')) out.push({ ...bill, plan: null });
  }
  return out;
}

/** A Stripe bill in the shape the rules read. */
function billFromInvoice(invoice) {
  const lines = invoice.lines?.data || [];
  const line = lines.find((l) => l.price?.recurring || l.plan) || lines[0] || null;
  const interval = line?.price?.recurring?.interval || line?.plan?.interval || null;
  const charge = invoice.charge && typeof invoice.charge === 'object' ? invoice.charge : null;
  const paidAt = (invoice.status_transitions?.paid_at || invoice.created || 0) * 1000;
  const credited = Number(invoice.post_payment_credit_notes_amount) > 0;
  return {
    id: invoice.id,
    plan: PLAN_OF_INTERVAL[interval] || null,
    paid: invoice.status === 'paid' || invoice.paid === true,
    amountPaid: Number(invoice.amount_paid) || 0,
    billingReason: invoice.billing_reason || null,
    coupons: couponIdsOf(invoice),
    refunded: credited || !!(charge && (charge.refunded || Number(charge.amount_refunded) > 0)),
    disputed: !!(charge && charge.disputed),
    paidAt,
    periodEnd: line?.period?.end ? line.period.end * 1000 : paidAt,
  };
}

function emptyRecord() {
  return { v: 1, bills: {}, boosts: [], friendsPaying: 0, clubLostAt: null };
}

function sameBill(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Put a bill into the record. Returns { record, changed }.
 * A bill we already hold, unchanged, changes nothing. A refund or dispute can
 * be added to a bill later, but is never taken back off by an older copy.
 */
function recordBill(record, bill) {
  const base = record || emptyRecord();
  if (!bill || !bill.id) return { record: base, changed: false };
  const held = base.bills[bill.id];
  const next = held
    ? { ...bill, refunded: held.refunded || bill.refunded, disputed: held.disputed || bill.disputed }
    : { ...bill };
  if (held && sameBill(held, next)) return { record: base, changed: false };
  return { record: { ...base, bills: { ...base.bills, [bill.id]: next } }, changed: true };
}

/** The record's bills in the shape the rules read. */
function billsOf(record) {
  return Object.values(record?.bills || {})
    .filter((b) => b.plan)
    .map((b) => ({ ...b, discounts: (b.coupons || []).map((couponId) => ({ couponId })) }));
}

/** Discounts on a subscription and on its customer: [{ id, couponId, on }]. */
function discountsOn(subscription, customer = null) {
  const out = [];
  for (const d of subscription?.discounts || []) {
    if (d && typeof d === 'object') out.push({ id: d.id || null, couponId: d.coupon?.id || 'unknown', on: 'subscription' });
    else if (d) out.push({ id: d, couponId: 'unknown', on: 'subscription' });
  }
  const single = subscription?.discount;
  if (single && !out.some((d) => d.id === single.id)) out.push({ id: single.id || null, couponId: single.coupon?.id || 'unknown', on: 'subscription' });
  if (customer?.discount) out.push({ id: customer.discount.id || null, couponId: customer.discount.coupon?.id || 'unknown', on: 'customer' });
  return out;
}

/** The plan a subscription is on. */
function planOfSubscription(subscription) {
  const price = subscription?.items?.data?.[0]?.price;
  const interval = price?.recurring?.interval || subscription?.items?.data?.[0]?.plan?.interval || null;
  return PLAN_OF_INTERVAL[interval] || null;
}

/**
 * Where the member stands and what their next bill should be.
 * Returns the rules' ladderState plus `savedCents` and `payments`.
 */
function memberState(record, { plan, discounts = [], now }) {
  const bills = billsOf(record);
  const state = L.ladderState({
    plan,
    tenure: L.tenureFrom(plan, bills),
    boosts: record?.boosts || [],
    friendsPaying: record?.friendsPaying || 0,
    clubLostAt: record?.clubLostAt ?? null,
    discounts: discounts.map((d) => ({ couponId: d.couponId })),
    now,
  });
  return {
    ...state,
    savedCents: L.savedCents(plan, bills),
    payments: bills.filter(L.countsAsPayment).length,
    unreadable: unreadableBills(record),
  };
}

/**
 * Paid subscription bills whose plan we could not read. They are left out of
 * the count, so a history holding one may be short, and the price is not
 * touched until it is looked at.
 */
function unreadableBills(record) {
  return Object.values(record?.bills || {}).filter((b) => b.paid && !b.plan
    && (b.billingReason === 'subscription_create' || b.billingReason === 'subscription_cycle')).length;
}

/**
 * The one change to make on the subscription so the next bill comes out right.
 *
 *   { change: false }                        leave the subscription alone
 *   { change: true, discounts, want, drop }  set its discounts to this list
 *
 * Outside discounts on the subscription are always kept. The ladder coupon is
 * taken off while one is attached (the member is off the ladder for as long
 * as it lasts), and put back at the right step when it ends.
 * Nothing changes unless the subscription is active, nothing changes while
 * the program is frozen, and nothing changes while the history holds a bill
 * we could not read.
 */
function subscriptionChange(subscription, state, { customer = null, frozen = false } = {}) {
  if (frozen) return { change: false, reason: 'frozen' };
  if (!subscription || subscription.status !== 'active') return { change: false, reason: 'not_active' };
  if (state.unreadable > 0) return { change: false, reason: 'unreadable_bill' };
  const all = discountsOn(subscription, customer);
  if (all.some((d) => d.couponId === 'unknown')) return { change: false, reason: 'unreadable_discount' };
  const onSub = all.filter((d) => d.on === 'subscription');
  const ladder = onSub.filter((d) => L.isLadderCoupon(d.couponId));
  const outside = onSub.filter((d) => !L.isLadderCoupon(d.couponId));
  const want = state.eligible && state.coupon ? state.coupon.id : null;
  const right = want ? ladder.length === 1 && ladder[0].couponId === want : ladder.length === 0;
  if (right) return { change: false, reason: 'already_right' };
  if (outside.some((d) => !d.id)) return { change: false, reason: 'unreadable_discount' };
  return {
    change: true,
    want,
    drop: ladder.map((d) => d.couponId),
    discounts: [...outside.map((d) => ({ discount: d.id })), ...(want ? [{ coupon: want }] : [])],
  };
}

/**
 * Is the price we would show the member the price Stripe will charge?
 * True only when the subscription carries exactly the ladder discount the
 * member's step calls for (or none, at list price) and every discount on it
 * could be read. The account page shows a ladder price only when this is true.
 */
function priceIsSet(subscription, state, { customer = null } = {}) {
  if (!subscription || !state || state.unreadable > 0) return false;
  const all = discountsOn(subscription, customer);
  if (all.some((d) => d.couponId === 'unknown')) return false;
  const ladder = all.filter((d) => d.on === 'subscription' && L.isLadderCoupon(d.couponId));
  const want = state.eligible && state.coupon ? state.coupon.id : null;
  return want ? ladder.length === 1 && ladder[0].couponId === want : ladder.length === 0;
}

/**
 * Everything for one paid bill, in one call.
 * Returns { record, changed, counted, state, change }.
 */
function applyPaidBill(record, invoice, subscription, { customer = null, now, frozen = false } = {}) {
  const bill = billFromInvoice(invoice);
  const { record: next, changed } = recordBill(record, bill);
  const plan = planOfSubscription(subscription) || bill.plan;
  if (!plan) return { record: next, changed, counted: false, state: null, change: { change: false, reason: 'no_plan' } };
  const discounts = discountsOn(subscription, customer);
  const state = memberState(next, { plan, discounts, now });
  const counted = L.countsAsPayment({ ...bill, discounts: bill.coupons.map((couponId) => ({ couponId })) });
  return { record: next, changed, counted, state, change: subscriptionChange(subscription, state, { customer, frozen }) };
}

module.exports = {
  couponIdsOf, subscriptionOfInvoice, billsOfSubscription, billFromInvoice, emptyRecord, recordBill, billsOf, discountsOn, planOfSubscription,
  memberState, unreadableBills, subscriptionChange, priceIsSet, applyPaidBill,
};
