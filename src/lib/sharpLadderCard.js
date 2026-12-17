/**
 * What the Sharp Ladder card on the account page shows, worked out from the
 * member's own record (ladder_members/{uid}, written only by the server).
 *
 * Pure: no database, no clock. The card draws whatever this returns, and
 * draws nothing when it returns null.
 *
 * The rule that matters most: a member is never shown a price they will not
 * be charged. So nothing is shown unless the program is on for this member,
 * and a ladder price is shown only when the record says Stripe holds it.
 *
 * The price steps below are a copy of functions/src/sharpLadder.js, for
 * drawing the staircase. tests/testSharpLadderCard.mjs fails if the two ever
 * differ, and the card shows nothing if the record disagrees with the copy.
 */

import { isInviteCode } from './ladderInvite.js';

/** Friends: steps skipped for each friend, how many friends count, and the wait in days. Copies of the server's rules. */
export const LADDER_FRIENDS = { steps: 3, max: 4, holdDays: 14 };

export const LADDER_PLANS = {
  month: {
    word: 'Monthly',
    per: 'mo',
    list: 2599,
    // Bill 1 to bill 24. Bill 24 and every bill after it is the floor.
    prices: [
      2599, 2308, 2131, 2027, 1954, 1892, 1850, 1819, 1799, 1783, 1773, 1767,
      1750, 1733, 1715, 1698, 1681, 1663, 1646, 1629, 1611, 1594, 1577, 1559,
    ],
  },
  week: {
    word: 'Weekly',
    per: 'wk',
    list: 799,
    // [from bill, price]. The price holds until the next row.
    levels: [
      [1, 799], [2, 767], [3, 735], [4, 710], [5, 690], [6, 674], [8, 655],
      [13, 623], [26, 582], [39, 559], [52, 543], [78, 511], [104, 479],
    ],
  },
};

/** Tier by monthly step. */
export const LADDER_TIERS = [
  { name: 'Rookie', from: 1 },
  { name: 'Starter', from: 2 },
  { name: 'Pro', from: 4 },
  { name: 'All-Star', from: 7 },
  { name: 'MVP', from: 12 },
  { name: 'Hall of Fame', from: 24 },
];

/** The last bill number with its own price. */
export function floorAt(plan) {
  const p = LADDER_PLANS[plan];
  return p.prices ? p.prices.length : p.levels[p.levels.length - 1][0];
}

/** Price of bill number n, in cents. */
export function priceAt(plan, n) {
  const p = LADDER_PLANS[plan];
  const bill = Math.max(1, Math.min(floorAt(plan), Math.floor(n)));
  if (p.prices) return p.prices[bill - 1];
  let price = p.list;
  for (const [from, cents] of p.levels) {
    if (bill >= from) price = cents;
  }
  return price;
}

/** A position on any plan as a monthly step, by time paid. */
export function monthlyStep(plan, position) {
  if (position < 1) return 0;
  if (plan === 'week') return Math.min(24, Math.floor(((position - 1) * 12) / 52) + 1);
  return Math.min(24, position);
}

/** The first bill number on a plan that sits in a tier. */
export function tierStartsAt(plan, tier) {
  if (plan === 'week') return Math.ceil(((tier.from - 1) * 52) / 12) + 1;
  return tier.from;
}

export const money = (cents) => `$${(cents / 100).toFixed(2)}`;

const whole = (v) => Number.isInteger(v) && v >= 0;

/** The price steps as bars: one per price. */
function barsFor(plan, nextBill) {
  const p = LADDER_PLANS[plan];
  const steps = p.prices ? p.prices.map((cents, i) => [i + 1, cents]) : p.levels;
  const low = steps[steps.length - 1][1];
  let nextIndex = 0;
  steps.forEach(([from], i) => { if (nextBill >= from) nextIndex = i; });
  return steps.map(([from, cents], i) => ({
    from,
    cents,
    // 0 at the lowest price, 1 at list.
    height: (cents - low) / (p.list - low),
    state: i < nextIndex ? 'paid' : i === nextIndex ? 'next' : 'ahead',
  }));
}

/** Steps from friends as payments on a plan. */
function friendJump(plan) {
  return plan === 'week' ? Math.round((LADDER_FRIENDS.steps * 52) / 12) : LADDER_FRIENDS.steps;
}

/**
 * The "bring a friend" part, or null when the record carries no invite code
 * (friends are not switched on).
 */
