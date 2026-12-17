/**
 * The Sharp Ladder card on the account page (src/lib/sharpLadderCard.js).
 *
 *   1. Its copy of the price steps is the same as the server's rules.
 *   2. For every position on both plans, what it shows is what the rules say.
 *   3. It shows nothing unless the program is on for the member and the
 *      record says Stripe holds the price.
 *
 * (tests/testSharpLadderSync.mjs also checks that the price the card shows
 * is the price the next bill really comes out at, through a full run.)
 *
 * Usage: node tests/testSharpLadderCard.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  LADDER_PLANS, LADDER_TIERS, LADDER_FRIENDS, floorAt, priceAt, monthlyStep, tierStartsAt, money, ladderCardView,
} from '../src/lib/sharpLadderCard.js';
import {
  INVITE_KEY, INVITE_LETTERS, INVITE_LENGTH, isInviteCode, inviteCodeFrom, readInvite, rememberInvite, noteInviteTry, forgetInvite, inviteLink, inviteAnswerIsFinal,
} from '../src/lib/ladderInvite.js';

const require = createRequire(import.meta.url);
const L = require('../functions/src/sharpLadder.js');
const S = require('../functions/src/sharpLadderSync.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const NOW = Date.UTC(2027, 0, 4);

/** The record the server would write, as the page receives it. */
function recordFor(plan, tenure, { discounts = [], extra = {} } = {}) {
  const state = { ...L.ladderState({ plan, tenure, discounts, now: NOW }), savedCents: 1234, payments: tenure, unreadable: 0 };
  return JSON.parse(JSON.stringify(S.summaryOf(state, { mode: 'on', subscriptionId: 'sub_x', wants: null, priceSet: true, updatedAt: 'x', ...extra })));
}

// ── 1. The copy matches the rules ───────────────────────────────────────
eq(Object.keys(LADDER_PLANS).sort(), Object.keys(L.PLANS).filter((p) => L.PLANS[p].ladder !== false).sort(), 'the card knows exactly the plans that are on the ladder');
eq(LADDER_TIERS, L.TIERS, 'tier names and where they start');
for (const plan of Object.keys(LADDER_PLANS)) {
  eq(LADDER_PLANS[plan].list, L.PLANS[plan].list, `${plan}: list price`);
  eq(LADDER_PLANS[plan].prices, L.PLANS[plan].prices, `${plan}: price steps`);
  eq(LADDER_PLANS[plan].levels, L.PLANS[plan].levels, `${plan}: price levels`);
  eq(floorAt(plan), L.floorAt(plan), `${plan}: where the floor is`);
  for (let i = -2; i <= 130; i++) {
    eq(priceAt(plan, i), L.priceAt(plan, i), `${plan}: price of bill ${i}`);
    eq(monthlyStep(plan, i), L.monthlyStep(plan, i), `${plan}: position ${i} as a monthly step`);
  }
  for (const t of LADDER_TIERS) {
    const at = tierStartsAt(plan, t);
    eq([L.tierAt(plan, at), at > 1 ? L.tierAt(plan, at - 1) !== t.name : true], [t.name, true], `${plan}: ${t.name} starts at payment ${at}`);
  }
}
eq([money(2599), money(799), money(1559), money(5), money(0)], ['$25.99', '$7.99', '$15.59', '$0.05', '$0.00'], 'money is written to the cent');

