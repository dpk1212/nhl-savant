'use strict';

/**
 * The Sharp Ladder: the longer a member pays, the less they pay.
 *
 * Pure rules only. No Stripe calls, no database, no clock of its own. The
 * webhook and the account page both read the answer from here, so a member
 * can never be shown one price and charged another.
 *
 * Words:
 *   payment   one paid bill that counts (see countsAsPayment)
 *   tenure    how many payments the member has made in their current run
 *   lead      bonus steps from friends and cold weeks, in monthly steps
 *   position  tenure plus lead, capped at the floor: where they stand
 *   next bill priced one step past the position
 *
 * All money is in cents.
 */

const crypto = require('crypto');

const DAY = 24 * 60 * 60 * 1000;

function planOf(plan) {
  const p = PLANS[plan];
  if (!p) throw new Error(`Unknown plan: ${plan}`);
  return p;
}

const PLANS = {
  month: {
    list: 2599,
    club: 1299,
    // Bill 1 to bill 24. Bill 24 and every bill after it is the floor.
    prices: [
      2599, 2308, 2131, 2027, 1954, 1892, 1850, 1819, 1799, 1783, 1773, 1767,
      1750, 1733, 1715, 1698, 1681, 1663, 1646, 1629, 1611, 1594, 1577, 1559,
    ],
    keepDays: 45,
  },
  week: {
    list: 799,
    club: 400,
    // [from bill, price]. The price holds until the next row.
    levels: [
      [1, 799], [2, 767], [3, 735], [4, 710], [5, 690], [6, 674], [8, 655],
      [13, 623], [26, 582], [39, 559], [52, 543], [78, 511], [104, 479],
    ],
    keepDays: 14,
  },
  // Yearly is not on the ladder: it is already the cheapest way to pay
  // ($12.50 a month, below the monthly club price). It never gets a ladder
  // price, a tier or a coupon, and its bills earn no steps.
  year: {
    list: 15000,
    ladder: false,
  },
};

function onLadder(plan) {
  return planOf(plan).ladder !== false;
}

/** Tier by monthly step. */
const TIERS = [
  { name: 'Rookie', from: 1 },
  { name: 'Starter', from: 2 },
  { name: 'Pro', from: 4 },
  { name: 'All-Star', from: 7 },
  { name: 'MVP', from: 12 },
  { name: 'Hall of Fame', from: 24 },
];

const RULES = {
  maxLead: 12,
  referralSteps: 3,
  referralsThatCount: 4,
  // A friend counts once their first real bill, paid at half the regular
  // price or more, has gone this many days with no refund or dispute.
  referralHoldDays: 14,
  referralMinShare: 0.5,
  // A friend who used a link but never paid stops being tracked after this.
  referralClaimDays: 45,
  clubFriends: 5,
  clubGraceDays: 30,
  coldWeek: { steps: 2, units: -10, graded: 20, gapDays: 60, perYear: 3 },
  coldMonth: { steps: 4, units: -15, graded: 80, gapDays: 182 },
  coldStepsPerYear: 8,
  coldMinTenure: 2,
  pauseKeepDays: 60,
  restartDays: 180,
};

const COUPON_PREFIX = 'ladder_';


/** The last bill number with its own price. From here on the price is the floor. */
function floorAt(plan) {
  const p = planOf(plan);
  if (!onLadder(plan)) return 1;
  return p.prices ? p.prices.length : p.levels[p.levels.length - 1][0];
}

/** Price of bill number n on a plan, in cents. */
function priceAt(plan, n) {
  const p = planOf(plan);
  if (!onLadder(plan)) return p.list;
  const bill = Math.max(1, Math.min(floorAt(plan), Math.floor(n)));
  if (p.prices) return p.prices[bill - 1];
  let price = p.list;
  for (const [from, cents] of p.levels) {
    if (bill >= from) price = cents;
  }
  return price;
}

