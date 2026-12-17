/**
 * The Sharp Ladder, friends (functions/src/sharpLadderReferrals.js):
 * invite codes, a friend's first payment, the 14-day wait, and the steps.
 * Usage: node tests/testSharpLadderReferrals.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../functions/src/sharpLadder.js');
const S = require('../functions/src/sharpLadderSync.js');
const R = require('../functions/src/sharpLadderReferrals.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

const DAY = 86400e3;
const T0 = Date.UTC(2027, 0, 4);
const quiet = { error: () => {}, log: () => {}, warn: () => {} };
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
const mergeDeep = (a, b) => {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b)) out[k] = plain(v) && plain(out[k]) ? mergeDeep(out[k], v) : v;
  return out;
};
const clone = (v) => JSON.parse(JSON.stringify(v));

// ── Stand-ins: Firestore and Stripe ──
function world(config = { mode: 'on', everyone: true, referrals: true }) {
  const docs = new Map();
  if (config) docs.set('ladder_config/program', config);
  const subs = new Map();
  const invoices = new Map();
  let seq = 0;
  const snapOf = (path) => ({ id: path.split('/').pop(), exists: docs.has(path), data: () => (docs.has(path) ? clone(docs.get(path)) : undefined) });
  const write = (path, data, opts) => { docs.set(path, clone(opts?.merge && docs.has(path) ? mergeDeep(docs.get(path), data) : data)); w.stats.writes += 1; };
  const refOf = (path) => ({
    path,
    get: async () => snapOf(path),
    set: async (data, opts) => write(path, data, opts),
  });
  const query = (name, filters = [], max = Infinity) => ({
    where: (f, op, v) => query(name, [...filters, [f, v]], max),
    limit: (k) => query(name, filters, k),
    get: async () => ({
      docs: [...docs.keys()].filter((p) => p.startsWith(`${name}/`))
        .filter((p) => filters.every(([f, v]) => docs.get(p)[f] === v))
        .slice(0, max).map(snapOf),
    }),
  });
  const db = {
    collection: (name) => ({ doc: (id) => refOf(`${name}/${id}`), ...query(name) }),
    runTransaction: async (fn) => fn({ get: async (ref) => snapOf(ref.path), set: (ref, data, opts) => write(ref.path, data, opts) }),
  };
  const stripe = {
    subscriptions: {
      retrieve: async (id) => { w.stats.retrieves += 1; if (w.stats.failStripe) throw new Error('stripe is down'); return clone(subs.get(id)); },
      update: async (id, params) => {
        w.stats.updates.push([id, clone(params)]);
        const sub = subs.get(id);
        sub.discounts = (params.discounts || []).map((d) => ({ id: `di_${seq += 1}`, coupon: { id: d.coupon } }));
        return clone(sub);
      },
    },
    invoices: {
      list: ({ customer }) => ({
        async* [Symbol.asyncIterator]() { for (const inv of invoices.values()) if (inv.customer === customer) yield clone(inv); },
      }),
      retrieve: async (id) => clone(invoices.get(id)),
    },
  };
  const w = {
    db, stripe, docs, subs, invoices, at: T0,
    stats: { writes: 0, updates: [], retrieves: 0, failStripe: false },
    doc: (path) => docs.get(path),
    /** A person with a subscription. email and card default to their own. */
    person(uid, plan = 'month', { email = `${uid}@example.com`, card = `card_${uid}`, sub = `sub_${uid}`, isActive = true } = {}) {
      subs.set(sub, {
        id: sub, status: 'active', discounts: [],
        customer: { id: `cus_${uid}`, email, discount: null, invoice_settings: { default_payment_method: null } },
        default_payment_method: { id: `pm_${uid}`, card: { fingerprint: card } },
        items: { data: [{ price: { recurring: { interval: plan } } }] },
      });
      docs.set(`users/${uid}`, { isActive, subscriptionId: sub });
      return sub;
    },
    /** A paid bill on a person's subscription. */
    bill(uid, { at = w.at, paid = null, plan = 'month', sub = `sub_${uid}`, reason = 'subscription_cycle', free = false } = {}) {
      const list = L.PLANS[plan].list;
      const id = `in_${seq += 1}`;
      invoices.set(id, {
        id, customer: `cus_${uid}`, subscription: sub, status: 'paid', paid: true,
        subtotal: free ? 0 : list, amount_paid: paid == null ? (free ? 0 : list) : paid,
        billing_reason: reason, created: Math.floor(at / 1000), status_transitions: { paid_at: Math.floor(at / 1000) },
        lines: { data: [{ price: { recurring: { interval: plan } }, period: { end: Math.floor((at + (plan === 'week' ? 7 : 30) * DAY) / 1000) } }] },
        discounts: [], charge: { refunded: false, amount_refunded: 0, disputed: false },
      });
      return id;
    },
    sync: (uid, sub = `sub_${uid}`, now = w.at) => S.syncMember({ db, stripe, uid, subscriptionId: sub, full: true, now, log: quiet }),
  };
  return w;
}

