/**
 * Sharp Ladder moments (src/lib/ladderMoments.js): what a member is shown
 * when they open the site after something happened on their ladder.
 *
 * Records are built by the server's own rules, passed through the account
 * card's view, and walked payment by payment the way a real member would be.
 *
 * Usage: node tests/testLadderMoments.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { LADDER_TIERS, ladderCardView, money } from '../src/lib/sharpLadderCard.js';
import {
  LADDER_SEEN_KEY, LADDER_MOMENTS_PER_VISIT, ladderSnapshot, ladderMoments, ladderMomentCopy, readLadderSeen, saveLadderSeen,
} from '../src/lib/ladderMoments.js';

const require = createRequire(import.meta.url);
const L = require('../functions/src/sharpLadder.js');
const S = require('../functions/src/sharpLadderSync.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const NOW = Date.UTC(2027, 0, 4);
const CODE = L.referralCode('member-one');

/** The record the server would write. friends = null means friends are switched off. */
function record(plan, tenure, { friends = null, waiting = 0, extra = {} } = {}) {
  const boosts = Array.from({ length: friends || 0 }, (_, i) => ({ kind: 'referral', id: `f${i}`, at: NOW, steps: L.RULES.referralSteps }));
  const state = { ...L.ladderState({ plan, tenure, boosts, now: NOW }), savedCents: 1234, payments: tenure, unreadable: 0 };
  return JSON.parse(JSON.stringify(S.summaryOf(state, {
    mode: 'on', subscriptionId: 'sub_x', wants: null, priceSet: true, updatedAt: 'x',
    ...(friends == null ? {} : { refCode: CODE, friendsCounted: L.friendsCounted(boosts), friendsWaiting: waiting }),
    ...extra,
  })));
}
const view = (...a) => ladderCardView(record(...a));
const seen = (...a) => ladderSnapshot(view(...a));
const kinds = (list) => list.map((m) => m.kind);

/** Every word on a moment, to look for anything broken. */
function words(m) {
  const c = ladderMomentCopy(m);
  ok(c && c.eyebrow && c.title, `${m.kind}: has an eyebrow and a title`);
  const all = [c.eyebrow, c.title, c.chip, c.body, c.fine].filter(Boolean).join(' | ');
  ok(!/undefined|NaN|null|\$-|  /.test(all), `${m.kind}: no broken words (${all})`);
  return all;
}

// ── Who gets nothing ──
eq(ladderMoments(null, null), [], 'no record: nothing');
for (const [why, extra] of [
  ['the ladder is not switched on for them', { mode: 'shadow' }],
  ['Stripe does not hold the price', { priceSet: false }],
  ['their subscription ended', { away: true }],
  ['a bill could not be read', { unreadable: 1 }],
]) {
  const v = ladderCardView(record('month', 5, { extra }));
  eq([ladderSnapshot(v), ladderMoments(null, v), ladderMoments(seen('month', 3), v)], [null, [], []], `${why}: no moment, first visit or later`);
}
{
  const coupon = ladderCardView({ ...record('month', 0), eligible: false, reason: 'coupon' });
  eq([coupon?.kind, ladderMoments(null, coupon)], ['coupon', []], 'on another discount: the card explains, no moment');
  const yearly = ladderCardView({ v: 1, mode: 'on', plan: 'year', eligible: false });
  eq([yearly?.kind, ladderMoments(null, yearly)], ['yearly', []], 'yearly: no moment');
}

// ── The first time ──
{
  const m = ladderMoments(null, view('month', 3));
  eq(kinds(m), ['welcome'], 'first visit, 3 payments in: one welcome');
  eq([m[0].nextBillCents, m[0].wasCents, m[0].offPercent, m[0].tier, m[0].start], [2027, 2599, 22, 'Starter', false], 'it shows the next bill, the regular price and the level');
  const c = ladderMomentCopy(m[0]);
  eq([c.title, c.chip, c.body, c.fine], ['Your price drops with every payment.', 'STARTER', 'We counted the 3 payments you have already made.', 'Cancel and your ladder starts over.'], 'welcome words');
  eq(ladderMomentCopy(ladderMoments(null, view('month', 1))[0]).body, 'We counted the 1 payment you have already made.', 'one payment is not "payments"');

  const s = ladderMoments(null, view('month', 0));
  eq([kinds(s), s[0].start, s[0].wasCents, s[0].nextBillCents], [['welcome'], true, null, 2599], 'before the first regular-price payment: welcome, at the regular price, nothing struck out');
  eq([ladderMomentCopy(s[0]).chip, ladderMomentCopy(s[0]).body], [null, 'Your first payment at the regular price starts it.'], 'and it says how the ladder starts');
  eq(ladderMoments({ nonsense: true }, view('month', 3)).map((x) => x.kind), ['welcome'], 'a remembered value that is not ours counts as never seen');
}