/** A position on any plan as a monthly step, by time paid. */
function monthlyStep(plan, position) {
  if (!onLadder(plan) || position < 1) return 0;
  if (plan === 'week') return Math.min(24, Math.floor(((position - 1) * 12) / 52) + 1);
  return Math.min(24, position);
}

function tierAt(plan, position) {
  const step = monthlyStep(plan, position);
  if (step < 1) return null;
  let tier = TIERS[0];
  for (const t of TIERS) {
    if (step >= t.from) tier = t;
  }
  return tier.name;
}

/** Bonus steps as payments on a plan. */
function leadInPayments(plan, steps) {
  if (!onLadder(plan)) return 0;
  if (plan === 'week') return Math.round((steps * 52) / 12);
  return steps;
}

/**
 * Where a member stands after moving to another plan, by time paid.
 * Moving to yearly leaves the ladder, and time paid on yearly carries nothing back.
 */
function convertPosition(from, to, position) {
  if (!onLadder(from) || !onLadder(to)) return 0;
  if (from === to || position < 1) return Math.max(0, position);
  const step = monthlyStep(from, position);
  if (to === 'week') return Math.ceil(((step - 1) * 52) / 12) + 1;
  return step;
}

function isLadderCoupon(id) {
  return typeof id === 'string' && id.startsWith(COUPON_PREFIX);
}

/**
 * A member is on the ladder only while no outside coupon is attached.
 * `discounts` is every discount on the subscription and on the customer:
 * [{ couponId }].
 */
function eligibility(discounts = []) {
  const outside = discounts.filter((d) => !isLadderCoupon(d.couponId));
  return outside.length ? { eligible: false, reason: 'coupon' } : { eligible: true, reason: null };
}

/**
 * Does this bill count as a payment?
 * Paid in cash, at full price or at a ladder price, a normal first or
 * renewal bill, and never refunded or disputed.
 * inv: { paid, amountPaid, refunded, disputed, billingReason, discounts: [{ couponId }] }
 */
function countsAsPayment(inv) {
  if (!inv || inv.paid !== true) return false;
  if (!(inv.amountPaid > 0)) return false;
  if (inv.refunded || inv.disputed) return false;
  if (inv.billingReason !== 'subscription_create' && inv.billingReason !== 'subscription_cycle') return false;
  return (inv.discounts || []).every((d) => isLadderCoupon(d.couponId));
}

/**
 * Does this bill cover time as a member? Any paid first or renewal bill that
 * was not refunded or disputed, whatever its price. A bill on a coupon covers
 * time without counting as a payment.
 */
function coversTime(inv) {
  if (!inv || inv.paid !== true) return false;
  if (inv.refunded || inv.disputed) return false;
  return inv.billingReason === 'subscription_create' || inv.billingReason === 'subscription_cycle';
}

/**
 * Tenure on `plan` from the bills of ONE subscription.
 * Leaving and coming back starts over: a member who cancels and signs up
 * again has a new subscription, and the caller hands in that subscription's
 * bills only (see sharpLadderLedger.billsOfSubscription).
 * Each bill may carry its own `plan`; a change of plan on the same
 * subscription carries the position over by time paid (yearly carries
 * nothing either way).
 * Bills that do not count add no step, but a paid one still covers its
 * period, so months spent on a coupon are never mistaken for time away.
 * Time away costs nothing if short, one step if longer, and everything after
 * 180 days. A pause of up to 60 days is a short gap.
 * invoices: [{ ...countsAsPayment fields, plan, paidAt, periodEnd, afterPause }]
 */