/** A member with `bills` paid monthly bills, synced, so they have a record and an invite code. */
async function member(w, uid, bills = 2, plan = 'month') {
  w.person(uid, plan);
  const span = plan === 'week' ? 7 : 30;
  for (let i = 0; i < bills; i += 1) w.bill(uid, { at: T0 - (bills - i) * span * DAY, plan, reason: i === 0 ? 'subscription_create' : 'subscription_cycle' });
  await w.sync(uid);
  return w.doc(`ladder_members/${uid}`);
}

// ── Invite codes ──
{
  const a = L.referralCode('uidAlpha');
  eq(a, L.referralCode('uidAlpha'), 'a code is the same every time');
  ok(L.isReferralCode(a) && a.length === 8, 'a code is 8 allowed letters');
  ok(a !== L.referralCode('uidBeta'), 'two members have different codes');
  ok(!a.includes('uidAlpha'), 'a code does not carry the member id');
  eq(L.referralCode(''), null, 'no member, no code');
  for (const bad of ['', 'ABC', 'ABCDEFGI', 'abcdefgh', 'ABCDEFG0', 'ABCDEFGHJ', null, 12345678]) ok(!L.isReferralCode(bad), `not a code: ${bad}`);
  const seen = new Set();
  for (let i = 0; i < 5000; i += 1) seen.add(L.referralCode(`member-${i}`));
  eq(seen.size, 5000, '5,000 members, 5,000 different codes');
  eq(L.friendsCounted([{ kind: 'referral' }, { kind: 'cold_week', steps: 2 }, { kind: 'referral' }]), 2, 'friends counted: only friends');
  eq(L.friendsCounted(Array(9).fill({ kind: 'referral' })), 4, 'friends counted: stops at four');
  eq([L.RULES.referralSteps, L.RULES.referralsThatCount, L.RULES.referralHoldDays, L.RULES.referralMinShare], [3, 4, 14, 0.5], 'the rules: 3 steps, 4 friends, 14 days, half price');
}

// ── Same person? ──
{
  eq(R.plainEmail('Dale.K+promo@GMail.com'), 'dalek@gmail.com', 'gmail: dots and +tag do not make a new person');
  eq(R.plainEmail('a.b+x@googlemail.com'), 'ab@gmail.com', 'googlemail is gmail');
  eq(R.plainEmail('a.b+x@work.com'), 'a.b@work.com', 'elsewhere: +tag goes, dots stay');
  eq([R.plainEmail(''), R.plainEmail(null), R.plainEmail('nope')], [null, null, null], 'no address, no answer');
  const p = (customerId, email, card) => ({ customerId, email, card });
  eq(R.samePerson(p('c1', 'a@x.com', 'f1'), p('c2', 'b@x.com', 'f2')), null, 'different in every way: two people');
  eq(R.samePerson(p('c1', 'a@x.com', 'f1'), p('c1', 'b@x.com', 'f2')), 'same_customer', 'same customer');
  eq(R.samePerson(p('c1', 'a@x.com', 'f1'), p('c2', 'a@x.com', 'f2')), 'same_email', 'same email');
  eq(R.samePerson(p('c1', 'a@x.com', 'f1'), p('c2', 'b@x.com', 'f1')), 'same_card', 'same card');
  eq(R.samePerson(p('c1', null, null), p('c2', null, null)), null, 'nothing to compare is not a match');
  ok(!R.friendTag('uidAlpha').includes('uidAlpha') && R.friendTag('uidAlpha') === R.friendTag('uidAlpha'), 'the tag on the member record does not say who the friend is');
}

