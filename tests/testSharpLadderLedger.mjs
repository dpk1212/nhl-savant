/**
 * The Sharp Ladder ledger (functions/src/sharpLadderLedger.js).
 * Plays whole memberships through a stand-in for Stripe billing and checks
 * every bill against the price table.
 * Usage: node tests/testSharpLadderLedger.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../functions/src/sharpLadder.js');
const G = require('../functions/src/sharpLadderLedger.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

const DAY = 86400;
const T0 = Date.UTC(2027, 0, 4) / 1000;
const SPAN = { week: 7 * DAY, month: 30 * DAY, year: 365 * DAY };

const COUPONS = {};
for (const plan of ['month', 'week']) for (const c of L.allCoupons(plan)) COUPONS[c.id] = { id: c.id, amount_off: c.amountOff, percent_off: null };
COUPONS.SAVE33 = { id: 'SAVE33', amount_off: null, percent_off: 33 };
COUPONS.FREE = { id: 'FREE', amount_off: null, percent_off: 100 };

// A stand-in for one Stripe subscription that bills itself.
function membership(plan, { trialDays = 0 } = {}) {
  let seq = 0;
  const m = {
    plan,
    at: T0,
    record: G.emptyRecord(),
    sub: { id: 'sub_1', status: trialDays ? 'trialing' : 'active', discounts: [], items: { data: [{ price: { recurring: { interval: plan } } }] } },
    customer: { discount: null },
    invoices: [],
    attach(couponId) { seq += 1; const d = { id: `di_${seq}`, coupon: COUPONS[couponId] }; m.sub.discounts.push(d); return d; },
    detach(couponId) { m.sub.discounts = m.sub.discounts.filter((d) => d.coupon.id !== couponId); },
    // Stripe's side of a subscription update with a `discounts` list.
    setDiscounts(list) {
      m.sub.discounts = list.map((item) => {
        if (item.discount) return m.sub.discounts.find((d) => d.id === item.discount);
        seq += 1;
        return { id: `di_${seq}`, coupon: COUPONS[item.coupon] };
      });
    },
    // Stripe raises and collects the next bill.
    bill({ reason = null, list = L.PLANS[plan].list } = {}) {
      let amount = list;
      const all = [...m.sub.discounts, ...(m.customer.discount ? [m.customer.discount] : [])];
      for (const d of all) amount -= d.coupon.amount_off != null ? d.coupon.amount_off : Math.round((list * d.coupon.percent_off) / 100);
      amount = Math.max(0, amount);
      const invoice = {
        id: `in_${m.invoices.length + 1}`,
        status: 'paid',
        amount_paid: amount,
        billing_reason: reason || (m.invoices.length ? 'subscription_cycle' : 'subscription_create'),
        discounts: all.map((d) => ({ ...d })),
        total_discount_amounts: all.map((d) => ({ amount: 1, discount: d.id })),
        charge: amount > 0 ? { refunded: false, amount_refunded: 0, disputed: false } : null,
        status_transitions: { paid_at: m.at },
        lines: { data: [{ price: { recurring: { interval: plan } }, period: { start: m.at, end: m.at + SPAN[plan] } }] },
      };
      m.invoices.push(invoice);
      m.at += SPAN[plan];
      return invoice;
    },
    // Our side: the webhook receives a paid bill.
    receive(invoice, { applyChange = true, frozen = false } = {}) {
      const r = G.applyPaidBill(m.record, invoice, m.sub, { customer: m.customer, now: m.at * 1000, frozen });
      m.record = r.record;
      if (applyChange && r.change.change) m.setDiscounts(r.change.discounts);
      return r;
    },
    pay(opts) { return m.receive(m.bill(opts)); },
    state() { return G.memberState(m.record, { plan, discounts: G.discountsOn(m.sub, m.customer), now: m.at * 1000 }); },
  };
  if (trialDays) {
    const trial = { id: 'in_trial', status: 'paid', amount_paid: 0, billing_reason: 'subscription_create', discounts: [], total_discount_amounts: [], charge: null, status_transitions: { paid_at: m.at }, lines: { data: [{ price: { recurring: { interval: plan } }, period: { start: m.at, end: m.at } }] } };
    m.invoices.push(trial);
    m.receive(trial);
    m.at += trialDays * DAY;
    m.sub.status = 'active';
  }
  return m;
}

// ── Reading a Stripe bill ───────────────────────────────────────────────
{
  const m = membership('month');
  const inv = m.bill();
  eq(G.billFromInvoice(inv), { id: 'in_1', plan: 'month', paid: true, amountPaid: 2599, billingReason: 'subscription_create', coupons: [], refunded: false, disputed: false, paidAt: T0 * 1000, periodEnd: (T0 + 30 * DAY) * 1000 }, 'a full-price first bill');
  eq(G.billFromInvoice({ ...inv, discounts: ['di_x'] }).coupons, ['unknown'], 'a discount that was not expanded reads as unknown');
  eq(G.billFromInvoice({ ...inv, discounts: [], discount: { id: 'di_1', coupon: { id: 'SAVE33' } } }).coupons, ['SAVE33'], 'old single discount field');
  eq(G.billFromInvoice({ ...inv, discounts: [], total_discount_amounts: [{ amount: 858, discount: 'di_1' }] }).coupons, ['unknown'], 'money taken off with no discount listed reads as unknown');
  ok(G.billFromInvoice({ ...inv, charge: { refunded: true } }).refunded, 'a refunded charge');
  ok(G.billFromInvoice({ ...inv, charge: { refunded: false, amount_refunded: 500 } }).refunded, 'a partly refunded charge');
  ok(G.billFromInvoice({ ...inv, post_payment_credit_notes_amount: 2599 }).refunded, 'a credit note after payment');
  ok(G.billFromInvoice({ ...inv, charge: { disputed: true } }).disputed, 'a disputed charge');
  ok(!G.billFromInvoice({ ...inv, charge: 'ch_not_expanded' }).refunded, 'a charge that was not expanded says nothing about refunds');
  eq(G.billFromInvoice({ ...inv, status: 'open' }).paid, false, 'an open bill is not paid');
  eq(G.billFromInvoice({ id: 'in_x', status: 'paid', amount_paid: 500, lines: { data: [] } }).plan, null, 'a bill with no plan on it');
  eq(G.planOfSubscription(m.sub), 'month', 'plan of a subscription');
  eq(G.planOfSubscription({ items: { data: [{ plan: { interval: 'week' } }] } }), 'week', 'plan from the older field');
}

// ── A full run on each plan: every bill matches the price table ─────────
for (const [plan, bills] of [['month', 30], ['week', 112]]) {
  const m = membership(plan);
  let changes = 0;
  for (let i = 1; i <= bills; i++) {
    const before = m.invoices.length;
    const r = m.pay();
    const inv = m.invoices[before];
    eq(inv.amount_paid, L.priceAt(plan, i), `${plan} bill ${i} is charged the table price`);
    ok(r.counted && r.changed, `${plan} bill ${i} counts`);
    eq(r.state.tenure, i, `${plan} bill ${i}: tenure ${i}`);
    eq(r.state.nextBillCents, L.priceAt(plan, i + 1), `${plan} bill ${i}: the page shows what bill ${i + 1} will be`);
    ok(m.sub.discounts.length <= 1, `${plan} bill ${i}: never more than one coupon on the subscription`);
    if (r.change.change) changes += 1;
  }
  const distinctPrices = new Set(Array.from({ length: bills }, (_, i) => L.priceAt(plan, i + 1))).size;
  eq(changes, distinctPrices - 1, `${plan}: the subscription is changed once per price drop and never after the floor`);
  eq(m.state().savedCents, m.invoices.reduce((s, inv) => s + (L.PLANS[plan].list - inv.amount_paid), 0), `${plan}: saved so far is list minus what was paid`);
  eq(m.state().atFloor, true, `${plan}: ends at the floor`);
}

// ── A trial first ───────────────────────────────────────────────────────
{
  const m = membership('month', { trialDays: 7 });
  eq([m.state().tenure, m.state().nextBillCents, m.sub.discounts.length], [0, 2599, 0], 'in trial: no step, first bill is list');
  m.pay();
  eq([m.invoices[1].amount_paid, m.state().tenure, m.state().nextBillCents], [2599, 1, 2308], 'first real bill is list, the next is $23.08');
  m.pay();
  eq(m.invoices[2].amount_paid, 2308, 'second real bill is $23.08');
}

// ── The same event twice, and a failed update ───────────────────────────
{
  const m = membership('month');
  const first = m.bill();
  const r1 = m.receive(first, { applyChange: false });
  ok(r1.change.change && r1.change.want === 'ladder_month_off291', 'first delivery asks for the step 2 coupon');
  const r2 = m.receive(first, { applyChange: false });
  eq([r2.changed, r2.change.want], [false, 'ladder_month_off291'], 'our update failed: the next delivery asks again');
  const r3 = m.receive(first);
  const r4 = m.receive(first);
  eq([r3.change.change, r4.changed, r4.change.change, r4.change.reason], [true, false, false, 'already_right'], 'once it is set, a repeat changes nothing');
  eq(m.state().tenure, 1, 'one bill delivered four times is one payment');
}

// ── Bills arriving in any order ─────────────────────────────────────────
{
  const m = membership('month');
  for (let i = 0; i < 9; i++) m.pay();
  const want = m.state();
  for (const order of [[8, 7, 6, 5, 4, 3, 2, 1, 0], [4, 0, 8, 2, 6, 1, 7, 3, 5], [0, 2, 4, 6, 8, 1, 3, 5, 7]]) {
    let record = G.emptyRecord();
    for (const i of order) record = G.recordBill(record, G.billFromInvoice(m.invoices[i])).record;
    const got = G.memberState(record, { plan: 'month', discounts: G.discountsOn(m.sub), now: m.at * 1000 });
    eq([got.tenure, got.nextBillCents, got.savedCents], [want.tenure, want.nextBillCents, want.savedCents], `order ${order.join('')}: same answer`);
  }
}

// ── A refund months later ───────────────────────────────────────────────
{
  const m = membership('month');
  for (let i = 0; i < 5; i++) m.pay();
  eq([m.state().tenure, m.state().nextBillCents], [5, 1892], 'five bills: next is $18.92');
  const refunded = { ...m.invoices[4], charge: { refunded: true, amount_refunded: m.invoices[4].amount_paid, disputed: false } };
  const r = m.receive(refunded);
  eq([r.changed, r.counted, r.state.tenure, r.state.nextBillCents, r.change.want], [true, false, 4, 1954, 'ladder_month_off645'], 'the last bill refunded: back one step');
  eq(m.sub.discounts.map((d) => d.coupon.id), ['ladder_month_off645'], 'the coupon follows');
  const stale = m.receive(m.invoices[4]);
  eq([stale.changed, stale.state.tenure], [false, 4], 'an older copy of the bill does not undo the refund');
  m.pay();
  eq([m.invoices[5].amount_paid, m.state().tenure], [1954, 5], 'the next bill is charged the step they are on');
}

// ── A promo code added part way up ──────────────────────────────────────
{
  const m = membership('month');
  for (let i = 0; i < 4; i++) m.pay();
  eq(m.sub.discounts.map((d) => d.coupon.id), ['ladder_month_off645'], 'four bills: on the step 5 coupon');
  const promo = m.attach('SAVE33');
  let change = G.subscriptionChange(m.sub, m.state(), { customer: m.customer });
  eq([m.state().eligible, m.state().reason, change.change, change.want, change.drop, change.discounts], [false, 'coupon', true, null, ['ladder_month_off645'], [{ discount: promo.id }]], 'promo added: the ladder coupon comes off and the promo stays');
  m.setDiscounts(change.discounts);
  m.pay(); m.pay();
  eq(m.invoices.slice(4).map((i) => i.amount_paid), [1741, 1741], 'two bills at the promo price only, never both discounts');
  eq([m.state().tenure, m.state().eligible], [4, false], 'promo bills add no step and lose none');
  m.detach('SAVE33');
  change = G.subscriptionChange(m.sub, m.state(), { customer: m.customer });
  eq([m.state().eligible, change.change, change.want, change.discounts], [true, true, 'ladder_month_off645', [{ coupon: 'ladder_month_off645' }]], 'promo ended: back on the ladder where they left it');
  m.setDiscounts(change.discounts);
  m.pay();
  eq([m.invoices[6].amount_paid, m.state().tenure, m.state().nextBillCents], [1954, 5, 1892], 'the next bill is step 5 and counts');
}

// ── Started on a 33% promo for two months (Dale's example) ──────────────
{
  const m = membership('month');
  m.attach('SAVE33');
  m.pay(); m.pay();
  eq([m.invoices.map((i) => i.amount_paid), m.state().tenure, m.sub.discounts.map((d) => d.coupon.id)], [[1741, 1741], 0, ['SAVE33']], 'two promo bills: no step, promo untouched');
  m.detach('SAVE33');
  m.pay();
  eq([m.invoices[2].amount_paid, m.state().tenure, m.state().nextBillCents], [2599, 1, 2308], 'first full-price bill is payment 1');
  m.pay();
  eq(m.invoices[3].amount_paid, 2308, 'then $23.08');
}

// ── A discount on the customer rather than the subscription ─────────────
{
  const m = membership('month');
  m.pay(); m.pay();
  m.customer.discount = { id: 'di_cust', coupon: COUPONS.SAVE33 };
  const change = G.subscriptionChange(m.sub, m.state(), { customer: m.customer });
  eq([m.state().eligible, change.change, change.want, change.discounts], [false, true, null, []], 'customer-level promo: the ladder coupon comes off');
}

// ── Things that must leave the subscription alone ───────────────────────
{
  const m = membership('month');
  m.pay(); m.pay();
  const wrong = { ...m.sub, discounts: [] };
  for (const status of ['trialing', 'past_due', 'unpaid', 'canceled', 'incomplete', 'paused']) {
    eq(G.subscriptionChange({ ...wrong, status }, m.state()), { change: false, reason: 'not_active' }, `${status}: left alone`);
  }
  eq(G.subscriptionChange(null, m.state()), { change: false, reason: 'not_active' }, 'no subscription: nothing to change');
  eq(G.subscriptionChange(wrong, m.state(), { frozen: true }), { change: false, reason: 'frozen' }, 'program frozen: left alone');
  eq(G.subscriptionChange({ ...wrong, discounts: ['di_plain'] }, m.state()), { change: false, reason: 'unreadable_discount' }, 'a discount we cannot read: left alone');
  ok(G.subscriptionChange(wrong, m.state()).change, 'otherwise a missing ladder coupon is put back');

  const frozen = m.receive(m.bill(), { frozen: true });
  eq([frozen.changed, frozen.counted, frozen.change.reason, m.state().tenure], [true, true, 'frozen', 3], 'frozen: the bill is still recorded');

  const unread = G.applyPaidBill(G.emptyRecord(), { ...m.invoices[0], discounts: ['di_x'] }, m.sub, { now: m.at * 1000 });
  eq([unread.counted, unread.state.tenure], [false, 0], 'a bill whose discount we cannot read never counts');
  const noPlan = G.applyPaidBill(G.emptyRecord(), { id: 'in_z', status: 'paid', amount_paid: 500, lines: { data: [] } }, { status: 'active', items: { data: [] } }, { now: 0 });
  eq([noPlan.counted, noPlan.change], [false, { change: false, reason: 'no_plan' }], 'a one-off bill: nothing happens');
  eq(G.recordBill(null, null), { record: G.emptyRecord(), changed: false }, 'no bill: empty record');
}

// ── Yearly ──────────────────────────────────────────────────────────────
{
  const y = membership('year');
  const r = y.pay(); y.pay();
  eq([y.invoices.map((i) => i.amount_paid), r.counted, y.state().eligible, y.state().reason, y.state().tenure, y.sub.discounts.length], [[15000, 15000], true, false, 'yearly', 0, 0], 'yearly: always $150, never a coupon');
  const moved = { ...y.sub, discounts: [{ id: 'di_old', coupon: COUPONS.ladder_month_off645 }] };
  const change = G.subscriptionChange(moved, y.state());
  eq([change.change, change.want, change.discounts], [true, null, []], 'a ladder coupon left on a yearly subscription is taken off');
}

// ── Half-Off Club and boosts read from the record ───────────────────────
{
  const m = membership('month');
  for (let i = 0; i < 6; i++) m.pay();
  m.record = { ...m.record, boosts: [{ kind: 'referral' }, { kind: 'referral' }, { kind: 'cold_week', steps: 2, at: 0 }] };
  let r = m.pay();
  eq([r.state.tenure, r.state.lead, r.state.position, r.state.tier, r.state.nextBillCents], [7, 8, 15, 'MVP', 1698], 'seven bills, two friends and a cold week: step 15');
  m.pay();
  eq(m.invoices[7].amount_paid, 1698, 'and that is what the next bill charges');
  for (let i = 0; i < 20; i++) m.pay();
  m.record = { ...m.record, friendsPaying: 5 };
  r = m.pay();
  eq([r.state.club, r.state.nextBillCents, r.change.want], [true, 1299, 'ladder_month_club'], 'at the floor with five friends paying: the club coupon');
  m.pay();
  eq(m.invoices[m.invoices.length - 1].amount_paid, 1299, 'club bill is $12.99');
}

// ── A bill whose plan cannot be read never moves the price ──────────────
// Found in the Stripe test sandbox, Dec 15: Stripe's newest bill format names
// the price by id only, with no interval on the line.
{
  const m = membership('month');
  m.pay(); m.pay();
  eq([m.state().unreadable, m.state().payments], [0, 2], 'readable history: nothing flagged');
  const odd = m.bill();
  odd.lines = { data: [{ pricing: { price_details: { price: 'price_x' } }, period: odd.lines.data[0].period }] };
  const before = m.sub.discounts.map((d) => d.coupon.id);
  const r = m.receive(odd);
  eq([G.billFromInvoice(odd).plan, r.state.unreadable, r.state.payments], [null, 1, 2], 'the bill is held, flagged, and not counted');
  eq([r.change.change, r.change.reason, m.sub.discounts.map((d) => d.coupon.id)], [false, 'unreadable_bill', before], 'and the subscription is left exactly as it was');
  const r2 = m.pay();
  eq([r2.change.change, r2.change.reason, r2.state.payments], [false, 'unreadable_bill', 3], 'later readable bills are counted but the price still waits');
  const manual = { ...m.bill({ reason: 'manual' }), lines: { data: [] } };
  m.at -= SPAN.month; m.invoices.pop();
  const rec = G.recordBill(G.emptyRecord(), G.billFromInvoice(manual)).record;
  eq(G.unreadableBills(rec), 0, 'a one-off bill with no plan is not flagged');
}

// ── Steps belong to one subscription: leave and come back, start over ───
{
  const inv = (id, extra = {}) => ({
    id, status: 'paid', amount_paid: 2599, billing_reason: 'subscription_cycle', discounts: [],
    status_transitions: { paid_at: 1 }, lines: { data: [{ price: { recurring: { interval: 'month' } }, period: { start: 1, end: 2 } }] }, ...extra,
  });
  eq([
    G.subscriptionOfInvoice(inv('a', { subscription: 'sub_1' })),
    G.subscriptionOfInvoice(inv('b', { subscription: { id: 'sub_2' } })),
    G.subscriptionOfInvoice(inv('c', { parent: { subscription_details: { subscription: 'sub_3' } } })),
    G.subscriptionOfInvoice(inv('d')), G.subscriptionOfInvoice(null),
  ], ['sub_1', 'sub_2', 'sub_3', null, null], 'the subscription a bill belongs to, in the old format, expanded, and in the newest format');

  const all = [
    inv('old_1', { subscription: 'sub_old', billing_reason: 'subscription_create' }), inv('old_2', { subscription: 'sub_old' }),
    inv('now_1', { subscription: 'sub_now', billing_reason: 'subscription_create' }), inv('now_2', { subscription: { id: 'sub_now' } }),
    inv('one_off', { billing_reason: 'manual' }), inv('switch', { subscription: 'sub_now', billing_reason: 'subscription_update' }),
  ];
  const kept = G.billsOfSubscription(all, 'sub_now');
  eq(kept.map((b) => b.id), ['now_1', 'now_2', 'switch'], 'only the current subscription\'s bills are kept; an earlier subscription\'s and a one-off bill are dropped');
  ok(kept.every((b) => b.plan === 'month'), 'kept bills are unchanged');
  let record = G.emptyRecord();
  for (const b of kept) record = G.recordBill(record, b).record;
  eq([G.memberState(record, { plan: 'month', now: 5 }).payments, G.memberState(record, { plan: 'month', now: 5 }).position], [2, 2], 'so a returning member stands on the payments made since coming back');

  const unnamed = G.billsOfSubscription([inv('x', { billing_reason: 'subscription_create' }), inv('now_1', { subscription: 'sub_now' })], 'sub_now');
  eq(unnamed.map((b) => [b.id, b.plan]), [['x', null], ['now_1', 'month']], 'a subscription bill that does not say which subscription it is for is kept with no plan');
  let held = G.emptyRecord();
  for (const b of unnamed) held = G.recordBill(held, b).record;
  eq(G.unreadableBills(held), 1, 'which holds it as unreadable, so the price waits instead of being guessed');
  eq([G.billsOfSubscription([], 'sub_now'), G.billsOfSubscription(null, 'sub_now')], [[], []], 'no bills: nothing');
}

console.log(`testSharpLadderLedger: ${n} checks passed`);
