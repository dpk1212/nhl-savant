/**
 * Switching off the old address's lock alerts once they are on here
 * (src/lib/oldPushRetire.js).
 */
import assert from 'node:assert/strict';
import { PUSH_MOVE_FLAG, clearPushMoveNotice, noteOldPush } from '../src/lib/pushMoveNotice.js';
import {
  OLD_PUSH_FLAG,
  RETIRE_PAGE,
  beginOldPushRetire,
  consumeRetireReturn,
  readOldPushFlag,
  retireOldPushWhenReady,
  retireUrl,
  shouldRetireOldPush,
} from '../src/lib/oldPushRetire.js';

function storage(initial = {}, { readOnly = false } = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { if (readOnly) throw new Error('full'); data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
  };
}
const broken = {
  getItem() { throw new Error('blocked'); },
  setItem() { throw new Error('blocked'); },
  removeItem() { throw new Error('blocked'); },
};
const dump = (s) => Object.fromEntries(s.data);

function fakeLocation(href) {
  const u = new URL(href);
  const loc = {
    hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash,
    assigned: [],
    assign(to) { loc.assigned.push(to); },
  };
  return loc;
}

const ON = { optedIn: true, permission: true, subscriptionId: 'sub-1' };
const NEW = 'https://sharpflowhq.com/#/account';

// ── Remembering that the old address had alerts on ──────────────────────
{
  const s = storage({ [PUSH_MOVE_FLAG]: '1' });
  noteOldPush(s);
  assert.equal(readOldPushFlag(s), '1');

  // Clearing the notice keeps the fact, whichever runs first.
  const t = storage({ [PUSH_MOVE_FLAG]: '1' });
  clearPushMoveNotice(t);
  assert.deepEqual(dump(t), { [OLD_PUSH_FLAG]: '1' });

  // Never flagged by the forward: nothing to remember.
  const none = storage();
  noteOldPush(none);
  clearPushMoveNotice(none);
  assert.deepEqual(dump(none), {});

  // A later pass through the old address must not restart a finished trip.
  for (const state of ['going', 'done']) {
    const again = storage({ [PUSH_MOVE_FLAG]: '1', [OLD_PUSH_FLAG]: state });
    noteOldPush(again);
    clearPushMoveNotice(again);
    assert.deepEqual(dump(again), { [OLD_PUSH_FLAG]: state });
  }

  assert.doesNotThrow(() => noteOldPush(broken));
  assert.equal(readOldPushFlag(broken), null);
}

// ── When to go ───────────────────────────────────────────────────────────
{
  const base = { flag: '1', status: ON, hostname: 'sharpflowhq.com', ios: false };
  assert.equal(shouldRetireOldPush(base), true);
  assert.equal(shouldRetireOldPush({ ...base, hostname: 'www.sharpflowhq.com' }), true);

  // Only for a browser that had alerts on at the old address, and only once.
  for (const flag of [null, undefined, '', 'going', 'done', 'true']) {
    assert.equal(shouldRetireOldPush({ ...base, flag }), false, `flag ${flag}`);
  }
  // Never before alerts are really on here. Otherwise the member could end up with none.
  assert.equal(shouldRetireOldPush({ ...base, status: null }), false);
  assert.equal(shouldRetireOldPush({ ...base, status: { ...ON, optedIn: false } }), false);
  assert.equal(shouldRetireOldPush({ ...base, status: { ...ON, permission: 'default' } }), false);
  assert.equal(shouldRetireOldPush({ ...base, status: { ...ON, permission: false } }), false);
  assert.equal(shouldRetireOldPush({ ...base, status: { ...ON, subscriptionId: null } }), false);
  // Only on the live site. The old address, localhost and previews stay put.
  for (const hostname of ['nhlsavant.com', 'www.nhlsavant.com', 'localhost', 'evil-sharpflowhq.com', '', undefined]) {
    assert.equal(shouldRetireOldPush({ ...base, hostname }), false, `host ${hostname}`);
  }
  // iPhone alerts live in the Home Screen app. The trip cannot reach them.
  assert.equal(shouldRetireOldPush({ ...base, ios: true }), false);
}