// ── The friend's first real bill ──
{
  const inv = (o) => ({ id: o.id || 'in_x', subscription: o.sub || 'sub_f', status: 'paid', paid: true, subtotal: o.subtotal ?? 2599, amount_paid: o.paid ?? 2599, billing_reason: o.reason || 'subscription_cycle', created: o.at || 100, status_transitions: { paid_at: o.at || 100 }, lines: { data: [{ price: { recurring: { interval: o.plan || 'month' } }, period: { end: 200 } }] }, discounts: [] });
  const trial = inv({ id: 'in_t', subtotal: 0, paid: 0, reason: 'subscription_create', at: 10 });
  eq(R.firstPayment([], 'sub_f'), { state: 'none' }, 'no bills: nothing to judge');
  eq(R.firstPayment([trial], 'sub_f'), { state: 'none' }, 'a free-trial bill alone: nothing to judge yet');
  eq(R.firstPayment([trial, inv({ id: 'in_1', at: 50 })], 'sub_f').state, 'counts', 'trial, then a full-price bill: counts');
  eq(R.firstPayment([inv({ id: 'in_2', at: 90 }), trial, inv({ id: 'in_1', at: 50 })], 'sub_f').invoiceId, 'in_1', 'the first real bill is the one judged, whatever order they arrive in');
  eq(R.firstPayment([inv({ paid: 1741 })], 'sub_f').state, 'counts', '33% off: more than half, counts');
  eq(R.firstPayment([inv({ paid: 1300 })], 'sub_f').state, 'counts', 'exactly half (rounded up): counts');
  eq(R.firstPayment([inv({ paid: 1299 })], 'sub_f'), { state: 'rejected', reason: 'under_half_price' }, 'a cent under half: never counts');
  eq(R.firstPayment([inv({ paid: 0, at: 10 }), inv({ id: 'in_2', at: 50 })], 'sub_f'), { state: 'rejected', reason: 'under_half_price' }, 'first bill made free by a coupon: never counts, even after a later full one');
  eq(R.firstPayment([inv({ sub: 'sub_old', at: 5 }), inv({ at: 50 })], 'sub_f'), { state: 'rejected', reason: 'not_new' }, 'paid on an earlier subscription: not a new member');
  eq(R.firstPayment([inv({ sub: 'sub_old', subtotal: 0, paid: 0, at: 5 }), inv({ at: 50 })], 'sub_f').state, 'counts', 'an earlier free trial that was never paid for: still new');
  eq(R.firstPayment([inv({ plan: 'year', subtotal: 15000, paid: 15000 })], 'sub_f').plan, 'year', 'a friend on yearly counts');
  eq(R.firstPayment([inv({ plan: 'week', subtotal: 799, paid: 399 })], 'sub_f').state, 'rejected', 'weekly under half: no');
  eq(R.firstPayment([inv({ plan: 'week', subtotal: 799, paid: 400 })], 'sub_f').state, 'counts', 'weekly at half: yes');
  eq(R.firstPayment([inv({ reason: 'subscription_update' })], 'sub_f'), { state: 'rejected', reason: 'not_a_plan_bill' }, 'a bill for a plan change is not a first payment');
}