function tenureFrom(plan, invoices = []) {
  planOf(plan);
  const bills = invoices.filter(coversTime).sort((x, y) => x.paidAt - y.paidAt);
  let tenure = 0;
  let on = null;
  let coveredTo = null;
  for (const inv of bills) {
    const p = inv.plan || plan;
    if (on && on !== p) tenure = convertPosition(on, p, tenure);
    on = p;
    if (coveredTo != null && onLadder(p)) {
      const gapDays = (inv.paidAt - coveredTo) / DAY;
      const keep = inv.afterPause ? RULES.pauseKeepDays : planOf(p).keepDays;
      if (gapDays > RULES.restartDays) tenure = 0;
      else if (gapDays > keep) tenure = Math.max(0, tenure - 1);
    }
    if (onLadder(p) && countsAsPayment(inv)) tenure += 1;
    const end = inv.periodEnd != null ? inv.periodEnd : inv.paidAt;
    coveredTo = coveredTo == null ? end : Math.max(coveredTo, end);
  }
  if (on && on !== plan) tenure = convertPosition(on, plan, tenure);
  return onLadder(plan) ? tenure : 0;
}

/** Did the board's week or month qualify as cold? */
function isCold(kind, { units, graded }) {
  const r = kind === 'cold_month' ? RULES.coldMonth : RULES.coldWeek;
  return Number.isFinite(units) && Number.isFinite(graded) && units <= r.units && graded >= r.graded;
}

/**
 * How many steps a cold week or month gives this member, after the caps.
 * prior: boosts already granted, [{ kind, at, steps }].
 * Returns { steps, reason }. steps 0 means nothing is granted.
 */
function coldGrant(kind, at, { prior = [], tenure = 0, atFloor = false } = {}) {
  const r = kind === 'cold_month' ? RULES.coldMonth : RULES.coldWeek;
  if (tenure < RULES.coldMinTenure) return { steps: 0, reason: 'too_new' };
  if (atFloor) return { steps: 0, reason: 'at_floor' };
  const cold = prior.filter((b) => b.kind === 'cold_week' || b.kind === 'cold_month');
  const same = cold.filter((b) => b.kind === kind);
  if (same.some((b) => at - b.at < r.gapDays * DAY)) return { steps: 0, reason: 'too_soon' };
  const year = cold.filter((b) => at - b.at < 365 * DAY);
  if (r.perYear && year.filter((b) => b.kind === kind).length >= r.perYear) return { steps: 0, reason: 'year_cap' };
  const used = year.reduce((s, b) => s + (b.steps || 0), 0);
  const steps = Math.min(r.steps, RULES.coldStepsPerYear - used);
  return steps > 0 ? { steps, reason: null } : { steps: 0, reason: 'year_cap' };
}

/** Total bonus steps a member holds, after the caps. */
function leadFrom(boosts = []) {
  const referrals = boosts.filter((b) => b.kind === 'referral').length;
  const fromFriends = Math.min(RULES.referralsThatCount, referrals) * RULES.referralSteps;
  const fromCold = boosts
    .filter((b) => b.kind === 'cold_week' || b.kind === 'cold_month')
    .reduce((s, b) => s + (b.steps || 0), 0);
  return Math.min(RULES.maxLead, fromFriends + fromCold);
}

/** Letters and digits that are hard to mix up when read aloud or typed. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

/**
 * A member's invite code. Always the same for the same member, and it cannot
 * be turned back into who they are.
 */
function referralCode(uid) {
  if (typeof uid !== 'string' || !uid) return null;
  const hash = crypto.createHash('sha256').update(`sharp-ladder-invite:${uid}`).digest();
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) code += CODE_LETTERS[hash[i] % CODE_LETTERS.length];
  return code;
}

function isReferralCode(code) {
  return typeof code === 'string' && code.length === CODE_LENGTH && [...code].every((ch) => CODE_LETTERS.includes(ch));
}

/** How many friends have counted for this member, up to the number that earn steps. */
function friendsCounted(boosts = []) {
  return Math.min(RULES.referralsThatCount, boosts.filter((b) => b.kind === 'referral').length);
}

/** Half-Off Club: at the floor with five friends paying, or inside the grace period. */
function inClub({ atFloor, friendsPaying = 0, clubLostAt = null, now }) {
  if (!atFloor) return false;
  if (friendsPaying >= RULES.clubFriends) return true;
  return clubLostAt != null && now - clubLostAt <= RULES.clubGraceDays * DAY;
}

