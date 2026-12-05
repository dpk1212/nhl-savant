import assert from 'node:assert/strict';
import {
  PUSH_MOVE_FLAG,
  clearPushMoveNotice,
  isIosDevice,
  pushIsOnHere,
  pushMoveNoticePending,
  shouldShowPushMoveNotice,
} from '../src/lib/pushMoveNotice.js';

function storage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    removeItem: (k) => { data.delete(k); },
  };
}
const broken = { getItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };

// Only visitors the forward flagged.
assert.equal(pushMoveNoticePending(storage()), false);
assert.equal(pushMoveNoticePending(storage({ [PUSH_MOVE_FLAG]: '1' })), true);
assert.equal(pushMoveNoticePending(storage({ [PUSH_MOVE_FLAG]: 'true' })), false);
assert.equal(pushMoveNoticePending(broken), false, 'blocked storage never throws');

const s = storage({ [PUSH_MOVE_FLAG]: '1', other: 'x' });
clearPushMoveNotice(s);
assert.deepEqual(Object.fromEntries(s.data), { other: 'x' });
assert.doesNotThrow(() => clearPushMoveNotice(broken));

// "On here" needs both the browser permission and the OneSignal opt-in.
assert.equal(pushIsOnHere(null), false);
assert.equal(pushIsOnHere({ optedIn: true, permission: true }), true);
assert.equal(pushIsOnHere({ optedIn: true, permission: 'default' }), false);
assert.equal(pushIsOnHere({ optedIn: false, permission: true }), false);
assert.equal(pushIsOnHere({ optedIn: true, permission: false }), false);

const on = { optedIn: true, permission: true };
const off = { optedIn: false, permission: 'default' };
assert.equal(shouldShowPushMoveNotice({ pending: false, status: off, pathname: '/' }), false, 'not flagged: never');
assert.equal(shouldShowPushMoveNotice({ pending: true, status: null, pathname: '/' }), true, 'flagged, status not known yet');
assert.equal(shouldShowPushMoveNotice({ pending: true, status: off, pathname: '/sharps' }), true);
assert.equal(shouldShowPushMoveNotice({ pending: true, status: on, pathname: '/' }), false, 'alerts already on here');
assert.equal(shouldShowPushMoveNotice({ pending: true, status: off, pathname: '/account' }), false, 'Account has the Enable card');
assert.equal(shouldShowPushMoveNotice({ pending: true, status: off, pathname: undefined }), true);

assert.equal(isIosDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)' }), true);
assert.equal(isIosDevice({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 }), true, 'iPad in desktop mode');
assert.equal(isIosDevice({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 }), false);
assert.equal(isIosDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 15)' }), false);

console.log('pushMoveNotice ok');