// ── Using a code ──
{
  const w = world();
  const m = await member(w, 'mia');
  const code = m.refCode;
  eq(code, L.referralCode('mia'), 'a member record carries their code when friends are on');
  eq([m.friendsCounted, m.friendsWaiting], [0, 0], 'and starts with no friends');

  eq(await R.claim({ db: w.db, uid: 'fay', code: 'nope' }), { ok: false, reason: 'bad_code' }, 'not a code');
  eq(await R.claim({ db: w.db, uid: 'fay', code: L.referralCode('nobody') }), { ok: false, reason: 'unknown_code' }, 'a code nobody has');
  eq(await R.claim({ db: w.db, uid: 'mia', code }), { ok: false, reason: 'own_code' }, 'your own code');
  eq(await R.claim({ db: w.db, uid: '', code }), { ok: false, reason: 'bad_code' }, 'nobody signed in');
  await member(w, 'old');
  eq(await R.claim({ db: w.db, uid: 'old', code }), { ok: false, reason: 'not_new' }, 'already a member: cannot be invited');
  w.docs.set('users/trial', { isActive: true });
  eq(await R.claim({ db: w.db, uid: 'trial', code }), { ok: false, reason: 'not_new' }, 'already subscribed (active account): cannot be invited');
  eq(w.doc('ladder_referrals/old'), undefined, 'nothing is written for a refusal');

  eq(await R.claim({ db: w.db, uid: 'fay', code, now: T0 }), { ok: true, reason: null }, 'a new person with a real code: taken');
  eq(w.doc('ladder_referrals/fay'), { v: 1, code, referrerUid: 'mia', status: 'claimed', claimedAt: new Date(T0).toISOString() }, 'the invite is written');
  const m2 = await member(w, 'max');
  eq(await R.claim({ db: w.db, uid: 'fay', code: m2.refCode }), { ok: false, reason: 'already_claimed' }, 'a second code for the same person is refused');
  eq(w.doc('ladder_referrals/fay').referrerUid, 'mia', 'the first invite stands');

  w.docs.set('ladder_members/mia', { ...w.doc('ladder_members/mia'), away: true });
  eq(await R.claim({ db: w.db, uid: 'new2', code }), { ok: false, reason: 'unknown_code' }, 'the member has left: their code no longer works');
}
for (const config of [null, { mode: 'off', referrals: true }, { mode: 'on', everyone: true }, { mode: 'shadow' }]) {
  const w = world({ mode: 'on', everyone: true, referrals: true });
  const m = await member(w, 'mia');
  if (config) w.docs.set('ladder_config/program', config); else w.docs.delete('ladder_config/program');
  eq(await R.claim({ db: w.db, uid: 'fay', code: m.refCode }), { ok: false, reason: 'closed' }, `friends not switched on (${JSON.stringify(config)}): closed`);
  eq(w.doc('ladder_referrals/fay'), undefined, 'and nothing is written');
}

// ── Friends switched off: the record is exactly as before ──
{
  const w = world({ mode: 'on', everyone: true });
  const m = await member(w, 'mia');
  ok(!('refCode' in m) && !('friendsCounted' in m) && !('friendsWaiting' in m), 'friends off: no code or friend counts on the record');
  const before = w.stats.retrieves;
  eq(await R.noteFriendPayment({ db: w.db, stripe: w.stripe, uid: 'mia', subscriptionId: 'sub_mia' }), { done: false }, 'friends off: a payment is not looked at');
  eq(w.stats.retrieves, before, 'and Stripe is not read');
  const t = await R.settle({ db: w.db, stripe: w.stripe, log: quiet });
  eq([t.open, t.granted, t.errors], [false, 0, 0], 'friends off: the nightly part does nothing');
}