// ── A member walked payment by payment, visiting after each one ──
for (const plan of ['month', 'week']) {
  const floor = L.floorAt(plan);
  let last = null;
  let levels = 0;
  let floors = 0;
  for (let tenure = 0; tenure <= floor + 4; tenure++) {
    const rec = record(plan, tenure);
    const v = ladderCardView(rec);
    const list = ladderMoments(last, v);
    list.forEach(words);
    if (tenure === 0) {
      eq(kinds(list), ['welcome'], `${plan}: the first visit is a welcome`);
    } else if (tenure > floor) {
      eq(list, [], `${plan} payment ${tenure}: past the last step there is nothing new to show`);
    } else {
      eq(list.length, 1, `${plan} payment ${tenure}: exactly one moment`);
      const m = list[0];
      ok(['step', 'tier', 'floor'].includes(m.kind), `${plan} payment ${tenure}: a step, a level or the lowest price`);
      eq([m.nextBillCents, m.payments, m.position], [rec.nextBillCents, tenure, tenure], `${plan} payment ${tenure}: the next bill is the server's`);
      eq(m.wasCents, rec.nextBillCents < last.nextBillCents ? last.nextBillCents : null, `${plan} payment ${tenure}: "before" is the last price, only when it dropped`);
      const newLevel = L.tierAt(plan, tenure) !== L.tierAt(plan, tenure - 1);
      const newFloor = rec.nextBillCents === L.priceAt(plan, floor) && last.nextBillCents !== L.priceAt(plan, floor);
      eq(m.kind, newFloor ? 'floor' : newLevel ? 'tier' : 'step', `${plan} payment ${tenure}: the right kind`);
      if (m.kind === 'tier') { levels += 1; eq(ladderMomentCopy(m).title, L.tierAt(plan, tenure), `${plan} payment ${tenure}: the level is named`); }
      if (m.kind === 'floor') { floors += 1; eq(ladderMomentCopy(m).body, `${money(L.priceAt(plan, floor))} on every bill from here.`, `${plan}: the lowest price is stated`); }
      if (m.kind === 'step') eq(ladderMomentCopy(m).title, m.wasCents ? 'Your price just dropped.' : 'One step closer.', `${plan} payment ${tenure}: a step with no price change does not claim one`);
      if (m.drop) ok(ladderMomentCopy(m).body.includes(money(m.drop.toCents)), `${plan} payment ${tenure}: says the next lower price`);
      if (m.progress != null) ok(m.progress >= 0 && m.progress <= 1 && m.nextTier.payments > 0, `${plan} payment ${tenure}: progress to the next level is a share`);
    }
    eq(ladderMoments(ladderSnapshot(v), v), [], `${plan} payment ${tenure}: a second visit with nothing new shows nothing`);
    last = ladderSnapshot(v);
  }
  eq([levels, floors], [LADDER_TIERS.length, 1], `${plan}: every level is announced once, and the lowest price once`);
}

// ── Several payments between visits: one moment, the biggest news ──
{
  const m = ladderMoments(seen('month', 2), view('month', 6));
  eq([kinds(m), m[0].wasCents, m[0].nextBillCents], [['tier'], 2131, 1850], 'four payments later: one moment, new level, price from the last one seen');
}

// ── Starting over is never a moment ──
eq(ladderMoments(seen('month', 9), view('month', 1)), [], 'left and came back (a lower position): nothing');
eq(ladderMoments(seen('month', 9), view('week', 12)), [], 'a different plan: nothing');
eq(kinds(ladderMoments(seen('month', 1), view('month', 2))), ['tier'], 'and the next payment after coming back is celebrated again');