function friendsView(rec, position, nextBillCents) {
  if (!isInviteCode(rec.refCode)) return null;
  const counted = whole(rec.friendsCounted) ? Math.min(LADDER_FRIENDS.max, rec.friendsCounted) : 0;
  const waiting = whole(rec.friendsWaiting) ? rec.friendsWaiting : 0;
  const left = LADDER_FRIENDS.max - counted;
  // What one more friend would do to the next bill. Friends only move a member who has started.
  let gain = null;
  if (left > 0 && position > 0) {
    const cents = priceAt(rec.plan, Math.min(floorAt(rec.plan), position + friendJump(rec.plan)) + 1);
    if (cents < nextBillCents) gain = { fromCents: nextBillCents, toCents: cents };
  }
  return {
    code: rec.refCode,
    counted,
    waiting: Math.min(waiting, left),
    max: LADDER_FRIENDS.max,
    left,
    stepsEach: LADDER_FRIENDS.steps,
    stepsEarned: counted * LADDER_FRIENDS.steps,
    holdDays: LADDER_FRIENDS.holdDays,
    gain,
  };
}

/**
 * What to draw.
 *   null                          draw nothing
 *   { kind: 'yearly' }            yearly members: already the lowest price
 *   { kind: 'coupon' }            on another discount: the ladder is not running
 *   { kind: 'ladder', ... }       on the ladder (start: true before the first counted payment)
 */
export function ladderCardView(rec) {
  if (!rec || typeof rec !== 'object') return null;
  if (rec.v !== 1 || rec.mode !== 'on') return null;
  // Their subscription has ended (or they are not an active member right now).
  // Steps do not survive leaving, so there is no ladder price to show.
  if (rec.away === true) return null;
  if (rec.plan === 'year') return rec.eligible === false ? { kind: 'yearly' } : null;
  const p = LADDER_PLANS[rec.plan];
  if (!p) return null;
  // A bill we could not read means the count may be short. Say nothing.
  if (rec.unreadable > 0) return null;

  if (rec.eligible === false) {
    return rec.reason === 'coupon'
      ? { kind: 'coupon', plan: rec.plan, per: p.per, listCents: p.list, firstDropCents: priceAt(rec.plan, 2) }
      : null;
  }
  if (rec.eligible !== true) return null;

  const position = rec.position;
  if (!whole(position) || rec.club === true) return null;
  const nextBill = Math.min(floorAt(rec.plan), position + 1);
  const nextBillCents = priceAt(rec.plan, nextBill);
  // The record must agree with the price steps drawn here, to the cent.
  if (rec.listCents !== p.list || rec.nextBillCents !== nextBillCents) return null;
  // Show a price only when the record says Stripe holds exactly that price.
  if (rec.priceSet !== true) return null;

  const floor = floorAt(rec.plan);
  const floorCents = priceAt(rec.plan, floor);
  // The next bill is already the lowest price one payment before the floor is "reached".
  const atFloor = nextBillCents <= floorCents;
  let drop = null;
  if (!atFloor) {
    let bill = nextBill + 1;
    while (bill < floor && priceAt(rec.plan, bill) >= nextBillCents) bill += 1;
    drop = { payments: bill - nextBill, fromCents: nextBillCents, toCents: priceAt(rec.plan, bill) };
  }

  const step = monthlyStep(rec.plan, position);
  let tierIndex = -1;
  LADDER_TIERS.forEach((t, i) => { if (step >= t.from) tierIndex = i; });
  const nextTier = rec.nextTier && typeof rec.nextTier.name === 'string' && whole(rec.nextTier.payments) && rec.nextTier.payments > 0
    ? { name: rec.nextTier.name, payments: rec.nextTier.payments }
    : null;

  return {
    kind: 'ladder',
    start: position === 0,
    plan: rec.plan,
    planWord: p.word,
    per: p.per,
    position,
    // Payments that counted. Past the last step this keeps growing while the position stays put.
    // A member moved up by friends has a position ahead of their payments.
    payments: whole(rec.payments) && (rec.payments >= position || (whole(rec.lead) && rec.lead > 0)) ? rec.payments : position,
    skipped: whole(rec.lead) && rec.lead > 0,
    tier: tierIndex >= 0 ? LADDER_TIERS[tierIndex].name : null,
    tierIndex,
    listCents: p.list,
    nextBillCents,
    offPercent: Math.round((1 - nextBillCents / p.list) * 100),
    atFloor,
    floorCents,
    floorBill: floor,
    drop,
    nextTier,
    savedCents: whole(rec.savedCents) ? rec.savedCents : 0,
    bars: barsFor(rec.plan, nextBill),
    friends: friendsView(rec, position, nextBillCents),
    tiers: LADDER_TIERS.map((t, i) => ({
      name: t.name,
      // What the next bill costs once a member is in this tier.
      cents: priceAt(rec.plan, tierStartsAt(rec.plan, t) + 1),
      reached: i <= tierIndex,
      current: i === tierIndex,
    })),
  };
}