// ── A friend pays, the wait, the steps ──
{
  const w = world();
  const m = await member(w, 'mia', 2);
  eq([m.position, m.nextBillCents], [2, 2131], 'the member: 2 payments, next bill $21.31');
  eq(w.subs.get('sub_mia').discounts.map((d) => d.coupon.id), ['ladder_month_off468'], 'and Stripe holds that price');
  await R.claim({ db: w.db, uid: 'fay', code: m.refCode, now: T0 });

  // The friend starts a free trial.
  w.person('fay');
  w.bill('fay', { at: T0, free: true, reason: 'subscription_create' });
  await w.sync('fay');
  eq(await R.noteFriendPayment({ db: w.db, stripe: w.stripe, uid: 'fay', subscriptionId: 'sub_fay', now: T0 }), { done: false }, 'a free-trial bill: nothing yet');
  eq(w.doc('ladder_referrals/fay').status, 'claimed', 'still waiting for a first payment');

  // The trial ends and the friend pays.
  const paidAt = T0 + 7 * DAY;
  const inv = w.bill('fay', { at: paidAt });
  const out = await R.noteFriendPayment({ db: w.db, stripe: w.stripe, uid: 'fay', subscriptionId: 'sub_fay', now: paidAt });
  eq([out.done, out.status], [true, 'pending'], 'the first real payment starts the wait');
  const r = w.doc('ladder_referrals/fay');
  eq([r.status, r.invoiceId, r.plan, r.holdsUntil, r.referrerSubscriptionId], ['pending', inv, 'month', new Date(paidAt + 14 * DAY).toISOString(), 'sub_mia'], 'the wait is 14 days from the payment');
  eq(w.doc('ladder_members/mia').friendsWaiting, 1, 'the member sees one friend in the wait');
  eq(w.doc('ladder_members/mia').position, 2, 'and has not moved yet');
  eq((await R.noteFriendPayment({ db: w.db, stripe: w.stripe, uid: 'fay', subscriptionId: 'sub_fay', now: paidAt })).done, false, 'a second payment by the friend changes nothing');

  // A sync of the member in between keeps the count.
  await w.sync('mia', 'sub_mia', paidAt + DAY);
  eq(w.doc('ladder_members/mia').friendsWaiting, 1, 'a sync in between keeps the friend in the wait');

  // The nightly check, 13 days in: too soon.
  let t = await R.settle({ db: w.db, stripe: w.stripe, now: paidAt + 13 * DAY, log: quiet });
  eq([t.open, t.waiting, t.granted], [true, 1, 0], 'day 13: still waiting');
  eq(w.doc('ladder_members/mia').position, 2, 'no steps before the wait is over');

  // Day 14: it counts.
  const updatesBefore = w.stats.updates.length;
  t = await R.settle({ db: w.db, stripe: w.stripe, now: paidAt + 14 * DAY, log: quiet });
  eq([t.waiting, t.granted, t.rejected, t.errors], [0, 1, 0, 0], 'day 14: counted');
  const after = w.doc('ladder_members/mia');
  eq([after.payments, after.lead, after.position, after.nextBillCents], [2, 3, 5, 1892], 'the member skips 3 steps: 2 payments, position 5, next bill $18.92');
  eq([after.friendsCounted, after.friendsWaiting], [1, 0], 'one friend counted, none waiting');
  eq(after.record.boosts.length, 1, 'one boost on the record');
  ok(!JSON.stringify(after).includes('fay'), 'the member record does not say who the friend is');
  eq(w.stats.updates.length, updatesBefore + 1, 'Stripe is changed once');
  eq(w.subs.get('sub_mia').discounts.map((d) => d.coupon.id), ['ladder_month_off707'], 'to exactly one discount, the one for $18.92');
  eq(after.priceSet, true, 'and the record says Stripe holds it');
  eq(w.doc('ladder_referrals/fay').status, 'granted', 'the invite is marked counted');

  // Running it again changes nothing.
  t = await R.settle({ db: w.db, stripe: w.stripe, now: paidAt + 15 * DAY, log: quiet });
  eq([t.granted, t.waiting], [0, 0], 'the next night: nothing to do');
  eq(w.doc('ladder_members/mia').record.boosts.length, 1, 'no second boost for the same friend');
  eq(w.stats.updates.length, updatesBefore + 1, 'and Stripe is not touched again');

  // The member's own next payment keeps the steps.
  w.bill('mia', { at: paidAt + 20 * DAY, paid: 1892 });
  await w.sync('mia', 'sub_mia', paidAt + 20 * DAY);
  const later = w.doc('ladder_members/mia');
  eq([later.payments, later.position, later.nextBillCents, later.friendsCounted], [3, 6, 1850, 1], 'after the member pays again: 3 payments, position 6, next $18.50');
}