/**
 * Everything the webhook and the account page need for one member.
 * { plan, tenure, boosts, friendsPaying, clubLostAt, discounts, now }
 */
function ladderState({ plan, tenure = 0, boosts = [], friendsPaying = 0, clubLostAt = null, discounts = [], now = Date.now() }) {
  const p = planOf(plan);
  const off = { lead: 0, position: 0, tier: null, atFloor: false, club: false, listCents: p.list, nextBillCents: null, thenCents: null, coupon: null, nextTier: null };
  if (!onLadder(plan)) return { plan, eligible: false, reason: 'yearly', tenure: 0, ...off };
  const floor = floorAt(plan);
  const { eligible, reason } = eligibility(discounts);
  if (!eligible) {
    return { plan, eligible, reason, tenure, lead: 0, position: 0, tier: null, atFloor: false, club: false, listCents: p.list, nextBillCents: null, thenCents: null, coupon: null, nextTier: null };
  }
  const lead = tenure > 0 ? leadFrom(boosts) : 0;
  const position = Math.min(floor, tenure + leadInPayments(plan, lead));
  const atFloor = position >= floor;
  const club = inClub({ atFloor, friendsPaying, clubLostAt, now });
  const nextBillCents = club ? p.club : priceAt(plan, position + 1);
  const thenCents = club ? p.club : priceAt(plan, position + 2);
  const tier = tierAt(plan, position);
  const step = monthlyStep(plan, position);
  const next = TIERS.find((t) => t.from > step) || null;
  let nextTier = null;
  if (next) {
    let pos = position;
    while (pos < floor && monthlyStep(plan, pos) < next.from) pos += 1;
    nextTier = { name: next.name, payments: pos - position };
  }
  return {
    plan, eligible, reason, tenure, lead, position, tier, atFloor, club,
    listCents: p.list,
    nextBillCents,
    thenCents,
    coupon: couponFor(plan, nextBillCents, club),
    nextTier,
  };
}

/**
 * The Stripe coupon that makes the next bill come out at `cents`.
 * One fixed-amount, forever coupon per price. Null at list price.
 */
function couponFor(plan, cents, club = false) {
  const p = planOf(plan);
  if (!onLadder(plan)) return null;
  const off = p.list - cents;
  if (!(off > 0)) return null;
  return {
    id: `${COUPON_PREFIX}${plan}_${club ? 'club' : `off${off}`}`,
    amountOff: off,
    currency: 'usd',
    duration: 'forever',
    name: club ? 'Half-Off Club' : 'Sharp Ladder',
  };
}

/** Every coupon the ladder can ever ask for on a plan, for one-time setup. */
function allCoupons(plan) {
  const p = planOf(plan);
  if (!onLadder(plan)) return [];
  const seen = new Map();
  for (let n = 1; n <= floorAt(plan); n += 1) {
    const c = couponFor(plan, priceAt(plan, n));
    if (c) seen.set(c.id, c);
  }
  const club = couponFor(plan, p.club, true);
  seen.set(club.id, club);
  return [...seen.values()];
}

/**
 * What the member has saved against list on bills that counted.
 * Each bill is measured against the list price of the plan it was on.
 */
function savedCents(plan, invoices = []) {
  planOf(plan);
  return invoices.filter(countsAsPayment).reduce((s, inv) => {
    const p = inv.plan || plan;
    return onLadder(p) ? s + Math.max(0, planOf(p).list - inv.amountPaid) : s;
  }, 0);
}

module.exports = {
  PLANS, TIERS, RULES, COUPON_PREFIX,
  onLadder, floorAt, priceAt, monthlyStep, tierAt, leadInPayments, convertPosition,
  isLadderCoupon, eligibility, countsAsPayment, coversTime, tenureFrom,
  isCold, coldGrant, leadFrom, referralCode, isReferralCode, friendsCounted, inClub, ladderState, couponFor, allCoupons, savedCents,
};
