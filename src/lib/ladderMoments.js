/**
 * Sharp Ladder moments: what to celebrate when a member opens the site.
 *
 * Works from the same view the account card draws (ladderCardView) and what
 * this browser last saw. So a moment can only ever show a price the card
 * would show: nothing here fires unless the ladder is on for the member and
 * Stripe holds the price.
 *
 *   welcome          the first time this browser sees the member on the ladder
 *   step             a payment counted and they moved up
 *   tier             ...and reached a new level (Starter, Pro, ...)
 *   floor            ...and now have the lowest price
 *   friend_counted   a friend's 14 days passed: steps skipped
 *   friend_waiting   a friend joined with their link and is in the wait
 *
 * Starting over (a lower position than last seen) is never a moment.
 * Pure: no database, no clock. Storage is passed in.
 */

import { LADDER_FRIENDS, LADDER_TIERS, money, tierStartsAt } from './sharpLadderCard.js';

export const LADDER_SEEN_KEY = 'sf_ladder_seen_v1';
export const LADDER_MOMENTS_PER_VISIT = 2;

const whole = (v) => Number.isInteger(v) && v >= 0;
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What is worth remembering about a view, or null when the member is not on the ladder. */
export function ladderSnapshot(view) {
  if (!view || view.kind !== 'ladder') return null;
  return {
    v: 1,
    plan: view.plan,
    position: view.position,
    payments: view.payments,
    tierIndex: view.tierIndex,
    nextBillCents: view.nextBillCents,
    atFloor: view.atFloor === true,
    counted: view.friends ? view.friends.counted : 0,
    waiting: view.friends ? view.friends.waiting : 0,
  };
}

function validSeen(s) {
  return !!s && typeof s === 'object' && s.v === 1 && (s.plan === 'month' || s.plan === 'week')
    && whole(s.position) && whole(s.payments) && Number.isInteger(s.tierIndex) && whole(s.nextBillCents)
    && whole(s.counted) && whole(s.waiting) && typeof s.atFloor === 'boolean';
}

const keyFor = (uid) => `${LADDER_SEEN_KEY}:${uid}`;

/** What this browser last saw for a member, or null. */
export function readLadderSeen(storage, uid) {
  if (!uid) return null;
  try {
    const held = JSON.parse(storage.getItem(keyFor(uid)) || 'null');
    return validSeen(held) ? held : null;
  } catch {
    return null;
  }
}