// ── Never counts ──
async function invited(setup) {
  const w = world();
  const m = await member(w, 'mia', 2);
  await R.claim({ db: w.db, uid: 'fay', code: m.refCode, now: T0 });
  const opts = setup(w) || {};
  if (!w.subs.has('sub_fay')) w.person('fay', opts.plan || 'month', opts.person || {});
  if (!opts.noBill) w.bill('fay', { at: T0, ...(opts.bill || {}) });
  const out = await R.noteFriendPayment({ db: w.db, stripe: w.stripe, uid: 'fay', subscriptionId: 'sub_fay', now: T0 });
  return { w, out, r: w.doc('ladder_referrals/fay') };
}
{
  let x = await invited(() => ({ person: { email: 'mia+two@example.com' } }));
  eq([x.r.status, x.r.reason], ['rejected', 'same_email'], 'the member inviting their own second address: never counts');
  x = await invited(() => ({ person: { card: 'card_mia' } }));
  eq([x.r.status, x.r.reason], ['rejected', 'same_card'], 'paying with the member\'s card: never counts');
  x = await invited(() => ({ bill: { paid: 0 } }));
  eq([x.r.status, x.r.reason], ['rejected', 'under_half_price'], 'a first bill made free by a coupon: never counts');
  x = await invited((w) => { w.bill('fay', { at: T0 - 90 * DAY, sub: 'sub_fay_old' }); });
  eq([x.r.status, x.r.reason], ['rejected', 'not_new'], 'someone who paid before: never counts');
  x = await invited((w) => { w.docs.set('ladder_members/mia', { ...w.doc('ladder_members/mia'), away: true }); });
  eq([x.r.status, x.r.reason], ['lapsed', 'member_left'], 'the member left before the friend paid: nothing');
  for (const y of [x]) eq(y.w.doc('ladder_members/mia').friendsWaiting || 0, 0, 'and nobody is shown as waiting');
  x = await invited(() => ({ plan: 'year', bill: { plan: 'year' } }));
  eq([x.r.status, x.r.plan], ['pending', 'year'], 'a friend who joins on yearly counts');
  x = await invited(() => ({ bill: { paid: 1741 } }));
  eq(x.r.status, 'pending', 'a friend on 33% off counts');
}

// ── Refunded during the wait ──
{
  const { w, r } = await invited(() => ({}));
  w.invoices.get(r.invoiceId).charge.refunded = true;
  const t = await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 14 * DAY, log: quiet });
  eq([t.granted, t.rejected], [0, 1], 'refunded inside 14 days: not counted');
  eq([w.doc('ladder_referrals/fay').status, w.doc('ladder_referrals/fay').reason], ['rejected', 'refunded_or_disputed'], 'the invite is turned down for good');
  eq([w.doc('ladder_members/mia').position, w.doc('ladder_members/mia').friendsWaiting, w.doc('ladder_members/mia').record.boosts.length], [2, 0, 0], 'the member does not move and nobody is waiting');
}
{
  const { w, r } = await invited(() => ({}));
  w.invoices.get(r.invoiceId).charge.disputed = true;
  const t = await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 14 * DAY, log: quiet });
  eq([t.granted, t.rejected], [0, 1], 'disputed inside 14 days: not counted');
}