// ── Friends ──
{
  eq(ladderMoments(seen('month', 4), view('month', 4, { friends: 0 })), [], 'friends being switched on is not a moment');
  let m = ladderMoments(seen('month', 4, { friends: 0 }), view('month', 4, { friends: 0, waiting: 1 }));
  eq([kinds(m), m[0].joined, m[0].wasCents], [['friend_waiting'], 1, null], 'a friend joined: one moment, no price claimed');
  eq([ladderMomentCopy(m[0]).title, ladderMomentCopy(m[0]).price], ['A friend joined with your link.', false], 'and it does not show a price');
  ok(ladderMomentCopy(m[0]).body.includes('14 days') && ladderMomentCopy(m[0]).body.includes('3 steps'), 'it says the wait and the reward');
  words(m[0]);
  m = ladderMoments(seen('month', 4, { friends: 0 }), view('month', 4, { friends: 0, waiting: 2 }));
  eq(ladderMomentCopy(m[0]).title, '2 friends joined with your link.', 'two at once');

  m = ladderMoments(seen('month', 4, { friends: 0, waiting: 1 }), view('month', 4, { friends: 1 }));
  eq(kinds(m), ['friend_counted'], 'the friend counted: one moment');
  eq([m[0].stepsSkipped, m[0].wasCents, m[0].nextBillCents, m[0].payments, m[0].position, m[0].levelUp, m[0].all], [3, 1954, 1819, 4, 7, true, false], '3 steps skipped, $19.54 to $18.19, still 4 payments, now position 7 and a new level');
  eq([ladderMomentCopy(m[0]).eyebrow, ladderMomentCopy(m[0]).title, ladderMomentCopy(m[0]).chip, ladderMomentCopy(m[0]).body], ['Friend counted · 1 of 4', 'You skipped 3 steps.', 'NOW ALL-STAR', '3 more friends can count.'], 'friend counted words');
  words(m[0]);

  m = ladderMoments(seen('month', 2, { friends: 3, waiting: 1 }), view('month', 2, { friends: 4 }));
  eq([kinds(m), m[0].all, ladderMomentCopy(m[0]).title, m[0].friends.left], [['friend_counted'], true, 'All 4 friends counted.', 0], 'the fourth friend');
  ok(ladderMomentCopy(m[0]).body.includes('12 steps'), 'and the total is stated');

  m = ladderMoments(seen('month', 4, { friends: 0, waiting: 1 }), view('month', 5, { friends: 1 }));
  eq([kinds(m), m[0].wasCents, m[1].wasCents, m[1].nextBillCents], [['friend_counted', 'tier'], null, 1954, 1799], 'a friend and a payment in one visit: two moments, the price change stated once');
  m = ladderMoments(seen('month', 4, { friends: 0, waiting: 1 }), view('month', 5, { friends: 1, waiting: 2 }));
  eq([m.length, LADDER_MOMENTS_PER_VISIT, kinds(m)], [2, 2, ['friend_counted', 'tier']], 'never more than two in a visit');

  m = ladderMoments(seen('month', 30, { friends: 0 }), view('month', 30, { friends: 1 }));
  eq([kinds(m), m[0].wasCents, m[0].nextBillCents], [['friend_counted'], null, 1559], 'a friend counted at the lowest price: thanked, no price drop claimed');

  m = ladderMoments(seen('week', 3, { friends: 0 }), view('week', 3, { friends: 1 }));
  eq([kinds(m), m[0].position, m[0].nextBillCents, m[0].wasCents], [['friend_counted'], 16, L.priceAt('week', 17), 710], 'weekly: a friend moves the member 13 bills');
  eq(ladderMoments(seen('month', 5, { friends: 2 }), view('month', 5)).length, 0, 'friends switched off again: nothing');
}

// ── A moment never shows a price the card would not ──
for (const plan of ['month', 'week']) {
  for (let tenure = 0; tenure <= L.floorAt(plan); tenure += 3) {
    for (let friends = 0; friends <= 4; friends++) {
      const v = view(plan, tenure, { friends });
      for (const prev of [null, seen(plan, Math.max(0, tenure - 1), { friends: Math.max(0, friends - 1) })]) {
        for (const m of ladderMoments(prev, v)) {
          eq([m.nextBillCents, m.listCents, m.per], [v.nextBillCents, v.listCents, v.per], `${plan} ${tenure}+${friends}: the moment's price is the card's price`);
          ok(m.wasCents == null || m.wasCents > m.nextBillCents, `${plan} ${tenure}+${friends}: "before" is always higher`);
          words(m);
        }
      }
    }
  }
}

// ── What this browser remembers ──
{
  const box = new Map();
  const storage = { getItem: (k) => (box.has(k) ? box.get(k) : null), setItem: (k, v) => box.set(k, v) };
  eq(readLadderSeen(storage, 'u1'), null, 'nothing remembered yet');
  const snap = seen('month', 3, { friends: 1, waiting: 1 });
  eq(saveLadderSeen(storage, 'u1', snap), true, 'kept');
  eq(readLadderSeen(storage, 'u1'), snap, 'and read back the same');
  eq(readLadderSeen(storage, 'u2'), null, 'another member on the same browser has their own');
  eq([...box.keys()], [`${LADDER_SEEN_KEY}:u1`], 'one entry, under our own name');
  ok(!box.get(`${LADDER_SEEN_KEY}:u1`).includes(CODE), 'the invite code is not kept');
  eq([saveLadderSeen(storage, '', snap), saveLadderSeen(storage, 'u1', null), saveLadderSeen(storage, 'u1', { v: 1 })], [false, false, false], 'nothing is kept without a member or a real snapshot');
  box.set(`${LADDER_SEEN_KEY}:u1`, '{not json');
  eq(readLadderSeen(storage, 'u1'), null, 'a damaged entry reads as never seen');
  box.set(`${LADDER_SEEN_KEY}:u1`, JSON.stringify({ ...snap, position: -1 }));
  eq(readLadderSeen(storage, 'u1'), null, 'an entry with a bad number reads as never seen');
  const dead = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  eq([readLadderSeen(dead, 'u1'), saveLadderSeen(dead, 'u1', snap)], [null, false], 'a browser that blocks storage: nothing read, and the save says so');
}

console.log(`testLadderMoments: ${n} checks passed`);
