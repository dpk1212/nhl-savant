/**
 * Cyber Monday. 100% off the first week on Weekly.
 * Usage: node tests/testPaywallPromo.mjs
 */
import assert from 'assert';
import fs from 'fs';
import {
  PAYWALL_PROMO,
  PROMO_CODES,
  DEFAULT_PROMO_CODE,
  isPaywallPromoLive,
  promoPrice,
  formatPromoCountdown,
} from '../src/lib/paywallPromo.js';

let n = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  n++;
}
function eq(a, b, msg) {
  assert.strictEqual(a, b, msg);
  n++;
}

eq(PAYWALL_PROMO.code, 'CYBER', 'code');
eq(PAYWALL_PROMO.discount, 1, '100%');
eq(PAYWALL_PROMO.label, 'Cyber Monday', 'label');
eq(DEFAULT_PROMO_CODE, 'CYBER', 'default code');
eq(PAYWALL_PROMO.endMs, Date.parse('2026-12-05T05:00:00Z'), 'ends Sat Dec 5 12:00am ET');
ok(Array.isArray(PAYWALL_PROMO.tiers) && PAYWALL_PROMO.tiers.length === 1 && PAYWALL_PROMO.tiers.includes('scout'), 'weekly only');
ok(!PAYWALL_PROMO.tiers.includes('elite'), 'monthly stays full price');
ok(!PAYWALL_PROMO.tiers.includes('pro'), 'annual excluded');

eq(promoPrice(7.99), '$0.00', 'weekly 100%');

ok(isPaywallPromoLive(Date.parse('2026-11-30T15:00:00Z')), 'live Monday afternoon');
ok(isPaywallPromoLive(Date.parse('2026-12-05T04:00:00Z')), 'live Friday 11pm ET');
ok(isPaywallPromoLive(PAYWALL_PROMO.endMs), 'live at midnight');
ok(!isPaywallPromoLive(PAYWALL_PROMO.endMs + 1), 'dead after midnight');

const cyber = PROMO_CODES.CYBER;
eq(cyber.discount, 100, 'pricing catalog 100');
ok(cyber.flash, 'flash');
ok(cyber.expires.getTime() === PAYWALL_PROMO.endMs, 'catalog expiry matches');
ok(cyber.tiers.length === 1 && cyber.tiers[0] === 'scout', 'catalog is weekly');

const bf = PROMO_CODES.BF50;
ok(bf.expires.getTime() === Date.parse('2026-11-28T05:00:00Z'), 'BF50 stays on Saturday midnight');
ok(bf.expires.getTime() < Date.parse('2026-11-30T15:00:00Z'), 'BF50 already expired');

const thanks = PROMO_CODES.THANKSGIVING;
ok(thanks.expires.getTime() === Date.parse('2026-11-27T05:00:00Z'), 'Thanksgiving stays on Thursday midnight');
ok(thanks.expires.getTime() < Date.parse('2026-11-27T15:00:00Z'), 'Thanksgiving already expired Friday afternoon');

const fall = PROMO_CODES.FALL50;
ok(fall.expires.getTime() === Date.parse('2026-11-04T05:00:00Z'), 'FALL50 stays on its old end');

const nhl = PROMO_CODES.NHL40;
ok(nhl.expires.getTime() < Date.parse('2026-10-20T00:00:00Z'), 'NHL40 already expired');

const week = formatPromoCountdown(7 * 86400000);
eq(week.days, 7, '7-day remaining formats as 7 days');
eq(week.hours, 0, 'even days');
ok(week.remaining > 0, 'remaining positive');

const gone = formatPromoCountdown(-5);
eq(gone.remaining, 0, 'negative remaining clamps to 0');
eq(gone.days, 0, 'zero days after expiry');

const endLiteral = "Date.parse('2026-12-05T05:00:00Z')";
const checkout = fs.readFileSync(new URL('../functions/src/createCheckoutSession.js', import.meta.url), 'utf8');
ok(checkout.includes(endLiteral), 'checkout function uses the same end');
ok(checkout.includes("code: 'CYBER'"), 'checkout applies CYBER');
ok(checkout.includes("new Set(['scout'])"), 'checkout is weekly only');

console.log(`OK — ${n} assertions`);