// ── Leave and come back starts over, friends included ──
{
  const { w } = await invited(() => ({}));
  // The member cancels and signs up again before the friend's wait is over.
  w.person('mia', 'month', { sub: 'sub_mia_2' });
  w.bill('mia', { at: T0 + 5 * DAY, sub: 'sub_mia_2', reason: 'subscription_create' });
  await w.sync('mia', 'sub_mia_2', T0 + 5 * DAY);
  eq([w.doc('ladder_members/mia').position, w.doc('ladder_members/mia').friendsWaiting], [1, 0], 'back on a new subscription: payment 1, nobody waiting');
  const t = await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 14 * DAY, log: quiet });
  eq([t.granted, t.lapsed], [0, 1], 'the friend from before they left does not count');
  eq(w.doc('ladder_members/mia').record.boosts.length, 0, 'no steps carried over');
}
{
  const { w } = await invited(() => ({}));
  await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 14 * DAY, log: quiet });
  eq([w.doc('ladder_members/mia').position, w.doc('ladder_members/mia').friendsCounted], [5, 1], 'a friend counted: position 5');
  w.person('mia', 'month', { sub: 'sub_mia_2' });
  w.bill('mia', { at: T0 + 40 * DAY, sub: 'sub_mia_2', reason: 'subscription_create' });
  await w.sync('mia', 'sub_mia_2', T0 + 40 * DAY);
  const back = w.doc('ladder_members/mia');
  eq([back.payments, back.lead, back.position, back.nextBillCents, back.friendsCounted, back.record.boosts.length], [1, 0, 1, 2308, 0, 0], 'cancel and sign up again: the friend\'s steps are gone too, payment 1 at $23.08 next');
}

// ── Only four friends earn steps ──
{
  const w = world();
  const m = await member(w, 'mia', 2);
  for (let i = 1; i <= 5; i += 1) {
    const f = `friend${i}`;
    await R.claim({ db: w.db, uid: f, code: m.refCode, now: T0 });
    w.person(f);
    w.bill(f, { at: T0 });
    await R.noteFriendPayment({ db: w.db, stripe: w.stripe, uid: f, subscriptionId: `sub_${f}`, now: T0 });
  }
  eq(w.doc('ladder_members/mia').friendsWaiting, 5, 'five friends in the wait');
  const t = await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 14 * DAY, log: quiet });
  eq([t.granted, t.errors], [5, 0], 'all five are recorded');
  const a = w.doc('ladder_members/mia');
  eq([a.lead, a.position, a.nextBillCents, a.friendsCounted, a.friendsWaiting], [12, 14, 1715, 4, 0], 'but only four earn steps: 12 steps, position 14, next $17.15');
  eq(w.subs.get('sub_mia').discounts.length, 1, 'still exactly one discount in Stripe');
}

// ── Weekly member ──
{
  const w = world();
  const m = await member(w, 'wes', 3, 'week');
  eq([m.position, m.nextBillCents], [3, 710], 'weekly, 3 payments: next $7.10');
  await R.claim({ db: w.db, uid: 'fay', code: m.refCode, now: T0 });
  w.person('fay');
  w.bill('fay', { at: T0 });
  await R.noteFriendPayment({ db: w.db, stripe: w.stripe, uid: 'fay', subscriptionId: 'sub_fay', now: T0 });
  await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 14 * DAY, log: quiet });
  const a = w.doc('ladder_members/wes');
  eq([a.lead, a.position, a.nextBillCents], [3, 16, L.priceAt('week', 17)], 'a friend moves a weekly member 13 weekly bills (3 monthly steps)');
  eq(w.subs.get('sub_wes').discounts.map((d) => d.coupon.id), [L.couponFor('week', L.priceAt('week', 17)).id], 'and Stripe holds that weekly price');
}

// ── Record-only mode: steps are recorded, Stripe is left alone ──
{
  const w = world({ mode: 'shadow', referrals: true });
  const m = await member(w, 'mia', 2);
  await R.claim({ db: w.db, uid: 'fay', code: m.refCode, now: T0 });
  w.person('fay');
  w.bill('fay', { at: T0 });
  await R.noteFriendPayment({ db: w.db, stripe: w.stripe, uid: 'fay', subscriptionId: 'sub_fay', now: T0 });
  await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 14 * DAY, log: quiet });
  eq([w.doc('ladder_members/mia').position, w.doc('ladder_members/mia').priceSet], [5, false], 'record-only: the steps are recorded');
  eq(w.stats.updates.length, 0, 'and Stripe is never changed');
}