// ── 2. Every position on both plans ─────────────────────────────────────
for (const plan of ['month', 'week']) {
  const floor = L.floorAt(plan);
  for (let tenure = 0; tenure <= floor + 6; tenure++) {
    const state = L.ladderState({ plan, tenure, now: NOW });
    const v = ladderCardView(recordFor(plan, tenure));
    ok(v && v.kind === 'ladder', `${plan} ${tenure}: a card is drawn`);
    const lowest = state.nextBillCents === L.priceAt(plan, floor);
    eq([v.nextBillCents, v.listCents, v.atFloor, v.tier, v.start, v.position], [state.nextBillCents, state.listCents, lowest, state.tier, tenure === 0, state.position], `${plan} ${tenure}: next bill, tier and position are the rules' own`);
    if (state.atFloor) ok(v.atFloor, `${plan} ${tenure}: at the rules' floor the card says so`);
    eq(v.nextTier, state.nextTier, `${plan} ${tenure}: the next tier and how far it is`);
    eq(v.savedCents, 1234, `${plan} ${tenure}: saved so far is the record's figure`);
    eq(v.payments, tenure, `${plan} ${tenure}: payments counted, which keeps growing past the last step`);
    // The drop: the first later bill that is cheaper, and how many payments until then.
    if (lowest) {
      eq(v.drop, null, `${plan} ${tenure}: at the lowest price there is no further drop`);
    } else {
      const nextBill = state.position + 1;
      let bill = nextBill + 1;
      while (L.priceAt(plan, bill) >= state.nextBillCents) bill += 1;
      eq(v.drop, { payments: bill - nextBill, fromCents: state.nextBillCents, toCents: L.priceAt(plan, bill) }, `${plan} ${tenure}: the next drop`);
      ok(v.drop.toCents < v.drop.fromCents && v.drop.payments >= 1, `${plan} ${tenure}: a drop is always down, after at least one payment`);
      if (plan === 'month') eq([v.drop.payments, v.drop.toCents], [1, state.thenCents], `month ${tenure}: it comes with the very next payment`);
    }
    // The staircase: one bar per price, exactly one marked as the next bill, at that price.
    const next = v.bars.filter((b) => b.state === 'next');
    eq([v.bars.length, next.length, next[0].cents], [new Set(Array.from({ length: floor }, (_, i) => L.priceAt(plan, i + 1))).size, 1, state.nextBillCents], `${plan} ${tenure}: one bar per price, the gold one is the next bill`);
    const at = v.bars.indexOf(next[0]);
    ok(v.bars.every((b, i) => b.state === (i < at ? 'paid' : i === at ? 'next' : 'ahead')), `${plan} ${tenure}: paid bars, then the next bill, then what is to come`);
    ok(v.bars.every((b, i) => b.height >= 0 && b.height <= 1 && (i === 0 || b.cents < v.bars[i - 1].cents)), `${plan} ${tenure}: the bars only ever step down`);
    eq(v.tiers.filter((t) => t.current).length, tenure === 0 ? 0 : 1, `${plan} ${tenure}: at most one current tier`);
    eq(v.tiers.filter((t) => t.reached).length, v.tierIndex + 1, `${plan} ${tenure}: tiers reached`);
    eq(v.offPercent, Math.round((1 - state.nextBillCents / state.listCents) * 100), `${plan} ${tenure}: percent off`);
  }
}
{
  const v = ladderCardView(recordFor('month', 3));
  eq([v.tier, money(v.nextBillCents), money(v.drop.toCents), v.nextTier, v.planWord, v.per, v.offPercent], ['Starter', '$20.27', '$19.54', { name: 'Pro', payments: 1 }, 'Monthly', 'mo', 22], 'month 3, spelled out');
  eq(v.tiers.map((t) => [t.name, money(t.cents)]), [['Rookie', '$23.08'], ['Starter', '$21.31'], ['Pro', '$19.54'], ['All-Star', '$18.19'], ['MVP', '$17.50'], ['Hall of Fame', '$15.59']], 'each tier shows what the next bill costs once you are in it');
  const w = ladderCardView(recordFor('week', 9));
  eq([money(w.nextBillCents), w.drop, w.planWord, w.per], ['$6.55', { payments: 3, fromCents: 655, toCents: 623 }, 'Weekly', 'wk'], 'week 9: the price holds for three more payments, then drops');
}

{
  // A member who lost a step to time away: 5 payments counted, standing at step 4.
  const v = ladderCardView({ ...recordFor('month', 4), payments: 5 });
  eq([v.payments, v.position, money(v.nextBillCents)], [5, 4, '$19.54'], 'payments counted can be more than the position; the price follows the position');
  eq(ladderCardView({ ...recordFor('month', 4), payments: undefined }).payments, 4, 'no payment count on the record: the position is shown');
}

