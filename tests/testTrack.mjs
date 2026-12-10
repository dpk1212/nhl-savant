/**
 * Referral capture + GA client id helpers (src/lib/trackRef.js).
 * Usage: node tests/testTrack.mjs
 */
import assert from 'node:assert/strict';
import {
  REF_MAX,
  refFromHref,
  prepareReferralCapture,
  storedRef,
  gaClientId,
} from '../src/lib/trackRef.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.equal(a, b, m); n++; };

eq(REF_MAX, 40, 'REF_MAX covers long SEO refs');

eq(refFromHref('https://sharpflowhq.com/?ref=abc'), 'abc', 'short ref');
eq(refFromHref('https://sharpflowhq.com/?ref=seo_college-basketball'), 'seo_college-basketball', '22-char seo ref');
eq(
  refFromHref('https://sharpflowhq.com/?ref=seo_nav_college-basketball_'),
  'seo_nav_college-basketball_',
  '27-char seo_nav ref',
);
eq(
  refFromHref('https://sharpflowhq.com/?ref=seo_nav_college-football_'),
  'seo_nav_college-football_',
  '25-char seo_nav football',
);
eq(refFromHref('https://sharpflowhq.com/#/?ref=signal-badger-12'), 'signal-badger-12', 'hash query ref');
eq(refFromHref('https://sharpflowhq.com/?ref=ab'), null, 'too short');
eq(refFromHref('https://sharpflowhq.com/?ref=Bad_Ref!'), 'bad_ref', 'stops at invalid trailing char');
eq(refFromHref('https://sharpflowhq.com/?ref=no spaces'), null, 'spaces invalid');
eq(refFromHref('https://sharpflowhq.com/'), null, 'missing');

const mem = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
  };
};

const local = mem();
const session = mem();
const first = prepareReferralCapture('https://x.com/?ref=seo_nav_college-basketball_', {
  now: 1_000,
  localStore: local,
  sessionStore: session,
});
eq(first.ref, 'seo_nav_college-basketball_', 'prep ref');
ok(first.fire, 'first visit fires');
eq(storedRef(1_000, local), 'seo_nav_college-basketball_', 'stored');

const reload = prepareReferralCapture('https://x.com/?ref=seo_nav_college-basketball_', {
  now: 2_000,
  localStore: local,
  sessionStore: session,
});
ok(!reload.fire, 'same-session reload does not refire');
eq(reload.stored, 'seo_nav_college-basketball_', 'keeps first touch');

eq(gaClientId(''), null, 'empty cookie');
eq(gaClientId('_ga=GA1.1.1234567890.1700000000'), '1234567890.1700000000', 'parses _ga');
eq(gaClientId('foo=1; _ga=GA1.2.99.88; bar=2'), '99.88', 'parses amid other cookies');

console.log(`testTrack: ${n} assertions ok`);