// ── The nightly part also catches what the webhook missed, and clears old invites ──
{
  const w = world();
  const m = await member(w, 'mia', 2);
  await R.claim({ db: w.db, uid: 'fay', code: m.refCode, now: T0 });
  await R.claim({ db: w.db, uid: 'ghost', code: m.refCode, now: T0 });
  w.person('fay');
  w.bill('fay', { at: T0 + DAY });
  await w.sync('fay', 'sub_fay', T0 + DAY);
  let t = await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 2 * DAY, log: quiet });
  eq([t.started, t.waiting, t.expired], [1, 1, 0], 'a first payment the webhook missed is picked up at night');
  eq(w.doc('ladder_referrals/ghost').status, 'claimed', 'an invite never used stays open for now');
  t = await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 46 * DAY, log: quiet });
  eq([t.expired, t.granted], [1, 1], 'after 45 days an invite never used is closed; the paid one counts');
  eq(w.doc('ladder_referrals/ghost').status, 'expired', 'closed');
}

// ── Nothing here can fail a payment ──
{
  const w = world();
  const m = await member(w, 'mia', 2);
  await R.claim({ db: w.db, uid: 'fay', code: m.refCode, now: T0 });
  w.person('fay');
  w.bill('fay', { at: T0 });
  await w.sync('fay');
  w.stats.failStripe = true;
  const out = await R.noteFriendPaymentSafely({ db: w.db, stripe: w.stripe, uid: 'fay', subscriptionId: 'sub_fay', now: T0, log: quiet });
  ok(out.done === false && typeof out.error === 'string', 'Stripe down: the safe version answers instead of throwing');
  eq(w.doc('ladder_referrals/fay').status, 'claimed', 'and the invite is left to try again');
  const t = await R.settle({ db: w.db, stripe: w.stripe, now: T0 + DAY, log: quiet });
  ok(t.errors >= 1 && t.granted === 0, 'the nightly part counts the error and carries on');
  const broken = { collection: () => { throw new Error('database is down'); } };
  eq((await R.noteFriendPaymentSafely({ db: broken, stripe: w.stripe, uid: 'fay', subscriptionId: 'sub_fay', log: quiet })).done, false, 'database down: still no throw (reads as switched off)');
  const t2 = await R.settle({ db: broken, stripe: w.stripe, log: quiet });
  eq(t2.granted, 0, 'database down: the nightly part does not throw');
  // The switch can be read, but the invites cannot.
  const half = { ...w.db, collection: (name) => { if (name === R.REFERRALS) throw new Error('invites cannot be read'); return w.db.collection(name); } };
  const t3 = await R.settle({ db: half, stripe: w.stripe, log: quiet });
  eq([t3.open, t3.granted, t3.errors], [true, 0, 1], 'invites unreadable: the nightly part counts one error and does not throw');
}

// ── A night that stopped half way does not count a friend twice ──
{
  const { w } = await invited(() => ({}));
  await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 14 * DAY, log: quiet });
  eq(w.doc('ladder_members/mia').record.boosts.length, 1, 'the friend is on the member record');
  // As if the run had stopped after moving the member and before marking the invite counted.
  w.docs.set('ladder_referrals/fay', { ...w.doc('ladder_referrals/fay'), status: 'pending' });
  const updates = w.stats.updates.length;
  const t = await R.settle({ db: w.db, stripe: w.stripe, now: T0 + 15 * DAY, log: quiet });
  const a = w.doc('ladder_members/mia');
  eq([t.granted, a.record.boosts.length, a.lead, a.position, a.friendsCounted], [1, 1, 3, 5, 1], 'the next night finishes the job: still one friend, 3 steps');
  eq(w.stats.updates.length, updates, 'and Stripe is not changed again');
}

console.log(`testSharpLadderReferrals: ${n} checks passed`);