/** Returns true when it was kept. */
export function saveLadderSeen(storage, uid, snapshot) {
  if (!uid || !validSeen(snapshot)) return false;
  try {
    storage.setItem(keyFor(uid), JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

/** How far a member is through their level, 0 to 1, or null at the top level. */
function levelProgress(view) {
  const next = LADDER_TIERS[view.tierIndex + 1];
  if (!next || !view.nextTier) return null;
  const from = view.tierIndex >= 0 ? tierStartsAt(view.plan, LADDER_TIERS[view.tierIndex]) : 0;
  const to = tierStartsAt(view.plan, next);
  if (!(to > from)) return null;
  return Math.max(0, Math.min(1, (view.position - from) / (to - from)));
}

/** The parts every moment carries, from the view. */
function base(view) {
  return {
    plan: view.plan,
    per: view.per,
    position: view.position,
    payments: view.payments,
    tier: view.tier,
    tierIndex: view.tierIndex,
    listCents: view.listCents,
    nextBillCents: view.nextBillCents,
    offPercent: view.offPercent,
    drop: view.drop,
    nextTier: view.nextTier,
    progress: levelProgress(view),
    friends: view.friends
      ? { code: view.friends.code, counted: view.friends.counted, waiting: view.friends.waiting, max: view.friends.max, left: view.friends.left }
      : null,
  };
}

/**
 * The moments to show, most important first, at most LADDER_MOMENTS_PER_VISIT.
 * `seen` is what readLadderSeen returned (null on a browser that has never seen this member on the ladder).
 */
export function ladderMoments(seen, view) {
  const now = ladderSnapshot(view);
  if (!now) return [];
  const b = base(view);
  const prev = validSeen(seen) ? seen : null;

  if (!prev) {
    return [{ ...b, kind: 'welcome', key: `welcome:${now.position}`, start: view.start === true, wasCents: now.nextBillCents < view.listCents ? view.listCents : null }];
  }
  // A different plan or a lower position: they changed plan or started over. Not a moment.
  if (prev.plan !== now.plan || now.position < prev.position) return [];

  const out = [];
  const friendsAdded = now.counted - prev.counted;
  const moved = now.position > prev.position;
  const paid = now.payments > prev.payments;
  const levelUp = now.tierIndex > prev.tierIndex;
  const cheaper = now.nextBillCents < prev.nextBillCents;
  // With a friend and a payment in the same visit, the price change belongs to the payment moment.
  const stepToo = moved && (friendsAdded <= 0 || paid);

  if (friendsAdded > 0) {
    out.push({
      ...b,
      kind: 'friend_counted',
      key: `friend:${now.counted}`,
      added: friendsAdded,
      stepsSkipped: friendsAdded * LADDER_FRIENDS.steps,
      all: now.counted >= LADDER_FRIENDS.max,
      levelUp: levelUp && !stepToo,
      wasCents: cheaper && !stepToo ? prev.nextBillCents : null,
    });
  }
  if (stepToo) {
    const kind = now.atFloor && !prev.atFloor ? 'floor' : levelUp ? 'tier' : 'step';
    out.push({ ...b, kind, key: `${kind}:${now.position}`, wasCents: cheaper ? prev.nextBillCents : null });
  }
  if (now.waiting > prev.waiting) {
    out.push({ ...b, kind: 'friend_waiting', key: `waiting:${now.counted}:${now.waiting}`, joined: now.waiting - prev.waiting, wasCents: null });
  }
  return out.slice(0, LADDER_MOMENTS_PER_VISIT);
}

/** After the next payment, or after N more: the next lower price. */
function dropLine(m) {
  if (!m.drop) return null;
  return m.drop.payments === 1
    ? `After your next payment: ${money(m.drop.toCents)}.`
    : `${m.drop.payments} more payments to ${money(m.drop.toCents)}.`;
}

/**
 * The words on a moment: { eyebrow, title, chip, body, fine, price }.
 * price is false for a moment that is not about the member's price.
 */
export function ladderMomentCopy(m) {
  const f = m.friends;
  switch (m.kind) {
    case 'welcome':
      return {
        eyebrow: 'The Sharp Ladder',
        title: 'Your price drops with every payment.',
        chip: m.start || !m.tier ? null : m.tier.toUpperCase(),
        body: m.start
          ? 'Your first payment at the regular price starts it.'
          : `We counted the ${count(m.payments, 'payment')} you have already made.`,
        fine: 'Cancel and your ladder starts over.',
        price: true,
      };
    case 'tier':
      return {
        eyebrow: 'New level',
        title: m.tier,
        chip: `LEVEL ${m.tierIndex + 1} OF ${LADDER_TIERS.length}`,
        body: [`${count(m.payments, 'payment')} counted.`, dropLine(m)].filter(Boolean).join(' '),
        fine: null,
        price: true,
      };
    case 'floor':
      return {
        eyebrow: 'Top of the ladder',
        title: 'You have the lowest price.',
        chip: m.tier ? m.tier.toUpperCase() : null,
        body: `${money(m.nextBillCents)} on every bill from here.`,
        fine: null,
        price: true,
      };
    case 'step':
      return {
        eyebrow: `Payment ${m.payments} counted`,
        title: m.wasCents ? 'Your price just dropped.' : 'One step closer.',
        chip: m.tier ? m.tier.toUpperCase() : null,
        body: dropLine(m),
        fine: null,
        price: true,
      };
    case 'friend_counted':
      return {
        eyebrow: `Friend counted · ${f ? f.counted : m.added} of ${LADDER_FRIENDS.max}`,
        title: m.all ? `All ${LADDER_FRIENDS.max} friends counted.` : `You skipped ${m.stepsSkipped} steps.`,
        chip: m.levelUp && m.tier ? `NOW ${m.tier.toUpperCase()}` : null,
        body: m.all
          ? `You skipped ${LADDER_FRIENDS.max * LADDER_FRIENDS.steps} steps in all. Thank you for bringing them.`
          : `${count(f ? f.left : 0, 'more friend')} can count.`,
        fine: null,
        price: true,
      };
    case 'friend_waiting':
      return {
        eyebrow: 'Bring a friend',
        title: m.joined === 1 ? 'A friend joined with your link.' : `${m.joined} friends joined with your link.`,
        chip: null,
        body: m.joined === 1
          ? `They count after ${LADDER_FRIENDS.holdDays} days if their payment holds. Then you skip ${LADDER_FRIENDS.steps} steps.`
          : `Each one counts after ${LADDER_FRIENDS.holdDays} days if their payment holds, and skips you ${LADDER_FRIENDS.steps} steps.`,
        fine: null,
        price: false,
      };
    default:
      return null;
  }
}