// ── 3. When nothing may be shown ────────────────────────────────────────
const good = () => recordFor('month', 5);
ok(ladderCardView(good()), 'the base record draws a card');
for (const [label, change] of [
  ['mode off', { mode: 'off' }], ['mode shadow', { mode: 'shadow' }], ['mode remove', { mode: 'remove' }], ['mode missing', { mode: undefined }], ['mode unknown', { mode: 'ON' }],
  ['Stripe does not hold the price', { priceSet: false }], ['no word on whether Stripe holds the price', { priceSet: undefined }], ['priceSet not a true boolean', { priceSet: 'true' }],
  ['a bill could not be read', { unreadable: 1 }],
  ['their subscription has ended (marked away)', { away: true }], ['marked away while the old price is still recorded', { away: true, priceSet: true }],
  ['the record disagrees on the next bill', { nextBillCents: 1890 }], ['the record disagrees on list', { listCents: 2499 }],
  ['next bill missing', { nextBillCents: null }],
  ['Half-Off Club, which this card does not draw yet', { club: true, nextBillCents: 1299 }],
  ['marked as in the Club, even with a ladder price', { club: true }],
  ['a newer record format', { v: 2 }], ['no format', { v: undefined }],
  ['position not a whole number', { position: 5.5 }], ['position negative', { position: -1 }], ['position missing', { position: undefined }],
  ['unknown plan', { plan: 'day' }], ['eligibility unknown', { eligible: undefined }], ['off the ladder for an unknown reason', { eligible: false, reason: 'other' }],
]) {
  eq(ladderCardView({ ...good(), ...change }), null, `nothing is drawn: ${label}`);
}
for (const junk of [null, undefined, 0, '', 'x', [], {}, { mode: 'on' }]) eq(ladderCardView(junk), null, `nothing is drawn for ${JSON.stringify(junk)}`);
// At list price too: no card unless Stripe is known to hold list.
eq(ladderCardView({ ...recordFor('month', 0), priceSet: false }), null, 'position 0 with a ladder discount still sitting on the subscription: nothing');
ok(ladderCardView(recordFor('month', 0)).start, 'position 0, list price held: the starting card');

// Yearly and coupon members, only while the program is on for them.
const yearly = JSON.parse(JSON.stringify(S.summaryOf({ ...L.ladderState({ plan: 'year', tenure: 0, now: NOW }), savedCents: 0, payments: 0, unreadable: 0 }, { mode: 'on', priceSet: true })));
eq(ladderCardView(yearly), { kind: 'yearly' }, 'yearly: told it is already the lowest price, with no numbers');
eq(ladderCardView({ ...yearly, mode: 'shadow' }), null, 'yearly, program not on: nothing');
const coupon = recordFor('month', 4, { discounts: [{ couponId: 'SAVE33' }] });
eq([coupon.eligible, coupon.reason, coupon.nextBillCents], [false, 'coupon', null], 'a member on another discount is off the ladder');
eq(ladderCardView(coupon), { kind: 'coupon', plan: 'month', per: 'mo', listCents: 2599, firstDropCents: 2308 }, 'coupon: told the ladder starts with the first regular-price payment');
eq(ladderCardView({ ...coupon, mode: 'shadow' }), null, 'coupon, program not on: nothing');
ok(!JSON.stringify(ladderCardView(coupon)).includes('SAVE33'), 'coupon: the code itself is never passed to the page');
// A former member sees none of it: leaving ends the ladder.
eq([ladderCardView({ ...yearly, away: true }), ladderCardView({ ...coupon, away: true })], [null, null], 'yearly or coupon member whose subscription ended: nothing');
ok(ladderCardView({ ...good(), away: false }) && ladderCardView({ ...good(), away: undefined }), 'only a true away mark hides the card');

