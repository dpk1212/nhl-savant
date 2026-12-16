/**
 * Sharp Ladder: check or create the ladder discounts in Stripe.
 *
 *   node scripts/ladderSetupCoupons.mjs --key-file <path>            check only, changes nothing
 *   node scripts/ladderSetupCoupons.mjs --key-file <path> --apply    create what is missing
 *
 * The key is read from the file (or STRIPE_SECRET_KEY) and never printed.
 * A test key works as is. A live key is refused unless --live is also given.
 * Optional: --month-product prod_… --week-product prod_…
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../functions/', import.meta.url));
const Stripe = require('stripe');
const { findProducts, setupCoupons } = require('./src/sharpLadderSetup.js');

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);

const keyFile = value('--key-file');
const key = (keyFile ? fs.readFileSync(keyFile, 'utf8') : process.env.STRIPE_SECRET_KEY || '').trim();
if (!key) { console.error('No Stripe key. Use --key-file <path>.'); process.exit(1); }
const isTest = /^(sk|rk)_test_/.test(key);
const isLive = /^(sk|rk)_live_/.test(key);
if (!isTest && !isLive) { console.error('That does not look like a Stripe secret key.'); process.exit(1); }
if (isLive && !flag('--live')) { console.error('This is a LIVE key. Nothing was done. Add --live to use it.'); process.exit(1); }

const apply = flag('--apply');
const stripe = new Stripe(key);
console.log(`Stripe mode: ${isLive ? 'LIVE' : 'test'} | ${apply ? 'CREATING what is missing' : 'check only, nothing will change'}`);

const products = { month: value('--month-product'), week: value('--week-product') };
if (!products.month || !products.week) Object.assign(products, { ...(await findProducts(stripe)), ...Object.fromEntries(Object.entries(products).filter(([, v]) => v)) });

const r = await setupCoupons({ stripe, products, apply });
console.log(`Ladder discounts wanted: ${r.want}`);
console.log(`Already there and right: ${r.there.length}`);
console.log(`Missing: ${r.missing.length}${r.missing.length ? ` (${r.missing[0]} … ${r.missing[r.missing.length - 1]})` : ''}`);
if (r.wrong.length) {
  console.log(`There but WRONG: ${r.wrong.length}. Nothing was created.`);
  for (const w of r.wrong) console.log(`  ${w.id}: ${w.why}`);
  process.exit(2);
}
console.log(apply ? `Created: ${r.created.length}` : 'Run again with --apply to create the missing ones.');