// ── Where it goes ────────────────────────────────────────────────────────
{
  assert.equal(RETIRE_PAGE, 'https://nhlsavant.com/retire-push.html');
  assert.equal(retireUrl('#/account'), `${RETIRE_PAGE}#/account`);
  assert.equal(retireUrl('#/sharps'), `${RETIRE_PAGE}#/sharps`);
  assert.equal(retireUrl('#/'), `${RETIRE_PAGE}#/`);
  for (const bad of ['', undefined, '#', '#x', '#//evil.com', '#/a?b=1', '#/<script>', `#/${'a'.repeat(81)}`]) {
    assert.equal(retireUrl(bad), `${RETIRE_PAGE}#/account`, `hash ${bad}`);
  }
}

// ── Leaving: marked first, never twice ───────────────────────────────────
{
  const s = storage({ [OLD_PUSH_FLAG]: '1' });
  const loc = fakeLocation(NEW);
  assert.equal(beginOldPushRetire({ location: loc, storage: s }), true);
  assert.equal(readOldPushFlag(s), 'going');
  assert.deepEqual(loc.assigned, [`${RETIRE_PAGE}#/account`]);

  // If the mark cannot be saved, stay. Otherwise every visit would leave again.
  const full = storage({ [OLD_PUSH_FLAG]: '1' }, { readOnly: true });
  const loc2 = fakeLocation(NEW);
  assert.equal(beginOldPushRetire({ location: loc2, storage: full }), false);
  assert.deepEqual(loc2.assigned, []);
  const loc3 = fakeLocation(NEW);
  assert.equal(beginOldPushRetire({ location: loc3, storage: broken }), false);
  assert.deepEqual(loc3.assigned, []);
}

// ── Coming back ──────────────────────────────────────────────────────────
{
  for (const code of ['1', '0', 'r', 't', 'e']) {
    const s = storage({ [OLD_PUSH_FLAG]: 'going' });
    const calls = [];
    const loc = fakeLocation(`https://sharpflowhq.com/?sfretired=${code}#/account`);
    const got = consumeRetireReturn({ location: loc, history: { replaceState: (_a, _b, to) => calls.push(to) }, storage: s });
    assert.equal(got, code);
    assert.equal(readOldPushFlag(s), 'done', `finished after ${code}`);
    assert.deepEqual(calls, ['/#/account'], 'address bar tidied');
  }

  // Other parts of the address are kept.
  const s = storage({ [OLD_PUSH_FLAG]: 'going' });
  const calls = [];
  consumeRetireReturn({
    location: fakeLocation('https://sharpflowhq.com/?utm_source=x&sfretired=1&checkout=success#/sharps'),
    history: { replaceState: (_a, _b, to) => calls.push(to) },
    storage: s,
  });
  assert.deepEqual(calls, ['/?utm_source=x&checkout=success#/sharps']);

  // Not a return: nothing changes.
  const idle = storage({ [OLD_PUSH_FLAG]: '1' });
  const idleCalls = [];
  assert.equal(consumeRetireReturn({
    location: fakeLocation('https://sharpflowhq.com/?notsfretired=1#/account'),
    history: { replaceState: (_a, _b, to) => idleCalls.push(to) },
    storage: idle,
  }), null);
  assert.equal(readOldPushFlag(idle), '1');
  assert.deepEqual(idleCalls, []);

  // A blocked address bar still marks it finished.
  const blocked = storage({ [OLD_PUSH_FLAG]: 'going' });
  assert.equal(consumeRetireReturn({
    location: fakeLocation('https://sharpflowhq.com/?sfretired=1#/account'),
    history: { replaceState() { throw new Error('blocked'); } },
    storage: blocked,
  }), '1');
  assert.equal(readOldPushFlag(blocked), 'done');
}