// ── Friends ─────────────────────────────────────────────────────────────
const CODE = L.referralCode('member-one');
/** The record the server writes for a member with friends counted, friends switched on. */
function withFriends(plan, tenure, friends, waiting = 0) {
  const boosts = Array.from({ length: friends }, (_, i) => ({ kind: 'referral', id: `f${i}`, at: NOW, steps: L.RULES.referralSteps }));
  const state = { ...L.ladderState({ plan, tenure, boosts, now: NOW }), savedCents: 1234, payments: tenure, unreadable: 0 };
  return JSON.parse(JSON.stringify(S.summaryOf(state, {
    mode: 'on', subscriptionId: 'sub_x', wants: null, priceSet: true, updatedAt: 'x',
    refCode: CODE, friendsCounted: L.friendsCounted(boosts), friendsWaiting: waiting,
  })));
}
eq(LADDER_FRIENDS, { steps: L.RULES.referralSteps, max: L.RULES.referralsThatCount, holdDays: L.RULES.referralHoldDays }, 'friends: the card\'s numbers are the rules\' numbers');
eq(INVITE_LENGTH, CODE.length, 'invite codes: same length as the server makes');
for (let i = 0; i < 400; i++) {
  const code = L.referralCode(`member-${i}`);
  ok(isInviteCode(code) && [...code].every((ch) => INVITE_LETTERS.includes(ch)), `invite codes: the site accepts the server's code ${i}`);
}
for (const text of ['', 'ABC', 'ABCDEFGI', 'abcdefgh', 'ABCDEFG0', 'ABCDEFGHJ', 'ABCDEFG1', 'ABCDEFGH', '22222222']) {
  eq(isInviteCode(text), L.isReferralCode(text), `invite codes: the site and the server agree about "${text}"`);
}
eq(ladderCardView(recordFor('month', 5)).friends, null, 'friends switched off (no code on the record): the card has no friends part');
eq(ladderCardView({ ...withFriends('month', 5, 0), refCode: 'not a code' }).friends, null, 'a code that is not a code: no friends part');
for (const plan of Object.keys(LADDER_PLANS)) {
  for (let tenure = 0; tenure <= floorAt(plan) + 2; tenure += plan === 'week' ? 3 : 1) {
    for (let friends = 0; friends <= 4; friends++) {
      const rec = withFriends(plan, tenure, friends);
      const view = ladderCardView(rec);
      ok(view && view.kind === 'ladder', `${plan} ${tenure}+${friends}: the card shows`);
      eq(view.nextBillCents, rec.nextBillCents, `${plan} ${tenure}+${friends}: next bill is the server's`);
      eq(view.payments, tenure > 0 && friends > 0 ? tenure : Math.max(tenure, view.position), `${plan} ${tenure}+${friends}: payments shown are payments made, not steps skipped`);
      eq([view.friends.code, view.friends.counted, view.friends.left], [CODE, friends, 4 - friends], `${plan} ${tenure}+${friends}: code and count`);
      // What the card says one more friend does is what the rules would then charge.
      const more = friends < 4 && tenure > 0
        ? L.ladderState({ plan, tenure, boosts: Array(friends + 1).fill({ kind: 'referral' }), now: NOW }).nextBillCents
        : null;
      eq(view.friends.gain, more != null && more < rec.nextBillCents ? { fromCents: rec.nextBillCents, toCents: more } : null, `${plan} ${tenure}+${friends}: "your next friend takes your next bill to" is what the rules would charge`);
    }
  }
}
eq(ladderCardView(withFriends('month', 3, 1, 2)).friends.waiting, 2, 'friends in the wait are shown');
eq(ladderCardView(withFriends('month', 3, 3, 9)).friends.waiting, 1, 'never more waiting than places left');
eq(ladderCardView(withFriends('month', 3, 4, 2)).friends.waiting, 0, 'all four counted: nobody shown as waiting');
{
  const f = ladderCardView({ ...withFriends('month', 3, 4), friendsCounted: 7 }).friends;
  eq([f.counted, f.left, f.stepsEarned, f.gain], [4, 0, 12, null], 'a record that says 7 friends: the card still shows 4 of 4 and 12 steps');
}
eq(ladderCardView(withFriends('month', 3, 2)).skipped, true, 'a member moved up by friends: the stairs say paid or skipped');
eq(ladderCardView(withFriends('month', 3, 0)).skipped, false, 'no friends: just paid');
eq(ladderCardView({ ...withFriends('month', 3, 1), priceSet: false }), null, 'friends never make the card show a price Stripe does not hold');
eq(ladderCardView({ ...withFriends('month', 3, 1), away: true }), null, 'a member who left sees no card, friends or not');

