/**
 * The Sharp Ladder rules (functions/src/sharpLadder.js).
 * Usage: node tests/testSharpLadder.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../functions/src/sharpLadder.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

const DAY = 86400000;
const T0 = Date.UTC(2026, 0, 5);
const full = (i, extra = {}) => ({
  paid: true, amountPaid: 2599, billingReason: i === 0 ? 'subscription_create' : 'subscription_cycle',
  discounts: [], paidAt: T0 + i * 30 * DAY, periodEnd: T0 + (i + 1) * 30 * DAY, ...extra,
});

// ── Prices ──────────────────────────────────────────────────────────────
const monthly = { 1: 2599, 2: 2308, 3: 2131, 4: 2027, 6: 1892, 9: 1799, 12: 1767, 18: 1663, 24: 1559, 30: 1559, 0: 2599 };
for (const [bill, cents] of Object.entries(monthly)) eq(L.priceAt('month', Number(bill)), cents, `monthly bill ${bill}`);
for (let b = 2; b <= 24; b++) ok(L.priceAt('month', b) < L.priceAt('month', b - 1), `monthly bill ${b} is lower than bill ${b - 1}`);
for (let b = 3; b <= 12; b++) {
  const drop = L.priceAt('month', b - 1) - L.priceAt('month', b);
  const before = L.priceAt('month', b - 2) - L.priceAt('month', b - 1);
  ok(drop <= before, `monthly drop at bill ${b} is no bigger than the one before`);
}
eq(L.floorAt('month'), 24, 'monthly floor is bill 24');
eq(L.priceAt('month', 24), Math.round(2599 * 0.6), 'monthly floor is 40% off');

const weekly = { 1: 799, 2: 767, 3: 735, 4: 710, 5: 690, 6: 674, 7: 674, 8: 655, 12: 655, 13: 623, 25: 623, 26: 582, 52: 543, 78: 511, 103: 511, 104: 479, 300: 479 };
for (const [bill, cents] of Object.entries(weekly)) eq(L.priceAt('week', Number(bill)), cents, `weekly bill ${bill}`);
eq(L.floorAt('week'), 104, 'weekly floor is bill 104');

// Yearly is off the ladder: always list, and still the cheapest way to pay.
ok(!L.onLadder('year') && L.onLadder('month') && L.onLadder('week'), 'monthly and weekly are on the ladder, yearly is not');
eq([1, 2, 3, 9].map((b) => L.priceAt('year', b)), [15000, 15000, 15000, 15000], 'yearly is always list');
ok(L.PLANS.year.list / 12 < L.priceAt('month', 24), 'yearly is cheaper per month than the monthly floor');
ok(L.PLANS.year.list / 12 < L.PLANS.month.club, 'yearly is cheaper per month than the monthly club');
ok(L.PLANS.year.list / 12 < (L.PLANS.week.club * 52) / 12, 'yearly is cheaper per month than the weekly club');
eq([L.tierAt('year', 3), L.monthlyStep('year', 3), L.tenureFrom('year', [{ paid: true, amountPaid: 15000, billingReason: 'subscription_create', paidAt: 1, periodEnd: 2 }]), L.savedCents('year', [])], [null, 0, 0, 0], 'yearly has no tier, step, tenure or savings');
eq([L.PLANS.month.club, L.PLANS.week.club], [1299, 400], 'club prices');

for (let s = 1; s <= 24; s++) {
  const w = L.convertPosition('month', 'week', s);
  ok((L.priceAt('week', w) * 52) / 12 > L.priceAt('month', s), `weekly costs more per month than monthly at step ${s}`);
  eq(L.monthlyStep('week', w), s, `step ${s} survives a move to weekly and back`);
}
eq(L.convertPosition('week', 'month', 52), 12, 'a year of weekly bills is monthly step 12');
eq([L.convertPosition('month', 'year', 13), L.convertPosition('week', 'year', 60)], [0, 0], 'moving to yearly leaves the ladder');
eq([L.convertPosition('year', 'month', 2), L.convertPosition('year', 'week', 2)], [0, 0], 'time paid on yearly carries nothing back');
eq(L.convertPosition('month', 'month', 7), 7, 'same plan keeps the position');

// ── Tiers ───────────────────────────────────────────────────────────────
const tiers = { 0: null, 1: 'Rookie', 2: 'Starter', 3: 'Starter', 4: 'Pro', 6: 'Pro', 7: 'All-Star', 11: 'All-Star', 12: 'MVP', 23: 'MVP', 24: 'Hall of Fame' };
for (const [pos, name] of Object.entries(tiers)) eq(L.tierAt('month', Number(pos)), name, `monthly position ${pos} tier`);
eq(L.tierAt('week', 52), 'MVP', 'a year of weekly bills is MVP');
eq(L.tierAt('week', 104), 'Hall of Fame', 'weekly floor is Hall of Fame');
eq(L.tierAt('week', 4), 'Rookie', 'the first weekly month is Rookie');

// ── What counts as a payment ────────────────────────────────────────────
ok(L.countsAsPayment(full(0)), 'a full-price first bill counts');
ok(L.countsAsPayment(full(3)), 'a full-price renewal counts');
ok(!L.countsAsPayment(full(1, { amountPaid: 0 })), 'a $0 trial bill does not count');
ok(!L.countsAsPayment(full(1, { paid: false })), 'an unpaid bill does not count');
ok(!L.countsAsPayment(full(1, { refunded: true })), 'a refunded bill does not count');
ok(!L.countsAsPayment(full(1, { disputed: true })), 'a disputed bill does not count');
ok(!L.countsAsPayment(full(1, { billingReason: 'subscription_update' })), 'a plan-change bill does not count');
ok(!L.countsAsPayment(full(1, { amountPaid: 1741, discounts: [{ couponId: 'SAVE33' }] })), 'a bill on an outside coupon does not count');
ok(L.countsAsPayment(full(1, { amountPaid: 2308, discounts: [{ couponId: 'ladder_month_off291' }] })), 'a bill at a ladder price counts');
ok(!L.countsAsPayment(null), 'no bill does not count');

// ── Outside coupons keep a member off the ladder ────────────────────────
eq(L.eligibility([]), { eligible: true, reason: null }, 'no coupon: on the ladder');
eq(L.eligibility([{ couponId: 'ladder_month_off468' }]), { eligible: true, reason: null }, 'ladder coupon: on the ladder');
eq(L.eligibility([{ couponId: 'HEREFIRST' }]), { eligible: false, reason: 'coupon' }, 'outside coupon: off the ladder');
eq(L.eligibility([{ couponId: 'ladder_month_off468' }, { couponId: 'SAVE33' }]).eligible, false, 'outside coupon beside a ladder coupon: off');

// ── Tenure ──────────────────────────────────────────────────────────────
eq(L.tenureFrom('month', []), 0, 'no bills: tenure 0');
eq(L.tenureFrom('month', [0, 1, 2, 3, 4].map((i) => full(i))), 5, 'five full-price bills: tenure 5');
const promo = { amountPaid: 1741, discounts: [{ couponId: 'SAVE33' }] };
eq(L.tenureFrom('month', [full(0, promo), full(1, promo), full(2), full(3)]), 2, '33% off for two months, then two full bills: tenure 2');
eq(L.tenureFrom('month', [full(0), full(1), full(2, promo), full(3)]), 3, 'a coupon bill in the middle is skipped, not a reset');
eq(L.tenureFrom('month', [full(0, { amountPaid: 0 }), full(1)]), 1, 'trial then one paid bill: tenure 1');
const after = (gapDays, extra = {}) => [full(0), full(1), full(2), { ...full(3), paidAt: T0 + (90 + gapDays) * DAY, periodEnd: T0 + (120 + gapDays) * DAY, ...extra }];
eq(L.tenureFrom('month', after(30)), 4, 'back within 45 days: keeps every step');
eq(L.tenureFrom('month', after(60)), 3, 'back after 60 days: loses one step');
eq(L.tenureFrom('month', after(50, { afterPause: true })), 4, 'a 50-day pause: keeps every step');
eq(L.tenureFrom('month', after(200)), 1, 'back after 200 days: starts over');
eq(L.tenureFrom('month', [full(0), full(1), full(2, promo), full(3, promo), full(4, promo), full(5)]), 3, 'three months on a coupon in the middle: not time away, no step lost');
eq(L.tenureFrom('month', [full(0), full(1), ...[2, 3, 4, 5, 6, 7, 8, 9].map((i) => full(i, promo)), full(10)]), 3, 'eight months on a coupon in the middle: not a restart');
eq(L.tenureFrom('month', [full(0), full(1), full(2, { amountPaid: 0, discounts: [{ couponId: 'FREE' }] }), full(3)]), 3, 'a free month in the middle covers its time');
eq(L.tenureFrom('month', [full(0), full(1), full(2, { refunded: true }), full(3)]), 3, 'a refunded bill adds nothing and a 30-day hole is forgiven');
eq(L.tenureFrom('month', [full(0), full(1), full(2, { refunded: true }), full(3, { refunded: true }), full(4)]), 2, 'two refunded months are 60 days away: one step lost');
eq(L.tenureFrom('month', [full(0), full(1, promo), { ...full(2, promo), paidAt: T0 + 300 * DAY, periodEnd: T0 + 330 * DAY }, { ...full(3), paidAt: T0 + 330 * DAY, periodEnd: T0 + 360 * DAY }]), 1, 'away 240 days, back on a coupon: starts over when full price begins');
ok(L.coversTime(full(1, promo)) && L.coversTime(full(0, { amountPaid: 0 })) && !L.coversTime(full(1, { refunded: true })) && !L.coversTime(full(1, { paid: false })) && !L.coversTime(full(1, { billingReason: 'manual' })), 'what covers time');
const wk = (i, at) => ({ ...full(i), amountPaid: 799, paidAt: at, periodEnd: at + 7 * DAY });
const wkOn = (i, at) => ({ ...wk(i, at), plan: 'week' });
const moOn = (i, at) => ({ ...full(i), plan: 'month', paidAt: at, periodEnd: at + 30 * DAY });
const yrOn = (i, at) => ({ ...full(i), plan: 'year', amountPaid: 15000, paidAt: at, periodEnd: at + 365 * DAY });
eq(L.tenureFrom('week', [moOn(0, T0), moOn(1, T0 + 30 * DAY), moOn(2, T0 + 60 * DAY), wkOn(3, T0 + 90 * DAY), wkOn(4, T0 + 97 * DAY)]), 12, 'three monthly bills then two weekly: weekly bill 10 plus 2');
eq(L.tenureFrom('month', [wkOn(0, T0), wkOn(1, T0 + 7 * DAY), moOn(2, T0 + 14 * DAY), moOn(3, T0 + 44 * DAY)]), 3, 'two weekly bills then two monthly: step 1 plus 2');
eq(L.tenureFrom('week', [moOn(0, T0), moOn(1, T0 + 30 * DAY), wkOn(2, T0 + 260 * DAY)]), 1, 'away 200 days across a plan change: starts over');
eq(L.tenureFrom('month', [moOn(0, T0), moOn(1, T0 + 30 * DAY), moOn(2, T0 + 60 * DAY), yrOn(3, T0 + 90 * DAY), moOn(4, T0 + 455 * DAY)]), 1, 'monthly, a year on yearly, then monthly: starts at payment 1');
eq(L.tenureFrom('year', [moOn(0, T0), moOn(1, T0 + 30 * DAY), yrOn(2, T0 + 60 * DAY)]), 0, 'moved to yearly: off the ladder');
for (let k = 1; k <= 30; k++) {
  const run = Array.from({ length: k }, (_, i) => full(i));
  eq(L.tenureFrom('month', run), k, `${k} straight monthly bills: tenure ${k}`);
}
eq(L.tenureFrom('week', [wk(0, T0), wk(1, T0 + 7 * DAY), wk(2, T0 + 24 * DAY)]), 3, 'weekly back within 14 days: keeps');
eq(L.tenureFrom('week', [wk(0, T0), wk(1, T0 + 7 * DAY), wk(2, T0 + 40 * DAY)]), 2, 'weekly back after 26 days: loses one step');
eq(L.savedCents('month', [full(0), full(1, { amountPaid: 2308, discounts: [{ couponId: 'ladder_month_off291' }] }), full(2, { amountPaid: 2131, discounts: [{ couponId: 'ladder_month_off468' }] })]), 759, 'saved so far after three bills');

// ── A member's state ────────────────────────────────────────────────────
const now = T0 + 400 * DAY;
let s = L.ladderState({ plan: 'month', tenure: 0, boosts: [{ kind: 'referral' }], now });
eq([s.position, s.tier, s.nextBillCents, s.coupon, s.lead], [0, null, 2599, null, 0], 'not started: list price, no coupon, boosts wait');

s = L.ladderState({ plan: 'month', tenure: 1, now });
eq([s.position, s.tier, s.nextBillCents, s.thenCents], [1, 'Rookie', 2308, 2131], 'after bill 1: next bill $23.08');
eq(s.coupon, { id: 'ladder_month_off291', amountOff: 291, currency: 'usd', duration: 'forever', name: 'Sharp Ladder' }, 'after bill 1: the coupon');
eq(s.nextTier, { name: 'Starter', payments: 1 }, 'after bill 1: one payment to Starter');

s = L.ladderState({ plan: 'month', tenure: 2, now });
eq([s.tier, s.nextBillCents, s.thenCents, s.nextTier], ['Starter', 2131, 2027, { name: 'Pro', payments: 2 }], 'after bill 2: $21.31 then $20.27, two payments to Pro');

const twoFriendsAndCold = [{ kind: 'referral' }, { kind: 'referral' }, { kind: 'cold_week', steps: 2, at: now - DAY }];
s = L.ladderState({ plan: 'month', tenure: 6, boosts: twoFriendsAndCold, friendsPaying: 2, now });
eq([s.lead, s.position, s.tier, s.nextBillCents, s.thenCents, s.nextTier], [8, 14, 'MVP', 1715, 1698, { name: 'Hall of Fame', payments: 10 }], 'six bills, two friends and a cold week');

const fiveFriends = Array.from({ length: 5 }, () => ({ kind: 'referral' }));
eq(L.leadFrom(fiveFriends), 12, 'a fifth friend adds no steps');
eq(L.leadFrom([...fiveFriends, { kind: 'cold_month', steps: 4 }]), 12, 'never more than 12 steps ahead');
s = L.ladderState({ plan: 'month', tenure: 11, boosts: fiveFriends, friendsPaying: 5, now });
eq([s.position, s.atFloor, s.club, s.nextBillCents], [23, false, false, 1559], 'eleven bills with every boost: next bill is the floor, no club yet');
s = L.ladderState({ plan: 'month', tenure: 12, boosts: fiveFriends, friendsPaying: 5, now });
eq([s.position, s.atFloor, s.club, s.nextBillCents, s.coupon.id, s.coupon.amountOff, s.nextTier], [24, true, true, 1299, 'ladder_month_club', 1300, null], 'twelve bills with five friends: the club');
s = L.ladderState({ plan: 'month', tenure: 40, boosts: fiveFriends, friendsPaying: 4, now });
eq([s.club, s.nextBillCents], [false, 1559], 'four friends at the floor: the floor price, not the club');
s = L.ladderState({ plan: 'month', tenure: 40, friendsPaying: 4, clubLostAt: now - 20 * DAY, now });
eq(s.club, true, 'a friend lapsed 20 days ago: still in the club');
s = L.ladderState({ plan: 'month', tenure: 40, friendsPaying: 4, clubLostAt: now - 31 * DAY, now });
eq(s.club, false, 'a friend lapsed 31 days ago: out of the club');
s = L.ladderState({ plan: 'month', tenure: 99, now });
eq([s.position, s.nextBillCents, s.thenCents], [24, 1559, 1559], 'nobody goes below the floor');

s = L.ladderState({ plan: 'month', tenure: 5, discounts: [{ couponId: 'HEREFIRST' }], now });
eq([s.eligible, s.reason, s.nextBillCents, s.coupon, s.tier], [false, 'coupon', null, null, null], 'an outside coupon: the ladder leaves the member alone');

s = L.ladderState({ plan: 'week', tenure: 1, now });
eq([s.nextBillCents, s.tier, s.coupon.id], [767, 'Rookie', 'ladder_week_off32'], 'weekly after bill 1');
s = L.ladderState({ plan: 'week', tenure: 4, boosts: [{ kind: 'referral' }], now });
eq([s.position, s.nextBillCents], [17, 623], 'weekly: one friend is 13 weekly bills');
s = L.ladderState({ plan: 'week', tenure: 52, boosts: fiveFriends, friendsPaying: 5, now });
eq([s.position, s.club, s.nextBillCents], [104, true, 400], 'weekly: a year of bills with five friends is the club');
s = L.ladderState({ plan: 'year', tenure: 3, boosts: fiveFriends, friendsPaying: 5, now });
eq([s.eligible, s.reason, s.position, s.nextBillCents, s.tier, s.coupon, s.club, s.listCents], [false, 'yearly', 0, null, null, null, false, 15000], 'yearly: not on the ladder, no price change, no club');

// ── Cold weeks and months ───────────────────────────────────────────────
ok(L.isCold('cold_week', { units: -10, graded: 20 }), 'week at -10u over 20 plays is cold');
ok(L.isCold('cold_week', { units: -11.2, graded: 31 }), 'week at -11.2u is cold');
ok(!L.isCold('cold_week', { units: -9.9, graded: 40 }), 'week at -9.9u is not cold');
ok(!L.isCold('cold_week', { units: -14, graded: 19 }), 'week with 19 plays is not cold');
ok(L.isCold('cold_month', { units: -15, graded: 80 }), 'month at -15u over 80 plays is cold');
ok(!L.isCold('cold_month', { units: -12, graded: 200 }), 'month at -12u is not cold');
ok(!L.isCold('cold_week', { units: NaN, graded: 30 }), 'a missing record is not cold');

const at = T0 + 300 * DAY;
eq(L.coldGrant('cold_week', at, { tenure: 1 }), { steps: 0, reason: 'too_new' }, 'first-month members get no cold credit');
eq(L.coldGrant('cold_week', at, { tenure: 30, atFloor: true }), { steps: 0, reason: 'at_floor' }, 'members at the floor get no cold credit');
eq(L.coldGrant('cold_week', at, { tenure: 3 }), { steps: 2, reason: null }, 'a cold week is 2 steps');
eq(L.coldGrant('cold_month', at, { tenure: 3 }), { steps: 4, reason: null }, 'a cold month is 4 steps');
eq(L.coldGrant('cold_week', at, { tenure: 3, prior: [{ kind: 'cold_week', at: at - 30 * DAY, steps: 2 }] }).reason, 'too_soon', 'a second cold week inside 60 days is skipped');
eq(L.coldGrant('cold_week', at, { tenure: 3, prior: [{ kind: 'cold_week', at: at - 61 * DAY, steps: 2 }] }).steps, 2, 'a cold week 61 days later counts');
const three = [300, 200, 100].map((d) => ({ kind: 'cold_week', at: at - d * DAY, steps: 2 }));
eq(L.coldGrant('cold_week', at, { tenure: 9, prior: three }).reason, 'year_cap', 'a fourth cold week in 12 months is skipped');
eq(L.coldGrant('cold_month', at, { tenure: 9, prior: [{ kind: 'cold_month', at: at - 100 * DAY, steps: 4 }] }).reason, 'too_soon', 'a second cold month inside 6 months is skipped');
eq(L.coldGrant('cold_month', at, { tenure: 9, prior: [{ kind: 'cold_month', at: at - 200 * DAY, steps: 4 }, { kind: 'cold_week', at: at - 150 * DAY, steps: 2 }] }), { steps: 2, reason: null }, 'cold credit stops at 8 steps in 12 months');
eq(L.coldGrant('cold_week', at, { tenure: 9, prior: [{ kind: 'cold_month', at: at - 300 * DAY, steps: 4 }, { kind: 'cold_month', at: at - 100 * DAY, steps: 4 }] }).reason, 'year_cap', 'nothing past 8 steps in 12 months');

// ── Coupons ─────────────────────────────────────────────────────────────
for (const [plan, count] of [['month', 24], ['week', 13], ['year', 0]]) {
  const all = L.allCoupons(plan);
  eq(all.length, count, `${plan}: ${count} coupons`);
  eq(new Set(all.map((c) => c.id)).size, count, `${plan}: coupon ids are unique`);
  ok(all.every((c) => L.isLadderCoupon(c.id) && c.amountOff > 0 && c.amountOff < L.PLANS[plan].list && c.duration === 'forever'), `${plan}: every coupon is a ladder coupon below list`);
  for (let t = 0; t <= L.floorAt(plan) + 2; t++) {
    const st = L.ladderState({ plan, tenure: t, now });
    if (!L.onLadder(plan)) {
      eq([st.coupon, st.nextBillCents], [null, null], `${plan} tenure ${t}: no coupon and no ladder price`);
      continue;
    }
    ok(!st.coupon || all.some((c) => c.id === st.coupon.id && c.amountOff === st.coupon.amountOff), `${plan} tenure ${t}: its coupon exists`);
    eq(st.listCents - (st.coupon ? st.coupon.amountOff : 0), st.nextBillCents, `${plan} tenure ${t}: list minus the coupon is the next bill`);
  }
}
eq(L.couponFor('month', 2599), null, 'list price needs no coupon');
eq(L.couponFor('year', 12600), null, 'yearly never gets a coupon');
ok(!L.isLadderCoupon('HEREFIRST') && !L.isLadderCoupon(null), 'outside ids are not ladder coupons');
assert.throws(() => L.priceAt('lifetime', 1), /Unknown plan/);
n++;

console.log(`testSharpLadder: ${n} checks passed`);
