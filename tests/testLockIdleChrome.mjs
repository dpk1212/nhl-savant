/**
 * Phone chrome that steps aside after scrolling stops: when it may go.
 * Usage: node tests/testLockIdleChrome.mjs
 */
import assert from 'node:assert/strict';
import { idleChromeState, LOCK_IDLE_MIN_Y, LOCK_IDLE_MS, LOCK_NAV_PX } from '../src/lib/lockIdleChrome.js';

// A few seconds, not a blink.
assert.ok(LOCK_IDLE_MS >= 2000 && LOCK_IDLE_MS <= 4000);

// At the top of the page the bars stay.
assert.equal(idleChromeState({ y: 0 }), null);
assert.equal(idleChromeState({ y: LOCK_IDLE_MIN_Y }), null);
assert.equal(idleChromeState({}), null);

// Down the page: the top bar and the menu go.
assert.equal(idleChromeState({ y: 200 }), 'bars');
// The strip under the top bar goes with them only once it is pinned.
assert.equal(idleChromeState({ y: 200, stripTop: 260 }), 'bars');
assert.equal(idleChromeState({ y: 900, stripTop: LOCK_NAV_PX }), 'full');
assert.equal(idleChromeState({ y: 900, stripTop: LOCK_NAV_PX + 0.5 }), 'full');
assert.equal(idleChromeState({ y: 900, stripTop: LOCK_NAV_PX + 2 }), 'bars');

// An open sheet or a focused bar keeps them.
assert.equal(idleChromeState({ y: 900, stripTop: 48, sheetOpen: true }), null);
assert.equal(idleChromeState({ y: 900, stripTop: 48, barFocused: true }), null);

console.log('testLockIdleChrome: all passed');
