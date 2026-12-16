/**
 * Sharp Ladder one-time setup (functions/src/sharpLadderSetup.js).
 * Usage: node tests/testSharpLadderSetup.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../functions/src/sharpLadder.js');
const S = require('../functions/src/sharpLadderSetup.js');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

const PRODUCTS = { month: 'prod_month', week: 'prod_week' };

// A stand-in for Stripe's coupons and prices.
function fakeStripe({ coupons = {}, prices = [] } = {}) {
  const s = {
    held: { ...coupons },
    calls: [],
    coupons: {
      async retrieve(id, opts) {
        s.calls.push(['retrieve', id, opts]);
        if (!s.held[id]) throw Object.assign(new Error('No such coupon'), { code: 'resource_missing', statusCode: 404 });
        return s.held[id];
      },
      async create(params, opts) {
        s.calls.push(['create', params.id, opts]);
        if (s.held[params.id]) throw new Error('Coupon already exists');
        s.held[params.id] = { ...params, percent_off: null, valid: true, max_redemptions: null, redeem_by: null };
        return s.held[params.id];
      },
    },
    prices: { list() { return (async function* gen() { yield* prices; }()); } },
  };
  return s;
}

// ── What is asked for ───────────────────────────────────────────────────
{
  const month = S.couponParams('month', 'prod_month');
  const week = S.couponParams('week', 'prod_week');
  eq([month.length, week.length], [24, 13], '24 monthly and 13 weekly discounts');
  eq(S.couponParams('year', 'prod_year'), [], 'yearly has none');
  assert.throws(() => S.couponParams('month', null), /No product/); n++;
  for (const c of [...month, ...week]) {
    ok(L.isLadderCoupon(c.id), `${c.id} is a ladder id`);
    eq([c.currency, c.duration, c.applies_to.products.length], ['usd', 'forever', 1], `${c.id}: usd, forever, locked to one product`);
    ok(Number.isInteger(c.amount_off) && c.amount_off > 0, `${c.id}: a whole number of cents off`);
  }
  ok(month.every((c) => c.applies_to.products[0] === 'prod_month') && week.every((c) => c.applies_to.products[0] === 'prod_week'), 'each locked to its own plan');
  // Every price on the table is list minus one of these, and the id says how much.
  for (const plan of ['month', 'week']) {
    const byId = Object.fromEntries(S.couponParams(plan, 'p').map((c) => [c.id, c.amount_off]));
    for (let bill = 2; bill <= L.floorAt(plan) + 3; bill += 1) {
      const c = L.couponFor(plan, L.priceAt(plan, bill));
      eq(L.PLANS[plan].list - byId[c.id], L.priceAt(plan, bill), `${plan} bill ${bill}: the discount gives the table price`);
    }
    eq(L.PLANS[plan].list - byId[`ladder_${plan}_club`], L.PLANS[plan].club, `${plan}: the club discount gives the club price`);
  }
  eq(new Set([...month, ...week].map((c) => c.id)).size, 37, '37 different ids');
}

// ── Check only: nothing is created ──────────────────────────────────────
{
  const s = fakeStripe();
  const r = await S.setupCoupons({ stripe: s, products: PRODUCTS });
  eq([r.want, r.there.length, r.missing.length, r.wrong.length, r.created.length], [37, 0, 37, 0, 0], 'empty account: 37 missing');
  eq(s.calls.filter((c) => c[0] === 'create').length, 0, 'a check never creates');
  eq(Object.keys(s.held).length, 0, 'and Stripe is unchanged');
}

// ── Apply: creates all, and a second run does nothing ───────────────────
{
  const s = fakeStripe();
  const r = await S.setupCoupons({ stripe: s, products: PRODUCTS, apply: true });
  eq([r.created.length, Object.keys(s.held).length], [37, 37], 'apply creates 37');
  const keys = s.calls.filter((c) => c[0] === 'create').map((c) => c[2].idempotencyKey);
  eq(new Set(keys).size, 37, 'each with its own idempotency key');
  const again = await S.setupCoupons({ stripe: s, products: PRODUCTS, apply: true });
  eq([again.there.length, again.missing.length, again.created.length], [37, 0, 0], 'second run: all there, none created');
}

// ── Half done: only the missing ones are created ────────────────────────
{
  const s = fakeStripe();
  await S.setupCoupons({ stripe: s, products: PRODUCTS, apply: true });
  delete s.held.ladder_month_off291; delete s.held.ladder_week_club;
  const r = await S.setupCoupons({ stripe: s, products: PRODUCTS, apply: true });
  eq([r.there.length, r.created.sort()], [35, ['ladder_month_off291', 'ladder_week_club']], 'two missing: two created');
}

// ── One wrong: nothing at all is created ────────────────────────────────
{
  const right = (plan, id) => ({ ...S.couponParams(plan, PRODUCTS[plan]).find((c) => c.id === id), percent_off: null, valid: true, max_redemptions: null, redeem_by: null });
  const cases = [
    ['amount', { amount_off: 999 }, /amount_off/],
    ['percent', { percent_off: 10 }, /percent/],
    ['currency', { currency: 'cad' }, /currency/],
    ['duration', { duration: 'once' }, /duration/],
    ['invalid', { valid: false }, /valid/],
    ['limit', { max_redemptions: 5 }, /limit/],
    ['end date', { redeem_by: 1 }, /end date/],
    ['not locked', { applies_to: undefined }, /locked to nothing/],
    ['locked to another product', { applies_to: { products: ['prod_week'] } }, /locked to prod_week/],
    ['locked to two', { applies_to: { products: ['prod_month', 'prod_year'] } }, /locked to/],
  ];
  for (const [name, patch, why] of cases) {
    const s = fakeStripe({ coupons: { ladder_month_off291: { ...right('month', 'ladder_month_off291'), ...patch } } });
    const r = await S.setupCoupons({ stripe: s, products: PRODUCTS, apply: true });
    eq([r.wrong.length, r.wrong[0].id, r.created.length, Object.keys(s.held).length], [1, 'ladder_month_off291', 0, 1], `${name}: flagged, nothing created`);
    ok(why.test(r.wrong[0].why), `${name}: says why`);
  }
  eq(S.difference(right('week', 'ladder_week_off32'), S.couponParams('week', 'prod_week')[0]), null, 'a right one has no difference');
}

// ── A Stripe failure that is not "missing" stops the run ────────────────
{
  const s = fakeStripe();
  s.coupons.retrieve = async () => { throw Object.assign(new Error('rate limited'), { statusCode: 429 }); };
  await assert.rejects(() => S.setupCoupons({ stripe: s, products: PRODUCTS, apply: true }), /rate limited/); n++;
  eq(Object.keys(s.held).length, 0, 'and nothing was created');
}

// ── Finding the two products ────────────────────────────────────────────
{
  const price = (product, unit_amount, interval, extra = {}) => ({ product, unit_amount, currency: 'usd', recurring: { interval, interval_count: 1 }, ...extra });
  const base = [price('prod_m', 2599, 'month'), price('prod_w', 799, 'week'), price('prod_y', 15000, 'year')];
  eq(await S.findProducts(fakeStripe({ prices: base })), { month: 'prod_m', week: 'prod_w' }, 'one product each');
  eq(await S.findProducts(fakeStripe({ prices: [...base, price('prod_m', 2599, 'month'), price({ id: 'prod_w' }, 799, 'week')] })), { month: 'prod_m', week: 'prod_w' }, 'two prices on the same product is still one product');
  eq(await S.findProducts(fakeStripe({ prices: [...base, price('prod_x', 1999, 'month'), price('prod_q', 2599, 'month', { recurring: { interval: 'month', interval_count: 3 } }), price('prod_c', 2599, 'month', { currency: 'cad' })] })), { month: 'prod_m', week: 'prod_w' }, 'other amounts, quarterly and other currencies are ignored');
  await assert.rejects(() => S.findProducts(fakeStripe({ prices: [...base, price('prod_m2', 2599, 'month')] })), /Found 2 products with an active month price/); n++;
  await assert.rejects(() => S.findProducts(fakeStripe({ prices: [price('prod_m', 2599, 'month')] })), /Found 0 products with an active week price/); n++;
}

console.log(`testSharpLadderSetup: ${n} checks passed`);