// ── The whole check ──────────────────────────────────────────────────────
{
  const noWait = async () => {};

  // Alerts on here and the old ones still there: go, once.
  const s = storage({ [OLD_PUSH_FLAG]: '1' });
  const loc = fakeLocation(NEW);
  let asked = 0;
  const went = await retireOldPushWhenReady({ getStatus: async () => { asked += 1; return ON; }, storage: s, location: loc, wait: noWait });
  assert.equal(went, true);
  assert.equal(asked, 1);
  assert.deepEqual(loc.assigned, [`${RETIRE_PAGE}#/account`]);
  // A second check on the same visit does nothing.
  assert.equal(await retireOldPushWhenReady({ getStatus: async () => ON, storage: s, location: loc, wait: noWait }), false);
  assert.equal(loc.assigned.length, 1);

  // Everyone else: OneSignal is not even asked.
  for (const flags of [{}, { [OLD_PUSH_FLAG]: 'done' }, { [OLD_PUSH_FLAG]: 'going' }]) {
    const other = storage(flags);
    const l = fakeLocation(NEW);
    let calls = 0;
    assert.equal(await retireOldPushWhenReady({ getStatus: async () => { calls += 1; return ON; }, storage: other, location: l, tries: 3, wait: noWait }), false);
    assert.equal(calls, 0);
    assert.deepEqual(l.assigned, []);
  }

  // Just tapped Enable: the subscription shows up on the third look.
  const late = storage({ [OLD_PUSH_FLAG]: '1' });
  const lateLoc = fakeLocation(NEW);
  const answers = [{ ...ON, subscriptionId: null }, { ...ON, optedIn: false }, ON];
  const waits = [];
  assert.equal(await retireOldPushWhenReady({
    getStatus: async () => answers.shift(),
    storage: late, location: lateLoc, tries: 8, delayMs: 1000, initialDelayMs: 1500,
    wait: async (ms) => { waits.push(ms); },
  }), true);
  assert.deepEqual(waits, [1500, 1000, 1000]);
  assert.equal(lateLoc.assigned.length, 1);

  // Alerts never come on: stay, and keep the flag for the next visit.
  const never = storage({ [OLD_PUSH_FLAG]: '1' });
  const neverLoc = fakeLocation(NEW);
  assert.equal(await retireOldPushWhenReady({
    getStatus: async () => ({ optedIn: false, permission: 'default', subscriptionId: null }),
    storage: never, location: neverLoc, tries: 3, wait: noWait,
  }), false);
  assert.deepEqual(neverLoc.assigned, []);
  assert.equal(readOldPushFlag(never), '1');

  // OneSignal failing to answer is not a reason to leave.
  const err = storage({ [OLD_PUSH_FLAG]: '1' });
  const errLoc = fakeLocation(NEW);
  assert.equal(await retireOldPushWhenReady({
    getStatus: async () => { throw new Error('sdk blocked'); },
    storage: err, location: errLoc, tries: 2, wait: noWait,
  }), false);
  assert.deepEqual(errLoc.assigned, []);

  // iPhone and the wrong address stay put.
  const ios = storage({ [OLD_PUSH_FLAG]: '1' });
  const iosLoc = fakeLocation(NEW);
  assert.equal(await retireOldPushWhenReady({ getStatus: async () => ON, storage: ios, location: iosLoc, ios: true, wait: noWait }), false);
  assert.deepEqual(iosLoc.assigned, []);
  const local = storage({ [OLD_PUSH_FLAG]: '1' });
  const localLoc = fakeLocation('http://localhost:5173/#/account');
  assert.equal(await retireOldPushWhenReady({ getStatus: async () => ON, storage: local, location: localLoc, wait: noWait }), false);
  assert.deepEqual(localLoc.assigned, []);
}

console.log('oldPushRetire ok');
