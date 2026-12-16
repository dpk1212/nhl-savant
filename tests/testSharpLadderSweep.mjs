/**
 * The Sharp Ladder sweep (functions/src/sharpLadderSweep.js): the nightly
 * check and the first credit for current members.
 * Usage: node tests/testSharpLadderSweep.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../functions/src/sharpLadder.js');
const W = require('../functions/src/sharpLadderSweep.js');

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

// ── Stand-ins: Firestore with a users collection, Stripe with many members ──
function world(config) {
  const docs = new Map();
  if (config) docs.set('ladder_config/program', config);
  const users = new Map();
  const subs = new Map();
  let seq = 0;
  const w = {
    docs, users, subs, at: T0,
    stats: { writes: 0, updates: [], retrieves: 0, lists: 0, subLists: 0, failSweepDoc: false },
    // Add a member. bills: how many paid bills they have. coupon: an outside coupon on every bill and on the subscription.
    add(uid, plan, bills, { coupon = null, isActive = true, withSub = true, status = 'active' } = {}) {
      const sub = { id: `sub_${uid}`, status, customer: { id: `cus_${uid}`, discount: null }, discounts: [], invoices: [], items: { data: [{ price: { recurring: { interval: plan } } }] } };
      if (coupon) sub.discounts.push({ id: `di_${seq += 1}`, coupon: COUPONS[coupon] });
      for (let i = 0; i < bills; i += 1) {
        const at = T0 + i * SPAN[plan];
        const list = L.PLANS[plan].list;
        const amount = coupon ? list - Math.round((list * COUPONS[coupon].percent_off) / 100) : list;
        sub.invoices.push({
          id: `in_${uid}_${i + 1}`, customer: sub.customer.id, subscription: sub.id, status: 'paid', amount_paid: amount,
          billing_reason: i ? 'subscription_cycle' : 'subscription_create',
          discounts: sub.discounts.map((d) => ({ ...d })),
          charge: { id: `ch_${uid}_${i + 1}`, refunded: false, amount_refunded: 0, disputed: false },
          status_transitions: { paid_at: at },
          lines: { data: [{ price: { recurring: { interval: plan } }, period: { start: at, end: at + SPAN[plan] } }] },
        });
      }
      w.at = Math.max(w.at, T0 + bills * SPAN[plan] - DAY);
      subs.set(sub.id, sub);
      users.set(uid, { isActive, ...(withSub ? { subscriptionId: sub.id } : {}) });
      return sub;
    },
    // Full-price bills this member paid on an EARLIER subscription, which ended `daysAway` days before the current one began.
    earlier(uid, plan, bills, { daysAway = 5, subscription = `sub_${uid}_old` } = {}) {
      const sub = subs.get(`sub_${uid}`);
      const start = T0 - daysAway * DAY - bills * SPAN[plan];
      for (let i = 0; i < bills; i += 1) {
        const at = start + i * SPAN[plan];
        sub.invoices.push({
          id: `in_${uid}_old_${i + 1}`, customer: sub.customer.id, ...(subscription ? { subscription } : {}), status: 'paid', amount_paid: L.PLANS[plan].list,
          billing_reason: i ? 'subscription_cycle' : 'subscription_create', discounts: [],
          charge: { id: `ch_${uid}_old_${i + 1}`, refunded: false, amount_refunded: 0, disputed: false },
          status_transitions: { paid_at: at },
          lines: { data: [{ price: { recurring: { interval: plan } }, period: { start: at, end: at + SPAN[plan] } }] },
        });
      }
    },
    member: (uid) => docs.get(`ladder_members/${uid}`),
    couponsOn: (uid) => subs.get(`sub_${uid}`).discounts.map((d) => d.coupon.id),
  };
  const refOf = (path) => ({
    path,
    get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
    set: async (data, opts) => {
      if (w.stats.failSweepDoc && path === 'ladder_config/last_sweep') throw new Error('unavailable');
      w.stats.writes += 1;
      docs.set(path, opts?.merge ? { ...(docs.get(path) || {}), ...data } : data);
    },
  });
  w.db = {
    collection: (c) => ({
      doc: (d) => refOf(`${c}/${d}`),
      get: async () => {
        assert.equal(c, 'ladder_members');
        if (w.stats.failMembersRead) throw new Error('unavailable');
        return { docs: [...docs].filter(([k]) => k.startsWith('ladder_members/')).map(([k, v]) => ({ id: k.slice('ladder_members/'.length), data: () => v })) };
      },
      where: (field, op, value) => ({
        get: async () => {
          assert.deepEqual([c, field, op, value], ['users', 'isActive', '==', true]);
          return { docs: [...users].filter(([, u]) => u.isActive === true).map(([id, u]) => ({ id, data: () => u })) };
        },
      }),
    }),
    runTransaction: async (fn) => fn({
      get: (ref) => ref.get(),
      set: (ref, data) => { w.stats.writes += 1; docs.set(ref.path, data); },
    }),
  };
  w.stripe = {
    subscriptions: {
      retrieve: async (id, opts = {}) => {
        w.stats.retrieves += 1;
        const sub = subs.get(id);
        if (!sub || sub.broken) throw new Error(`No such subscription: ${id}`);
        assert.deepEqual(opts.expand, ['discounts', 'customer']);
        const { invoices, ...rest } = sub; // eslint-disable-line no-unused-vars
        return rest;
      },
      update: async (id, params, opts) => {
        w.stats.updates.push({ id, params, opts });
        const sub = subs.get(id);
        if (sub.locked) throw new Error('This subscription cannot be updated');
        const list = params.discounts === '' ? [] : params.discounts;
        sub.discounts = list.map((item) => (item.discount ? sub.discounts.find((d) => d.id === item.discount) : { id: `di_${seq += 1}`, coupon: COUPONS[item.coupon] }));
        return sub;
      },
      list: (params) => {
        w.stats.subLists += 1;
        assert.deepEqual([params.status, params.expand], ['all', ['data.discounts']]);
        const rows = [...subs.values()].map(({ invoices, ...rest }) => rest); // eslint-disable-line no-unused-vars
        return { async* [Symbol.asyncIterator]() { yield* rows; } };
      },
    },
    invoices: {
      retrieve: async () => { throw new Error('the sweep never fetches one bill'); },
      list: (params) => {
        w.stats.lists += 1;
        assert.deepEqual([params.status, params.expand], ['paid', ['data.discounts', 'data.charge']]);
        const rows = [...subs.values()].flatMap((s) => s.invoices).filter((i) => i.customer === params.customer);
        return { async* [Symbol.asyncIterator]() { yield* rows; } };
      },
    },
  };
  return w;
}

function seeded(config) {
  const w = world(config);
  w.add('m1', 'month', 3);                       // three full-price months
  w.add('m2', 'week', 2);                        // two full-price weeks
  w.add('m3', 'year', 1);                        // yearly: not on the ladder
  w.add('m4', 'month', 4, { coupon: 'SAVE33' }); // on an outside coupon
  w.add('m5', 'month', 6, { isActive: false });  // no access: not looked at
  w.add('m6', 'month', 0, { withSub: false });   // free account, no subscription
  w.add('m7', 'month', 2).broken = true;         // Stripe cannot find it
  w.add('m8', 'month', 1, { status: 'trialing' }); // on a trial
  return w;
}
const sweep = (w, extra = {}) => W.sweep({ db: w.db, stripe: w.stripe, now: w.at * 1000, log: quiet, ...extra });

// ── Off: nothing at all ─────────────────────────────────────────────────
for (const config of [undefined, { mode: 'off' }, { mode: 'nonsense' }]) {
  const w = seeded(config);
  const r = await sweep(w);
  eq(r, { mode: 'off', members: 0 }, `off (${JSON.stringify(config)}): nothing looked at`);
  eq([w.stats.retrieves, w.stats.lists, w.stats.updates.length, w.stats.writes], [0, 0, 0, 0], 'no Stripe reads, no Stripe changes, no writes');
}

// ── Who is looked at ────────────────────────────────────────────────────
{
  const w = seeded({ mode: 'shadow' });
  eq((await W.listMembers(w.db)).map((m) => m.uid).sort(), ['m1', 'm2', 'm3', 'm4', 'm7', 'm8'], 'members with access and a subscription');
}

// ── Shadow: records and totals, Stripe untouched ────────────────────────
{
  const w = seeded({ mode: 'shadow' });
  const r = await sweep(w);
  eq([r.mode, r.members, r.looked, r.errors], ['shadow', 6, 5, 1], 'six members, five read, one Stripe failure does not stop the rest');
  eq([r.onLadder, r.offLadder, r.plans], [3, { yearly: 1, coupon: 1 }, { month: 2, week: 1 }], 'who is on and off the ladder');
  eq(r.positions, { 'month:3': 1, 'week:2': 1, 'month:1': 1 }, 'where they stand');
  eq(r.monthlyDiscountCents, (2599 - 2027) + Math.round((799 - 735) * (52 / 12)) + (2599 - 2308), 'what the ladder takes off per month');
  eq([r.wouldChange, r.changed, w.stats.updates.length], [2, 0, 0], 'two active members would get a discount; shadow changes nothing (the trial is left alone)');
  eq([w.member('m1').position, w.member('m1').nextBillCents, w.member('m1').mode, w.member('m1').wants], [3, 2027, 'shadow', 'ladder_month_off572'], 'm1 record');
  eq([w.member('m3').eligible, w.member('m3').reason, w.member('m4').eligible, w.member('m4').reason], [false, 'yearly', false, 'coupon'], 'yearly and coupon members are recorded as off');
  eq([w.member('m5'), w.member('m6'), w.member('m7')], [undefined, undefined, undefined], 'no record for members not read');
  const saved = w.docs.get('ladder_config/last_sweep');
  eq([saved.mode, saved.members, saved.onLadder, typeof saved.at], ['shadow', 6, 3, 'string'], 'totals are saved');
  ok(!JSON.stringify(saved).match(/m[1-8]|sub_|cus_/), 'and hold no member ids');
  eq(w.stats.lists, 5, 'each member is rebuilt from all their paid bills');
}

// ── On for a listed few: only they change ───────────────────────────────
{
  const w = seeded({ mode: 'on', only: ['m1'] });
  const r = await sweep(w);
  eq([r.mode, r.wouldChange, r.changed, w.stats.updates.length], ['on', 2, 1, 1], 'two would change, one is on the list');
  eq([w.couponsOn('m1'), w.couponsOn('m2'), w.couponsOn('m4')], [['ladder_month_off572'], [], ['SAVE33']], 'm1 credited; m2 untouched; the outside coupon untouched');
  eq([w.stats.updates[0].params.proration_behavior, typeof w.stats.updates[0].opts.idempotencyKey], ['none', 'string'], 'no proration, with an idempotency key');
  eq([w.member('m1').mode, w.member('m2').mode], ['on', 'shadow'], 'modes on the records');
}

// ── On for everyone: the first credit, then quiet ───────────────────────
{
  const w = seeded({ mode: 'on', everyone: true });
  let r = await sweep(w);
  eq([r.changed, w.couponsOn('m1'), w.couponsOn('m2'), w.couponsOn('m3'), w.couponsOn('m4'), w.couponsOn('m8')], [2, ['ladder_month_off572'], ['ladder_week_off64'], [], ['SAVE33'], []], 'everyone on the ladder is credited; yearly, coupon and trial members are not touched');
  r = await sweep(w);
  eq([r.wouldChange, r.changed, w.stats.updates.length], [0, 0, 2], 'second night: nothing to change');
  eq([w.member('m1').wants, w.member('m1').applied.wants], [null, 'ladder_month_off572'], 'the record shows the discount is on and nothing more is wanted');
  const writes = w.stats.writes;
  r = await sweep(w);
  eq([r.changed, w.stats.writes - writes], [0, 1], 'third night: only the totals are written');

  // A refund Stripe never told us about is picked up.
  w.subs.get('sub_m1').invoices[2].charge.refunded = true;
  r = await sweep(w);
  eq([r.changed, w.couponsOn('m1'), w.member('m1').position, w.member('m1').payments], [1, ['ladder_month_off468'], 2, 2], 'a refunded bill comes off the count and the discount steps back');

  // A promo added by hand since last night.
  const m2 = w.subs.get('sub_m2');
  m2.discounts.push({ id: 'di_promo', coupon: COUPONS.SAVE33 });
  r = await sweep(w);
  eq([w.couponsOn('m2'), w.member('m2').eligible], [['SAVE33'], false], 'a promo added by hand: the ladder discount comes off, the promo stays');
}

// ── Remove: the way back out ────────────────────────────────────────────
{
  // Everyone is credited, and one member also holds a promo next to the ladder discount.
  const w = seeded({ mode: 'on', everyone: true });
  await sweep(w);
  w.add('m9', 'month', 3);
  // One whose discount cannot be read, one Stripe refuses to change, one that has ended, one we have lost track of.
  w.add('m10', 'week', 2);
  w.add('m11', 'month', 2);
  w.add('m12', 'month', 5);
  w.add('m13', 'month', 4);
  await sweep(w);
  w.subs.get('sub_m9').discounts.push({ id: 'di_promo9', coupon: COUPONS.SAVE33 });
  w.subs.get('sub_m10').discounts.push('di_not_expanded');
  w.subs.get('sub_m11').locked = true;
  w.subs.get('sub_m12').status = 'canceled';
  w.users.delete('m13');
  eq([w.couponsOn('m1'), w.couponsOn('m2'), w.couponsOn('m9'), w.couponsOn('m13')], [['ladder_month_off572'], ['ladder_week_off64'], ['ladder_month_off572', 'SAVE33'], ['ladder_month_off645']], 'before: ladder discounts are on');

  w.docs.set('ladder_config/program', { mode: 'remove', everyone: true });
  const before = { updates: w.stats.updates.length, retrieves: w.stats.retrieves, lists: w.stats.lists };
  let r = await sweep(w);
  eq([r.mode, r.subscriptions, r.withLadder, r.removed, r.skipped, r.errors], ['remove', 12, 6, 4, 1, 1], 'every live subscription in Stripe is looked at; four cleared, one skipped, one failed');
  eq([w.couponsOn('m1'), w.couponsOn('m2'), w.couponsOn('m9'), w.couponsOn('m13')], [[], [], ['SAVE33'], []], 'ladder discounts are gone, the promo is kept, and the one we lost track of is found');
  eq(w.subs.get('sub_m9').discounts[0].id, 'di_promo9', 'the promo is the same one, not a new copy');
  eq([w.couponsOn('m4'), w.couponsOn('m3')], [['SAVE33'], []], 'members who were never on the ladder are untouched');
  eq(w.subs.get('sub_m10').discounts.length, 2, 'a subscription with a discount we cannot read is left exactly as it was');
  eq(w.subs.get('sub_m12').discounts.length, 1, 'an ended subscription is not touched');
  const made = w.stats.updates.slice(before.updates);
  ok(made.every((u) => u.params.proration_behavior === 'none' && typeof u.opts.idempotencyKey === 'string'), 'no proration, each with a key');
  eq(new Set(made.map((u) => u.opts.idempotencyKey)).size, made.length, 'each change has its own key');
  eq([w.stats.retrieves - before.retrieves, w.stats.lists - before.lists, w.stats.subLists], [0, 0, 1], 'it reads only Stripe’s subscription list');
  const saved = w.docs.get('ladder_config/last_sweep');
  eq([saved.mode, saved.removed, typeof saved.at], ['remove', 4, 'string'], 'the count is saved');
  ok(!JSON.stringify(saved).match(/m[0-9]|sub_|cus_/), 'and holds no member ids');

  w.subs.get('sub_m11').locked = false;
  r = await sweep(w);
  eq([r.withLadder, r.removed, r.skipped, r.errors], [2, 1, 1, 0], 'run again: only the one that failed is left to clear');
  r = await sweep(w);
  eq([r.withLadder, r.removed, r.skipped], [1, 0, 1], 'and again: nothing more to do');
}

// ── Leave and come back: start over ─────────────────────────────────────
{
  const w = world({ mode: 'on', everyone: true });
  w.add('r1', 'month', 2); w.earlier('r1', 'month', 6);              // six payments, left, back five days later, two payments since
  w.add('r2', 'week', 1); w.earlier('r2', 'month', 4);               // was monthly, came back on weekly
  w.add('r3', 'month', 0, { status: 'trialing' }); w.earlier('r3', 'month', 9); // back on a trial, nothing paid yet
  w.add('r4', 'month', 3); w.earlier('r4', 'month', 2, { subscription: null }); // two old bills that do not say which subscription they were for
  w.add('r5', 'month', 1); w.earlier('r5', 'month', 12, { daysAway: 0 }); // back the very same day: still a new subscription
  w.add('s1', 'month', 8);                                            // never left
  const r = await sweep(w);
  eq([w.member('r1').position, w.member('r1').payments, w.member('r1').nextBillCents, w.couponsOn('r1')], [2, 2, 2131, ['ladder_month_off468']], 'came back: only the two payments since count, not the six before');
  eq(Object.keys(w.member('r1').record.bills).sort(), ['in_r1_1', 'in_r1_2'], 'and the record holds this subscription\'s bills only');
  eq([w.member('r2').plan, w.member('r2').position, w.member('r2').nextBillCents, w.couponsOn('r2')], ['week', 1, 767, ['ladder_week_off32']], 'came back on another plan: starts over there too, nothing carried from monthly');
  eq([w.member('r3').position, w.member('r3').nextBillCents, w.couponsOn('r3')], [0, 2599, []], 'came back and has not paid yet: at the start, list price');
  eq([w.member('r5').position, w.couponsOn('r5')], [1, ['ladder_month_off291']], 'no time away at all still starts over: a new subscription is a new ladder');
  eq([w.member('r4').unreadable, w.member('r4').wants, w.couponsOn('r4')], [2, null, []], 'old bills that do not name their subscription are held, and the price is left alone rather than guessed');
  eq([w.member('s1').position, w.couponsOn('s1')], [8, ['ladder_month_off800']], 'a member who never left keeps every payment');
  eq([r.unreadable, r.changed, r.errors], [1, 4, 0], 'totals: one held, four set');
}

// ── A member who is no longer active is marked away ─────────────────────
{
  const w = seeded({ mode: 'on', everyone: true });
  let r = await sweep(w);
  eq([r.away, w.member('m1').away, w.member('m1').priceSet], [0, undefined, true], 'active members are not marked');
  w.users.get('m1').isActive = false; // the subscription ended and the webhook's own mark was missed
  r = await sweep(w);
  eq([r.away, w.member('m1').away, w.member('m1').priceSet, typeof w.member('m1').awayAt, w.member('m2').away], [1, true, false, 'string', undefined], 'no longer active: marked away, price no longer shown; others untouched');
  eq(w.couponsOn('m1'), ['ladder_month_off572'], 'marking away changes nothing in Stripe');
  r = await sweep(w);
  eq(r.away, 0, 'marked once, not every night');
  w.users.get('m1').isActive = true; // same subscription, active again (a late payment went through)
  r = await sweep(w);
  eq([w.member('m1').away, w.member('m1').awayAt, w.member('m1').priceSet, w.member('m1').position], [undefined, undefined, true, 3], 'active again on the same subscription: the mark is cleared and nothing was lost');
  w.stats.failMembersRead = true;
  w.users.get('m2').isActive = false;
  r = await sweep(w);
  eq([r.away, r.errors, w.member('m2').away], [0, 1, undefined], 'records cannot be listed: the sweep still finishes and nobody is marked');
  w.stats.failMembersRead = false;
  for (const u of w.users.values()) u.isActive = false;
  r = await sweep(w);
  eq([r.members, r.away, w.member('m2').away], [0, 0, undefined], 'no active members at all (a failed read, most likely): nobody is marked');
}

// ── Failures ────────────────────────────────────────────────────────────
{
  const w = seeded({ mode: 'shadow' });
  w.stats.failSweepDoc = true;
  const r = await sweep(w);
  eq([r.looked, r.errors], [5, 1], 'totals that cannot be saved do not fail the sweep');
  const all = seeded({ mode: 'on', everyone: true });
  for (const s of all.subs.values()) s.broken = true;
  const bad = await sweep(all);
  eq([bad.members, bad.looked, bad.errors, all.stats.updates.length], [6, 0, 6, 0], 'Stripe down: every member counted as an error, nothing changed');
}

// ── Any number of workers gives the same answer ─────────────────────────
{
  const answers = [];
  for (const concurrency of [0, 1, 3, 50]) {
    const w = seeded({ mode: 'on', everyone: true });
    const { at, ...r } = await sweep(w, { concurrency }); // eslint-disable-line no-unused-vars
    answers.push(JSON.stringify([r.members, r.looked, r.onLadder, r.changed, r.errors, r.monthlyDiscountCents, Object.keys(r.positions).sort()]));
  }
  eq(new Set(answers).size, 1, 'same totals with 1, 3 or many workers');
}

// ── The nightly function itself, with stand-ins for its packages ────────
{
  const Module = require('node:module');
  const realLoad = Module._load;
  const made = { stripeKeys: [], logs: [] };
  const w = seeded({ mode: 'shadow' });
  Module._load = function load(request, ...rest) {
    if (request === 'firebase-functions/v2/scheduler') return { onSchedule: (opts, handler) => ({ opts, handler }) };
    if (request === 'firebase-functions/params') return { defineSecret: (name) => ({ name, value: () => `value-of-${name}` }) };
    if (request === 'firebase-admin') return { firestore: () => w.db };
    if (request === 'stripe') return function Stripe(key) { made.stripeKeys.push(key); return w.stripe; };
    return realLoad.call(this, request, ...rest);
  };
  const realLog = console.log;
  try {
    const { ladderNightly } = require('../functions/src/ladderNightly.js');
    eq([ladderNightly.opts.schedule, ladderNightly.opts.timeZone, ladderNightly.opts.retryCount, ladderNightly.opts.secrets.map((x) => x.name)], ['30 4 * * *', 'America/New_York', 0, ['LADDER_STRIPE_KEY']], 'runs at 4:30 AM ET, no automatic retry, key from Secret Manager');
    console.log = (...args) => made.logs.push(args.join(' '));
    await ladderNightly.handler();
    console.log = realLog;
    eq(made.stripeKeys, ['value-of-LADDER_STRIPE_KEY'], 'the Stripe client is made with the secret, at run time');
    ok(made.logs.length === 1 && made.logs[0].includes('"mode":"shadow"') && made.logs[0].includes('"looked":5'), 'one log line with the totals');
    ok(!made.logs[0].includes('value-of-') && !/m[1-8]\b|sub_|cus_/.test(made.logs[0]), 'with no key and no member ids in it');
    eq([w.stats.updates.length, w.docs.has('ladder_config/last_sweep')], [0, true], 'shadow: Stripe untouched, totals saved');
    const index = (await import('node:fs')).readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    ok(index.includes("exports.ladderNightly = ladderNightly;"), 'exported from the functions index');
  } finally {
    console.log = realLog;
    Module._load = realLoad;
  }
}

console.log(`testSharpLadderSweep: ${n} checks passed`);
