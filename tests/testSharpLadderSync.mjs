/**
 * The Sharp Ladder connected to stand-ins for Stripe and Firestore
 * (functions/src/sharpLadderSync.js): the off switch, shadow mode, the
 * small-group list, a full run, and failures.
 * Usage: node tests/testSharpLadderSync.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../functions/src/sharpLadder.js');
const S = require('../functions/src/sharpLadderSync.js');
const { ladderCardView } = await import('../src/lib/sharpLadderCard.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

const DAY = 86400;
const T0 = Date.UTC(2027, 0, 4) / 1000;
const SPAN = { week: 7 * DAY, month: 30 * DAY, year: 365 * DAY };
const quiet = { error: () => {}, log: () => {}, warn: () => {} };

const COUPONS = {};
for (const plan of ['month', 'week']) for (const c of L.allCoupons(plan)) COUPONS[c.id] = { id: c.id, amount_off: c.amountOff, percent_off: null };
COUPONS.SAVE33 = { id: 'SAVE33', amount_off: null, percent_off: 33 };

// ── A stand-in for Firestore ────────────────────────────────────────────
function fakeDb(config) {
  const docs = new Map();
  if (config) docs.set('ladder_config/program', config);
  const stats = { writes: 0, failConfig: false };
  const refOf = (path) => ({
    path,
    get: async () => {
      if (stats.failConfig && path.startsWith('ladder_config/')) throw new Error('unavailable');
      return { exists: docs.has(path), data: () => docs.get(path) };
    },
    set: async (data, opts) => {
      stats.writes += 1;
      docs.set(path, opts?.merge ? { ...(docs.get(path) || {}), ...data } : data);
    },
  });
  return {
    docs, stats,
    collection: (c) => ({ doc: (d) => refOf(`${c}/${d}`) }),
    runTransaction: async (fn) => fn({
      get: (ref) => ref.get(),
      set: (ref, data, opts) => { stats.writes += 1; docs.set(ref.path, opts?.merge ? { ...(docs.get(ref.path) || {}), ...data } : data); },
    }),
    member: (uid) => docs.get(`ladder_members/${uid}`),
  };
}

// ── A stand-in for Stripe: one customer, one subscription that bills itself ──
function fakeStripe(plan) {
  let seq = 0;
  const w = {
    at: T0,
    sub: { id: 'sub_1', status: 'active', customer: 'cus_1', discounts: [], items: { data: [{ price: { recurring: { interval: plan } } }] } },
    customer: { id: 'cus_1', discount: null },
    invoices: [],
    calls: { retrieveSub: [], retrieveInv: [], update: [], list: [] },
    failUpdates: 0,
    attach(couponId) { seq += 1; const d = { id: `di_${seq}`, coupon: COUPONS[couponId] }; w.sub.discounts.push(d); return d; },
    detach(couponId) { w.sub.discounts = w.sub.discounts.filter((d) => d.coupon.id !== couponId); },
    bill() {
      const list = L.PLANS[plan].list;
      let amount = list;
      for (const d of w.sub.discounts) amount -= d.coupon.amount_off != null ? d.coupon.amount_off : Math.round((list * d.coupon.percent_off) / 100);
      const invoice = {
        id: `in_${w.invoices.length + 1}`, customer: 'cus_1', subscription: 'sub_1', status: 'paid', amount_paid: Math.max(0, amount),
        billing_reason: w.invoices.length ? 'subscription_cycle' : 'subscription_create',
        discounts: w.sub.discounts.map((d) => ({ ...d })),
        charge: { id: `ch_${w.invoices.length + 1}`, refunded: false, amount_refunded: 0, disputed: false },
        status_transitions: { paid_at: w.at },
        lines: { data: [{ price: { recurring: { interval: plan } }, period: { start: w.at, end: w.at + SPAN[plan] } }] },
      };
      w.invoices.push(invoice);
      w.at += SPAN[plan];
      return invoice;
    },
  };
  // Like Stripe, fields come back as bare ids unless the caller asks for them to be expanded.
  const shape = (obj, fields, expand = []) => {
    const out = { ...obj };
    for (const f of fields) {
      if (expand.includes(f)) continue;
      if (Array.isArray(out[f])) out[f] = out[f].map((x) => x.id);
      else if (out[f] && typeof out[f] === 'object') out[f] = out[f].id;
    }
    return out;
  };
  w.api = {
    subscriptions: {
      retrieve: async (id, opts = {}) => {
        w.calls.retrieveSub.push(opts);
        if (id !== w.sub.id) throw new Error(`No such subscription: ${id}`);
        return shape({ ...w.sub, customer: w.customer }, ['discounts', 'customer'], opts.expand);
      },
      update: async (id, params, opts) => {
        w.calls.update.push({ id, params, opts });
        if (w.failUpdates > 0) { w.failUpdates -= 1; throw new Error('Stripe is having trouble'); }
        const list = params.discounts === '' ? [] : params.discounts;
        w.sub.discounts = list.map((item) => {
          if (item.discount) return w.sub.discounts.find((d) => d.id === item.discount);
          seq += 1;
          return { id: `di_${seq}`, coupon: COUPONS[item.coupon] };
        });
        return w.sub;
      },
    },
    invoices: {
      retrieve: async (id, opts = {}) => {
        w.calls.retrieveInv.push(opts);
        const inv = w.invoices.find((i) => i.id === id);
        if (!inv) throw new Error(`No such invoice: ${id}`);
        return shape(inv, ['discounts', 'charge'], opts.expand);
      },
      list: (params) => {
        w.calls.list.push(params);
        const expand = (params.expand || []).map((e) => e.replace(/^data\./, ''));
        const rows = w.invoices.filter((i) => i.customer === params.customer && i.status === 'paid').map((i) => shape(i, ['discounts', 'charge'], expand));
        return { async* [Symbol.asyncIterator]() { yield* rows; } };
      },
    },
  };
  return w;
}

const run = (db, w, extra = {}) => S.syncMember({ db, stripe: w.api, uid: 'u1', subscriptionId: 'sub_1', now: w.at * 1000, log: quiet, ...extra });
const payAndSync = async (db, w) => { const inv = w.bill(); return { inv, r: await run(db, w, { invoiceId: inv.id }) }; };

// ── The switch ──────────────────────────────────────────────────────────
eq(await S.readConfig(fakeDb()), { mode: 'off', only: [], everyone: false, referrals: false }, 'no config document: off');
eq((await S.readConfig(fakeDb({ mode: 'on', referrals: true }))).referrals, true, 'friends are on only when the switch says so');
eq((await S.readConfig(fakeDb({ mode: 'on', referrals: 'yes' }))).referrals, false, 'anything but true leaves friends off');
eq((await S.readConfig(fakeDb({ mode: 'ON' }))).mode, 'off', 'a mode we do not know: off');
eq((await S.readConfig(fakeDb({ mode: 'on', only: 'u1' }))).only, [], 'a malformed list is an empty list');
{
  const db = fakeDb({ mode: 'on', everyone: true });
  db.stats.failConfig = true;
  eq((await S.readConfig(db)).mode, 'off', 'config cannot be read: off');
}
eq(['off', 'shadow', 'on'].map((mode) => S.modeFor({ mode, only: [], everyone: false }, 'u1')), ['off', 'shadow', 'shadow'], 'on with nobody listed is shadow for everyone');
eq([S.modeFor({ mode: 'on', only: ['u1'], everyone: false }, 'u1'), S.modeFor({ mode: 'on', only: ['u1'], everyone: false }, 'u2')], ['on', 'shadow'], 'on for the listed member only');
eq(S.modeFor({ mode: 'on', only: [], everyone: true }, 'u9'), 'on', 'on for everyone');
eq(S.modeFor({ mode: 'shadow', only: ['u1'], everyone: true }, 'u1'), 'shadow', 'shadow overrides the list');

// ── Off: nothing is read from Stripe and nothing is written ─────────────
for (const config of [undefined, { mode: 'off' }, { mode: 'off', everyone: true, only: ['u1'] }]) {
  const db = fakeDb(config);
  const w = fakeStripe('month');
  const { r } = await payAndSync(db, w);
  eq([r.mode, r.done, db.stats.writes, w.calls.retrieveSub.length, w.calls.retrieveInv.length, w.calls.update.length], ['off', false, 0, 0, 0, 0], `off (${JSON.stringify(config)}): untouched`);
}

// ── Shadow: records kept, Stripe never changed, every bill stays at list ─
{
  const db = fakeDb({ mode: 'shadow' });
  const w = fakeStripe('month');
  for (let i = 1; i <= 6; i++) {
    const { inv, r } = await payAndSync(db, w);
    eq([inv.amount_paid, r.mode, r.applied, r.state.tenure, r.wants], [2599, 'shadow', false, i, L.couponFor('month', L.priceAt('month', i + 1)).id], `shadow bill ${i}: charged list, records what it would do`);
  }
  eq(w.calls.update.length, 0, 'shadow: Stripe was never changed');
  const doc = db.member('u1');
  eq([doc.mode, doc.tenure, doc.payments, doc.tier, doc.nextBillCents, doc.wants, Object.keys(doc.record.bills).length, doc.applied], ['shadow', 6, 6, 'Pro', 1850, 'ladder_month_off749', 6, null], 'shadow: the record shows step 6 and the coupon it would set');
  eq(doc.priceSet, false, 'shadow: Stripe does not hold that price, and the record says so');
  eq(ladderCardView(JSON.parse(JSON.stringify(doc))), null, 'shadow: the account page shows nothing');
}

// ── priceSet: true only while Stripe holds the price the record shows ───
{
  const db = fakeDb({ mode: 'shadow' });
  const w = fakeStripe('month');
  await run(db, w);
  eq([db.member('u1').tenure, db.member('u1').nextBillCents, db.member('u1').priceSet], [0, 2599, true], 'no payment yet: list price, which Stripe holds');
}

// ── Remove (the way back out): here it is shadow, even for listed members ─
{
  eq((await S.readConfig(fakeDb({ mode: 'remove', everyone: true }))).mode, 'remove', 'remove is a mode of its own');
  eq(S.modeFor({ mode: 'remove', only: ['u1'], everyone: true }, 'u1'), 'remove', 'remove overrides the list');
  const db = fakeDb({ mode: 'remove', everyone: true, only: ['u1'] });
  const w = fakeStripe('month');
  for (let i = 1; i <= 3; i++) {
    const { inv, r } = await payAndSync(db, w);
    eq([inv.amount_paid, r.mode, r.applied], [2599, 'remove', false], `remove bill ${i}: charged list, Stripe not changed`);
  }
  eq([w.calls.update.length, db.member('u1').mode, db.member('u1').tenure], [0, 'remove', 3], 'remove: the record is still kept, and no discount is ever set');
}

// ── On for a listed member: a full run matches the price table ──────────
for (const [plan, bills] of [['month', 28], ['week', 108]]) {
  const db = fakeDb({ mode: 'on', only: ['u1'] });
  const w = fakeStripe(plan);
  for (let i = 1; i <= bills; i++) {
    const { inv, r } = await payAndSync(db, w);
    eq(inv.amount_paid, L.priceAt(plan, i), `${plan} bill ${i} through the sync is the table price`);
    eq([r.mode, r.state.tenure], ['on', i], `${plan} bill ${i}: recorded`);
    // Stripe then tells us the subscription changed; that must settle with no further change.
    const again = await run(db, w);
    eq([again.wants, again.applied], [null, false], `${plan} bill ${i}: the follow-up event changes nothing`);
    eq(db.member('u1').priceSet, true, `${plan} bill ${i}: the record says Stripe holds the price it shows`);
    w.bill(); // what Stripe would charge next, without recording it
    const charged = w.invoices.pop().amount_paid;
    eq(charged, db.member('u1').nextBillCents, `${plan} bill ${i}: and the next bill really is that price`);
    // The account page, fed this very record, shows that same price.
    const card = ladderCardView(JSON.parse(JSON.stringify(db.member('u1'))));
    eq([card?.kind, card?.nextBillCents], ['ladder', charged], `${plan} bill ${i}: the account page shows the price that is charged`);
  }
  const prices = new Set(Array.from({ length: bills }, (_, i) => L.priceAt(plan, i + 1))).size;
  eq(w.calls.update.length, prices - 1, `${plan}: Stripe changed once per price drop`);
  ok(w.calls.update.every((c) => c.params.proration_behavior === 'none'), `${plan}: never a proration`);
  eq(new Set(w.calls.update.map((c) => c.opts.idempotencyKey)).size, w.calls.update.length, `${plan}: every change has its own key`);
  ok(w.calls.retrieveSub.every((o) => o.expand.includes('discounts') && o.expand.includes('customer')), `${plan}: discounts and customer are always asked for in full`);
  ok(w.calls.retrieveInv.every((o) => o.expand.includes('discounts') && o.expand.includes('charge')), `${plan}: bill discounts and charge are always asked for in full`);
  eq(db.member('u1').atFloor, true, `${plan}: record ends at the floor`);
}

// ── On, but this member is not on the list ──────────────────────────────
{
  const db = fakeDb({ mode: 'on', only: ['someone_else'] });
  const w = fakeStripe('month');
  const { r } = await payAndSync(db, w);
  eq([r.mode, r.applied, w.calls.update.length, db.member('u1').mode], ['shadow', false, 0, 'shadow'], 'not listed: shadow only');
}

// ── A Stripe update that fails is kept and tried again ──────────────────
{
  const db = fakeDb({ mode: 'on', everyone: true });
  const w = fakeStripe('month');
  w.failUpdates = 2;
  const { r } = await payAndSync(db, w);
  ok(!r.applied && /trouble/.test(r.error), 'update failed: reported, not thrown');
  eq([db.member('u1').tenure, db.member('u1').wants, /trouble/.test(db.member('u1').lastError.message), w.sub.discounts.length], [1, 'ladder_month_off291', true, 0], 'the bill is still recorded and the error kept');
  eq([db.member('u1').nextBillCents, db.member('u1').priceSet], [2308, false], 'while the update is failing the record shows $23.08 but says Stripe does not hold it');
  eq(ladderCardView(JSON.parse(JSON.stringify(db.member('u1')))), null, 'so the account page shows nothing rather than a price Stripe would not charge');
  const second = await run(db, w);
  ok(!second.applied && second.error, 'second try also fails');
  const third = await run(db, w);
  eq([third.applied, w.sub.discounts.map((d) => d.coupon.id), db.member('u1').lastError, db.member('u1').applied.wants], [true, ['ladder_month_off291'], null, 'ladder_month_off291'], 'third try sets the coupon and clears the error');
  eq(db.member('u1').priceSet, true, 'and now the record says Stripe holds the price');
  eq(new Set(w.calls.update.map((c) => c.opts.idempotencyKey)).size, 1, 'the retries reuse one key, so Stripe cannot apply it twice');
  w.bill();
  eq(w.invoices[1].amount_paid, 2308, 'the next bill is $23.08');
}

// ── A sync that blows up never reaches the webhook ──────────────────────
{
  const db = fakeDb({ mode: 'on', everyone: true });
  const broken = { subscriptions: { retrieve: async () => { throw new Error('boom'); } } };
  const r = await S.syncMemberSafely({ db, stripe: broken, uid: 'u1', subscriptionId: 'sub_1', log: quiet });
  eq([r.done, r.error], [false, 'boom'], 'safe wrapper: error returned, not thrown');
  await assert.rejects(() => S.syncMember({ db, stripe: broken, uid: 'u1', subscriptionId: 'sub_1', log: quiet }), /boom/);
  n++;
  eq((await S.syncMember({ db, stripe: broken, uid: null, subscriptionId: 'sub_1' })).done, false, 'no member id: nothing to do');
  eq((await S.syncMember({ db, stripe: broken, uid: 'u1', subscriptionId: null })).done, false, 'no subscription: nothing to do');
}

// ── A promo added and ended, driven by subscription events only ─────────
{
  const db = fakeDb({ mode: 'on', everyone: true });
  const w = fakeStripe('month');
  for (let i = 0; i < 3; i++) await payAndSync(db, w);
  eq(w.sub.discounts.map((d) => d.coupon.id), ['ladder_month_off572'], 'three bills: step 4 coupon');
  w.attach('SAVE33');
  let r = await run(db, w);
  eq([r.applied, r.wants, w.sub.discounts.map((d) => d.coupon.id), db.member('u1').eligible, db.member('u1').reason], [true, 'none', ['SAVE33'], false, 'coupon'], 'promo added: ladder coupon off, promo kept');
  eq([db.member('u1').nextBillCents, db.member('u1').priceSet], [null, true], 'on a promo: no ladder price is shown, and no ladder discount is left on');
  await payAndSync(db, w); await payAndSync(db, w);
  eq(w.invoices.slice(3).map((i) => i.amount_paid), [1741, 1741], 'two promo bills at the promo price');
  w.detach('SAVE33');
  r = await run(db, w);
  eq([r.applied, w.sub.discounts.map((d) => d.coupon.id), db.member('u1').tenure], [true, ['ladder_month_off572'], 3], 'promo ended: back at step 4');
  const { inv } = await payAndSync(db, w);
  eq([inv.amount_paid, db.member('u1').tenure], [2027, 4], 'the next bill is $20.27 and counts');
}

// ── Rebuilding from Stripe (nightly check, and the credit for current members) ──
{
  // A member who paid five full-price bills before the ladder existed.
  const w = fakeStripe('month');
  for (let i = 0; i < 5; i++) w.bill();
  eq(w.invoices.map((i) => i.amount_paid), [2599, 2599, 2599, 2599, 2599], 'five bills at list before the ladder');

  const shadow = fakeDb({ mode: 'shadow' });
  let r = await run(shadow, w, { full: true });
  eq([r.state.tenure, r.wants, r.applied, w.calls.update.length, shadow.member('u1').savedCents], [5, 'ladder_month_off707', false, 0, 0], 'shadow credit: step 5 worked out, Stripe untouched');

  const db = fakeDb({ mode: 'on', everyone: true });
  r = await run(db, w, { full: true });
  eq([r.state.tenure, r.applied, w.sub.discounts.map((d) => d.coupon.id)], [5, true, ['ladder_month_off707']], 'credit: five payments counted, coupon set');
  ok(w.calls.list.every((p) => p.status === 'paid' && p.customer === 'cus_1' && p.expand.includes('data.discounts') && p.expand.includes('data.charge')), 'the list asks for paid bills with discounts and charges in full');
  w.bill();
  eq(w.invoices[5].amount_paid, 1892, 'their sixth bill is $18.92');

  // The record drifts (a bill we never heard about, a refund we never heard about): a rebuild puts it right.
  w.bill();
  w.invoices[1].charge = { ...w.invoices[1].charge, refunded: true };
  const writesBefore = db.stats.writes;
  r = await run(db, w, { full: true });
  eq([r.state.tenure, Object.keys(db.member('u1').record.bills).length, db.member('u1').record.bills.in_2.refunded], [6, 7, true], 'rebuild: missed bill added, refund seen');
  ok(db.stats.writes > writesBefore, 'rebuild wrote the corrected record');

  // Run again with nothing new: no write, no Stripe change.
  await run(db, w, { full: true });
  const settledWrites = db.stats.writes;
  const updates = w.calls.update.length;
  r = await run(db, w, { full: true });
  eq([db.stats.writes, w.calls.update.length, r.applied], [settledWrites, updates, false], 'rebuild with nothing new: nothing written, nothing changed');

  // Boosts on the record survive a rebuild.
  db.docs.set('ladder_members/u1', { ...db.member('u1'), record: { ...db.member('u1').record, boosts: [{ kind: 'referral' }] } });
  r = await run(db, w, { full: true });
  eq([r.state.lead, db.member('u1').record.boosts.length], [3, 1], 'a rebuild keeps the member\'s boosts');
}

// ── A bill that belongs to someone else is never recorded ───────────────
{
  const db = fakeDb({ mode: 'on', everyone: true });
  const w = fakeStripe('month');
  const inv = w.bill();
  inv.customer = 'cus_other';
  const r = await run(db, w, { invoiceId: inv.id });
  eq([r.state.tenure, Object.keys(db.member('u1').record.bills).length], [0, 0], 'a bill for another customer is ignored');
}

// ── Yearly and non-active subscriptions ─────────────────────────────────
{
  const db = fakeDb({ mode: 'on', everyone: true });
  const y = fakeStripe('year');
  const { inv, r } = await payAndSync(db, y);
  eq([inv.amount_paid, r.state.eligible, r.state.reason, r.applied, y.calls.update.length], [15000, false, 'yearly', false, 0], 'yearly: recorded, never changed');

  const w = fakeStripe('month');
  w.sub.status = 'past_due';
  const p = await payAndSync(db, w);
  eq([p.r.wants, p.r.applied, w.calls.update.length], [null, false, 0], 'past due: left alone');
}

// ── The webhook's own path: every paid bill is a rebuild from all of them ──
for (const [plan, bills] of [['month', 28], ['week', 108]]) {
  const w = fakeStripe(plan);
  const db = fakeDb({ mode: 'on', everyone: true });
  for (let i = 1; i <= bills; i++) {
    const inv = w.bill();
    const r = await run(db, w, { invoiceId: inv.id, full: true });
    if (inv.amount_paid !== L.priceAt(plan, i) || r.error) eq([i, inv.amount_paid, r.error], [i, L.priceAt(plan, i), undefined], `${plan} bill ${i}`);
  }
  eq(w.invoices.map((i) => i.amount_paid), Array.from({ length: bills }, (_, i) => L.priceAt(plan, i + 1)), `${plan}: ${bills} bills rebuilt each time, every one at the table price`);
  eq([w.calls.retrieveInv.length, w.calls.list.length], [0, bills], 'the paid bill is already in the list, so it is not fetched again');
  eq(Object.keys(db.member('u1').record.bills).length, bills, 'the record holds every bill once');
}
{
  // Stripe's list has not caught up with the bill that was just paid.
  const w = fakeStripe('month');
  const db = fakeDb({ mode: 'on', everyone: true });
  for (let i = 0; i < 3; i++) { const inv = w.bill(); await run(db, w, { invoiceId: inv.id, full: true }); }
  const inv = w.bill();
  const realList = w.api.invoices.list;
  w.api.invoices.list = (params) => {
    const rows = [];
    return { async* [Symbol.asyncIterator]() { for await (const row of realList(params)) if (row.id !== inv.id) rows.push(row); yield* rows; } };
  };
  const fetched = w.calls.retrieveInv.length;
  const r = await run(db, w, { invoiceId: inv.id, full: true });
  eq([r.state.tenure, w.calls.retrieveInv.length - fetched, r.wants, w.sub.discounts.map((d) => d.coupon.id)], [4, 1, 'ladder_month_off645', ['ladder_month_off645']], 'a just-paid bill missing from the list is read by id and still counted');
  w.api.invoices.list = realList;
  // A subscription change (no bill) is also a rebuild, and lands on the same place.
  const again = await run(db, w, { full: true });
  eq([again.state.tenure, again.wants, again.applied], [4, null, false], 'a subscription change rebuilds and finds nothing to do');
}

// ── Leave and come back: start over ─────────────────────────────────────
// Bills this customer paid on an earlier subscription, before the current one.
const earlier = (w, count, { subscription = 'sub_0' } = {}) => {
  for (let i = 0; i < count; i++) {
    const at = T0 - (count - i + 1) * SPAN.month;
    w.invoices.push({
      id: `in_old_${i + 1}`, customer: 'cus_1', ...(subscription ? { subscription } : {}), status: 'paid', amount_paid: 2599,
      billing_reason: i ? 'subscription_cycle' : 'subscription_create', discounts: [],
      charge: { id: `ch_old_${i + 1}`, refunded: false, amount_refunded: 0, disputed: false },
      status_transitions: { paid_at: at },
      lines: { data: [{ price: { recurring: { interval: 'month' } }, period: { start: at, end: at + SPAN.month } }] },
    });
  }
};
{
  // Seven full-price payments, then they cancelled. Now they are back on a new subscription.
  const db = fakeDb({ mode: 'on', everyone: true });
  const w = fakeStripe('month');
  earlier(w, 7);
  let r = await run(db, w, { full: true });
  eq([r.state.tenure, r.wants, r.applied, db.member('u1').nextBillCents, w.sub.discounts.length], [0, null, false, 2599, 0], 'back, nothing paid yet: at the start, first bill is list, nothing set in Stripe');
  let card = ladderCardView(JSON.parse(JSON.stringify(db.member('u1'))));
  eq([card?.kind, card?.start, card?.nextBillCents], ['ladder', true, 2599], 'the account page shows the start of the ladder at $25.99, not the old price');
  const prices = [];
  for (let i = 1; i <= 4; i++) {
    const inv = w.bill();
    if (i === 1) inv.billing_reason = 'subscription_create';
    r = await run(db, w, { invoiceId: inv.id, full: true });
    prices.push(inv.amount_paid);
    eq([r.state.tenure, db.member('u1').payments, Object.keys(db.member('u1').record.bills).length], [i, i, i], `back, bill ${i}: only bills since coming back are counted and kept`);
  }
  eq(prices, [2599, 2308, 2131, 2027], 'their bills run down the ladder from the top again');
  card = ladderCardView(JSON.parse(JSON.stringify(db.member('u1'))));
  eq([card?.nextBillCents, card?.payments], [1954, 4], 'and the account page shows the price that will be charged');
}
{
  // The webhook's lighter path (one bill, no rebuild) never carries an earlier subscription's bills either.
  const db = fakeDb({ mode: 'on', everyone: true });
  const w = fakeStripe('month');
  db.docs.set('ladder_members/u1', { v: 1, subscriptionId: 'sub_0', record: { v: 1, bills: { in_a: { id: 'in_a', plan: 'month', paid: true, amountPaid: 2599, billingReason: 'subscription_create', coupons: [], refunded: false, disputed: false, paidAt: 1, periodEnd: 2 } }, boosts: [], friendsPaying: 0, clubLostAt: null } });
  const inv = w.bill();
  const r = await run(db, w, { invoiceId: inv.id });
  eq([r.state.tenure, Object.keys(db.member('u1').record.bills), db.member('u1').subscriptionId], [1, ['in_1'], 'sub_1'], 'a record held for an earlier subscription is not carried into the new one');
  const next = w.bill();
  const r2 = await run(db, w, { invoiceId: next.id });
  eq([r2.state.tenure, Object.keys(db.member('u1').record.bills)], [2, ['in_1', 'in_2']], 'and on the same subscription the lighter path still adds up bill by bill');
}
{
  // An earlier bill that does not say which subscription it was for: the price waits.
  const db = fakeDb({ mode: 'on', everyone: true });
  const w = fakeStripe('month');
  earlier(w, 2, { subscription: null });
  const inv = w.bill();
  const r = await run(db, w, { invoiceId: inv.id, full: true });
  eq([db.member('u1').unreadable, r.wants, r.applied, w.calls.update.length], [2, null, false, 0], 'bills that do not name their subscription are held and nothing is set in Stripe');
  eq(ladderCardView(JSON.parse(JSON.stringify(db.member('u1')))), null, 'and the account page shows nothing');
}
{
  // Stripe's newest format names the subscription in a different place.
  const db = fakeDb({ mode: 'on', everyone: true });
  const w = fakeStripe('month');
  for (let i = 0; i < 3; i++) { const inv = w.bill(); inv.parent = { subscription_details: { subscription: inv.subscription } }; delete inv.subscription; }
  const r = await run(db, w, { full: true });
  eq([r.state.tenure, db.member('u1').unreadable, r.wants], [3, 0, 'ladder_month_off572'], 'a bill that names its subscription the new way is counted');
}

// ── The subscription ends: the record is marked away ────────────────────
{
  const db = fakeDb({ mode: 'on', everyone: true });
  const w = fakeStripe('month');
  for (let i = 0; i < 3; i++) await payAndSync(db, w);
  const showing = () => ladderCardView(JSON.parse(JSON.stringify(db.member('u1'))));
  eq(showing()?.nextBillCents, 2027, 'active member: the account page shows $20.27');
  eq(await S.markAway({ db, uid: 'u1', subscriptionId: 'sub_older' }), { marked: false }, 'news about some older subscription ending does not mark the current one');
  eq(showing()?.nextBillCents, 2027, 'still showing');
  const updates = w.calls.update.length;
  eq(await S.markAway({ db, uid: 'u1', subscriptionId: 'sub_1', now: w.at * 1000 }), { marked: true }, 'this subscription ended: marked');
  eq([db.member('u1').away, db.member('u1').priceSet, typeof db.member('u1').awayAt, db.member('u1').position], [true, false, 'string', 3], 'the record says away and no longer claims a price');
  eq([showing(), w.calls.update.length - updates], [null, 0], 'the account page shows nothing, and Stripe was not touched');
  const writes = db.stats.writes;
  eq([await S.markAway({ db, uid: 'u1', subscriptionId: 'sub_1' }), db.stats.writes - writes], [{ marked: false }, 0], 'marking twice writes nothing');
  eq(await S.markAway({ db, uid: 'nobody', subscriptionId: 'sub_1' }), { marked: false }, 'no record: nothing to mark');
  eq(await S.markAway({ db, uid: null }), { marked: false }, 'no member id: nothing to mark');
  // The same subscription is active after all (a late payment went through): the next sync clears the mark.
  const r = await run(db, w, { full: true });
  eq([db.member('u1').away, db.member('u1').awayAt, db.member('u1').priceSet, r.state.tenure, showing()?.nextBillCents], [undefined, undefined, true, 3, 2027], 'active again on the same subscription: mark cleared, steps kept, price shown');
}
{
  const off = fakeDb({ mode: 'off' });
  off.docs.set('ladder_members/u1', { v: 1, subscriptionId: 'sub_1' });
  eq([await S.markAway({ db: off, uid: 'u1', subscriptionId: 'sub_1' }), off.stats.writes], [{ marked: false }, 0], 'switched off: nothing is marked');
  const shadow = fakeDb({ mode: 'shadow' });
  shadow.docs.set('ladder_members/u1', { v: 1, subscriptionId: 'sub_1' });
  eq((await S.markAway({ db: shadow, uid: 'u1', subscriptionId: 'sub_1' })).marked, true, 'record-only mode still keeps the record honest');
  const broken = { collection: () => { throw new Error('boom'); } };
  const r = await S.markAwaySafely({ db: broken, uid: 'u1', subscriptionId: 'sub_1', log: quiet });
  eq(r.marked, false, 'the safe wrapper never throws');
}

console.log(`testSharpLadderSync: ${n} checks passed`);