// Invite links
eq(inviteLink('https://sharpflowhq.com', CODE), `https://sharpflowhq.com/?invite=${CODE}`, 'the link a member shares');
eq(inviteLink('https://sharpflowhq.com/', CODE), `https://sharpflowhq.com/?invite=${CODE}`, 'no double slash');
eq(inviteCodeFrom(`?invite=${CODE}`), CODE, 'the code is read from the address');
eq(inviteCodeFrom(`?utm_source=x&invite=${CODE.toLowerCase()}&checkout=success`), CODE, 'lower case and other things in the address are fine');
eq(inviteCodeFrom(`?ref=${CODE}`), null, '?ref= belongs to My Flow share links and is left alone');
for (const bad of ['', '?invite=', '?invite=ABC', '?invite=ABCDEFGI', '?invite=%3Cscript%3E', null, undefined]) eq(inviteCodeFrom(bad), null, `no code in "${bad}"`);
{
  const box = new Map();
  const storage = { getItem: (k) => (box.has(k) ? box.get(k) : null), setItem: (k, v) => box.set(k, String(v)), removeItem: (k) => box.delete(k) };
  const T = NOW;
  const other = L.referralCode('member-two');
  eq(readInvite(storage, T), null, 'nothing kept at first');
  eq(rememberInvite(storage, 'nope', T), null, 'a bad code is not kept');
  eq(rememberInvite(storage, CODE, T), CODE, 'a code is kept');
  eq(rememberInvite(storage, other, T + 1000), CODE, 'the first link a visitor used wins');
  eq(readInvite(storage, T + 29 * 86400e3)?.code, CODE, 'still there after 29 days');
  eq(readInvite(storage, T + 31 * 86400e3), null, 'gone after 30 days');
  eq(rememberInvite(storage, other, T + 31 * 86400e3), other, 'and a new link can then be kept');
  for (let i = 0; i < 4; i++) noteInviteTry(storage, T + 31 * 86400e3);
  eq(readInvite(storage, T + 31 * 86400e3)?.tries, 4, 'attempts are counted');
  noteInviteTry(storage, T + 31 * 86400e3);
  eq(readInvite(storage, T + 31 * 86400e3), null, 'after five attempts it stops being sent');
  forgetInvite(storage);
  eq(box.has(INVITE_KEY), false, 'handed in: forgotten');
  box.set(INVITE_KEY, '{not json');
  eq(readInvite(storage, T), null, 'something broken in the browser: treated as nothing');
  const dead = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
  eq([readInvite(dead, T), rememberInvite(dead, CODE, T)], [null, null], 'storage blocked: nothing kept, nothing thrown');
  noteInviteTry(dead, T); forgetInvite(dead); n++;
}
eq([{ ok: true }, { ok: false, reason: 'not_new' }, { ok: false, reason: 'already_claimed' }, { ok: false, reason: 'unknown_code' }].map(inviteAnswerIsFinal), [true, true, true, true], 'a real answer from the server ends it');
eq([{ ok: false, reason: 'closed' }, { ok: false, reason: 'error' }, null, undefined, {}].map(inviteAnswerIsFinal), [false, false, false, false, false], 'not open yet, or a failure: kept for the next visit');

console.log(`testSharpLadderCard: ${n} checks passed`);
