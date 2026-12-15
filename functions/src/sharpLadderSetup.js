'use strict';

/**
 * One-time setup for the Sharp Ladder: the discounts the ladder puts on a
 * subscription must exist in Stripe before it is switched on.
 *
 * 24 for the monthly plan and 13 for the weekly plan, each a fixed amount off,
 * forever, and locked to that plan's product so it can never take money off
 * anything else. Yearly has none.
 *
 * Safe to run twice: a discount that is already there and right is left alone.
 * If one is there and wrong, nothing is created and the run stops.
 */

const L = require('./sharpLadder');

const LADDER_PLANS = ['month', 'week'];

/** What each discount must look like in Stripe. */
function couponParams(plan, productId) {
  if (!productId) throw new Error(`No product for the ${plan} plan`);
  return L.allCoupons(plan).map((c) => ({
    id: c.id,
    amount_off: c.amountOff,
    currency: c.currency,
    duration: c.duration,
    name: c.name,
    applies_to: { products: [productId] },
    metadata: { program: 'sharp_ladder', plan },
  }));
}

/** Is the discount already in Stripe the one we want? Returns the first difference, or null. */
function difference(have, want) {
  if (have.amount_off !== want.amount_off) return `amount_off is ${have.amount_off}, want ${want.amount_off}`;
  if (have.percent_off != null) return 'it is a percent-off discount';
  if (have.currency !== want.currency) return `currency is ${have.currency}`;
  if (have.duration !== want.duration) return `duration is ${have.duration}`;
  if (have.valid === false) return 'it is no longer valid';
  if (have.max_redemptions != null) return 'it has a redemption limit';
  if (have.redeem_by != null) return 'it has an end date';
  const locked = have.applies_to?.products || [];
  const wantLocked = want.applies_to.products;
  if (locked.length !== wantLocked.length || locked.some((p) => !wantLocked.includes(p))) {
    return `it is locked to ${locked.length ? locked.join(',') : 'nothing'}, want ${wantLocked.join(',')}`;
  }
  return null;
}

/**
 * The product each ladder plan is sold as: the product of the active price at
 * list, billed every one week or month. Stops unless there is exactly one.
 */
async function findProducts(stripe) {
  const seen = { month: new Set(), week: new Set() };
  for await (const price of stripe.prices.list({ active: true, type: 'recurring', limit: 100 })) {
    const r = price.recurring || {};
    for (const plan of LADDER_PLANS) {
      if (r.interval === plan && (r.interval_count || 1) === 1 && price.currency === 'usd'
        && price.unit_amount === L.PLANS[plan].list) {
        seen[plan].add(typeof price.product === 'string' ? price.product : price.product?.id);
      }
    }
  }
  const out = {};
  for (const plan of LADDER_PLANS) {
    if (seen[plan].size !== 1) {
      throw new Error(`Found ${seen[plan].size} products with an active ${plan} price at list; name the product to use`);
    }
    [out[plan]] = [...seen[plan]];
  }
  return out;
}

/**
 * Check, and when `apply` is true create, every ladder discount.
 * products: { month: 'prod_…', week: 'prod_…' }
 * Returns { want, there, missing, wrong, created }.
 */
async function setupCoupons({ stripe, products, apply = false }) {
  const want = LADDER_PLANS.flatMap((plan) => couponParams(plan, products[plan]));
  const there = [];
  const missing = [];
  const wrong = [];
  for (const w of want) {
    let have = null;
    try {
      have = await stripe.coupons.retrieve(w.id, { expand: ['applies_to'] });
    } catch (err) {
      if (err?.code !== 'resource_missing' && err?.statusCode !== 404) throw err;
    }
    if (!have) { missing.push(w); continue; }
    const diff = difference(have, w);
    if (diff) wrong.push({ id: w.id, why: diff });
    else there.push(w.id);
  }
  const created = [];
  if (apply && !wrong.length) {
    for (const w of missing) {
      await stripe.coupons.create(w, { idempotencyKey: `ladder-setup:${w.id}:${w.amount_off}:${w.applies_to.products[0]}` });
      created.push(w.id);
    }
  }
  return { want: want.length, there, missing: missing.map((w) => w.id), wrong, created };
}

module.exports = { LADDER_PLANS, couponParams, difference, findProducts, setupCoupons };
