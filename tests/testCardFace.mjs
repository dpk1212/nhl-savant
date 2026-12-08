/**
 * New locked-card face: the preview switch, the strength bars and the lock
 * line. All three are display only.
 * Usage: node tests/testCardFace.mjs
 */
import assert from 'node:assert/strict';
import { faceFromHref, resolveFaceV2 } from '../src/lib/cardFace.js';
import { stakeLevel } from '../src/lib/stakeLevel.js';
import { lockClock, LOCK_LEAD_MS } from '../src/lib/lockClock.js';

// The switch is on unless this browser asked for the old card.
assert.equal(faceFromHref('https://sharpflowhq.com/#/sharp-flow'), null);
assert.equal(faceFromHref('https://sharpflowhq.com/?face=2#/sharp-flow'), '2');
assert.equal(faceFromHref('https://sharpflowhq.com/#/sharp-flow?face=2'), '2');
assert.equal(faceFromHref('https://sharpflowhq.com/?a=1&face=1#/x'), '1');
assert.equal(faceFromHref('https://sharpflowhq.com/?face=22'), null);
assert.equal(faceFromHref('https://sharpflowhq.com/?surface=2'), null);
assert.equal(resolveFaceV2('https://sharpflowhq.com/', null), true);
assert.equal(resolveFaceV2('https://sharpflowhq.com/', '2'), true);
assert.equal(resolveFaceV2('https://sharpflowhq.com/', '1'), false);
assert.equal(resolveFaceV2('https://sharpflowhq.com/?face=1', null), false);
assert.equal(resolveFaceV2('https://sharpflowhq.com/?face=1', '2'), false);
assert.equal(resolveFaceV2('https://sharpflowhq.com/?face=2', null), true);
assert.equal(resolveFaceV2('https://sharpflowhq.com/?face=2', '1'), true);

// Strength follows the stake.
assert.equal(stakeLevel(0), null);
assert.equal(stakeLevel(null), null);
assert.equal(stakeLevel(undefined), null);
assert.equal(stakeLevel(0.5).name, 'Solid');
assert.equal(stakeLevel(1).name, 'Solid');
assert.equal(stakeLevel(1.5).name, 'Strong');
assert.equal(stakeLevel(2).name, 'Strong');
assert.equal(stakeLevel(2.5).name, 'Strong');
assert.equal(stakeLevel(3).name, 'Very strong');
assert.equal(stakeLevel(3.5).name, 'Very strong');
assert.equal(stakeLevel(4).name, 'Max');
assert.equal(stakeLevel(5).name, 'Max');
assert.equal(stakeLevel(4).level, 4);
for (const [lo, hi] of [[1, 1.5], [2.5, 3], [3.5, 4]]) {
  assert.ok(stakeLevel(lo).level < stakeLevel(hi).level, `${lo}u ranks under ${hi}u`);
}

// The lock is 15 minutes before the start.
const start = Date.parse('2026-12-08T00:00:00Z');
const lockAt = start - LOCK_LEAD_MS;
assert.equal(lockClock(undefined, start), null);
assert.equal(lockClock(start, lockAt - 7 * 3600e3).state, 'open');
assert.equal(lockClock(start, lockAt - 7 * 3600e3).progress, 0);
assert.equal(lockClock(start, lockAt - 3 * 3600e3).progress, 0.5);
assert.equal(lockClock(start, lockAt - 61 * 60e3).state, 'open');
assert.equal(lockClock(start, lockAt - 60 * 60e3).state, 'soon');
assert.equal(lockClock(start, lockAt - 1000).state, 'soon');
assert.equal(lockClock(start, lockAt).state, 'locked');
assert.equal(lockClock(start, lockAt).progress, 1);
assert.equal(lockClock(start, start + 3600e3).state, 'locked');
assert.equal(lockClock(start, lockAt - 90 * 60e3).remMs, 90 * 60e3);

console.log('testCardFace: all passed');
