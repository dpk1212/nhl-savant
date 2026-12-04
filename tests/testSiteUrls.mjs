import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { SITE_ORIGIN, safeReturnUrl } = require('../functions/src/siteUrls.js');

const FB = `${SITE_ORIGIN}/?checkout=success`;
const ok = (u) => assert.equal(safeReturnUrl(u, FB), u, `kept: ${u}`);
const no = (u) => assert.equal(safeReturnUrl(u, FB), FB, `refused: ${String(u)}`);

assert.equal(SITE_ORIGIN, 'https://sharpflowhq.com');

// What the site itself sends.
ok('https://sharpflowhq.com/?checkout=success');
ok('https://sharpflowhq.com/#/pricing');
ok('https://sharpflowhq.com/#/account');
ok('https://www.sharpflowhq.com/#/account');
// A checkout started on the old address just before the move.
ok('https://nhlsavant.com/?checkout=success');
ok('https://www.nhlsavant.com/#/pricing');
// Local development.
ok('http://localhost:5173/?checkout=success');
ok('http://127.0.0.1:5173/#/account');

// Missing or not a string: the fallback.
for (const v of [undefined, null, '', 0, {}, ['https://sharpflowhq.com/'], 'not a url', '/#/account']) no(v);

// Somebody else's address, however it is dressed up.
no('https://evil.example/?checkout=success');
no('https://sharpflowhq.com.evil.example/');
no('https://evil.example/sharpflowhq.com');
no('https://notsharpflowhq.com/');
no('https://sharpflowhq.co/');
no('https://sub.sharpflowhq.com/');
no('https://sharpflowhq.com@evil.example/');
no('https://user:pass@sharpflowhq.com/');
no('https://sharpflowhq.com:8443/');
no('http://sharpflowhq.com/');
no('http://nhlsavant.com/');
no('https://localhost/');
no('http://localhost.evil.example/');
no('javascript:alert(1)');
no('data:text/html,hi');
no('//evil.example/');
no('https://sharpflowhq.com/' + 'a'.repeat(2001));

// Odd but ours: normalised by the URL parser, still our host.
assert.equal(safeReturnUrl('https://SharpFlowHQ.com/#/account', FB), 'https://sharpflowhq.com/#/account');
assert.equal(safeReturnUrl('https://sharpflowhq.com:443/#/account', FB), 'https://sharpflowhq.com/#/account');
assert.equal(safeReturnUrl('https://sharpflowhq.com\\@evil.example/', FB).startsWith('https://sharpflowhq.com/'), true);

console.log('siteUrls ok');
