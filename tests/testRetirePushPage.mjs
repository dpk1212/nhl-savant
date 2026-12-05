/**
 * public/retire-push.html, run exactly as shipped.
 *
 * The page lives on nhlsavant.com and switches off that browser's old
 * lock-alert subscription when sharpflowhq.com sends the browser there.
 * This pulls the inline script out of the file and runs it against a fake
 * browser.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync('public/retire-push.html', 'utf8');
const m = /<script id="retire-push">([\s\S]*?)<\/script>/.exec(html);
assert.ok(m, 'retire-push.html has the script');
const SCRIPT = m[1];

// Nothing else may load here: no app, no OneSignal, no analytics.
assert.equal((html.match(/<script/g) || []).length, 1, 'one script on the page');
assert.ok(!/src=/.test(html), 'no external files');
assert.ok(!/onesignal/i.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'OneSignal is not loaded');
assert.ok(/name="robots" content="noindex"/.test(html), 'kept out of search');
assert.ok(/<noscript><a href="https:\/\/sharpflowhq\.com\/">/.test(html), 'a way on without scripts');

const settle = () => new Promise((resolve) => setImmediate(resolve));

function registration({ subscribed = true, unsubscribe, unregister, noPushManager = false, log }) {
  const reg = {
    unregister: unregister || (async () => { log.push('unregister'); return true; }),
  };
  if (!noPushManager) {
    reg.pushManager = {
      getSubscription: async () => (subscribed
        ? { unsubscribe: unsubscribe || (async () => { log.push('unsubscribe'); return true; }) }
        : null),
    };
  }
  return reg;
}

function load(href, { referrer = 'https://sharpflowhq.com/', regs, noServiceWorker = false, getRegistrations } = {}) {
  const u = new URL(href);
  const out = { replaced: [], timers: [], log: [], asked: 0 };
  const serviceWorker = {
    getRegistrations: getRegistrations || (async () => { out.asked += 1; return regs ? regs(out.log) : []; }),
  };
  const window = {
    location: {
      hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash,
      replace(to) { out.replaced.push(to); },
    },
    navigator: noServiceWorker ? {} : { serviceWorker },
    setTimeout(fn, ms) { out.timers.push({ fn, ms }); },
  };
  const ctx = vm.createContext({ window, document: { referrer }, URL, Promise, String });
  vm.runInContext(SCRIPT, ctx);
  return out;
}

const OLD = 'https://nhlsavant.com/retire-push.html';
const BACK = 'https://sharpflowhq.com/?sfretired=';

// ── The normal trip: old subscription off, worker removed, straight back ─
{
  const r = load(`${OLD}#/account`, { regs: (log) => [registration({ log })] });
  await settle();
  assert.deepEqual(r.log, ['unsubscribe', 'unregister']);
  assert.deepEqual(r.replaced, [`${BACK}1#/account`]);
  // The give-up timer fires later: still only one way out.
  assert.equal(r.timers.length, 1);
  assert.equal(r.timers[0].ms, 4000);
  r.timers[0].fn();
  assert.equal(r.replaced.length, 1, 'never leaves twice');
}

// www on the old address, and the member's page is kept for the way back.
{
  const r = load('https://www.nhlsavant.com/retire-push.html#/sharps', {
    referrer: 'https://www.sharpflowhq.com/',
    regs: (log) => [registration({ log })],
  });
  await settle();
  assert.deepEqual(r.replaced, [`${BACK}1#/sharps`]);
}

// ── Nothing to switch off ────────────────────────────────────────────────
{
  const none = load(`${OLD}#/account`, { regs: () => [] });
  await settle();
  assert.deepEqual(none.replaced, [`${BACK}0#/account`]);

  const notSubscribed = load(`${OLD}#/account`, { regs: (log) => [registration({ subscribed: false, log })] });
  await settle();
  assert.deepEqual(notSubscribed.log, ['unregister']);
  assert.deepEqual(notSubscribed.replaced, [`${BACK}0#/account`]);

  const noPush = load(`${OLD}#/account`, { regs: (log) => [registration({ noPushManager: true, log })] });
  await settle();
  assert.deepEqual(noPush.replaced, [`${BACK}0#/account`]);

  const noSw = load(`${OLD}#/account`, { noServiceWorker: true });
  await settle();
  assert.deepEqual(noSw.replaced, [`${BACK}0#/account`]);
  assert.equal(noSw.timers.length, 0);
}

// Two workers, one subscribed: both handled, reported as switched off.
{
  const r = load(`${OLD}#/account`, {
    regs: (log) => [registration({ subscribed: false, log }), registration({ log })],
  });
  await settle();
  assert.deepEqual(r.log.sort(), ['unregister', 'unregister', 'unsubscribe']);
  assert.deepEqual(r.replaced, [`${BACK}1#/account`]);
}

// ── Only when our own site sent the browser ──────────────────────────────
for (const referrer of ['', 'https://evil.example/', 'https://sharpflowhq.com.evil.example/', 'https://nhlsavant.com/', 'not a url']) {
  const r = load(`${OLD}#/account`, { referrer, regs: (log) => [registration({ log })] });
  await settle();
  assert.equal(r.asked, 0, `push untouched for referrer "${referrer}"`);
  assert.deepEqual(r.log, []);
  assert.deepEqual(r.replaced, [`${BACK}r#/account`]);
}

// ── The copy on the new address must never touch push there ──────────────
for (const host of ['sharpflowhq.com', 'www.sharpflowhq.com', 'localhost', 'dpk1212.github.io']) {
  const r = load(`https://${host}/retire-push.html#/account`, {
    referrer: 'https://sharpflowhq.com/',
    regs: (log) => [registration({ log })],
  });
  await settle();
  assert.equal(r.asked, 0, `push untouched on ${host}`);
  assert.deepEqual(r.replaced, ['https://sharpflowhq.com/'], 'goes home with no result');
}

// ── Never strands the member ─────────────────────────────────────────────
{
  // The browser refuses to list workers.
  const refused = load(`${OLD}#/account`, { getRegistrations: async () => { throw new Error('denied'); } });
  await settle();
  assert.deepEqual(refused.replaced, [`${BACK}e#/account`]);

  // It throws outright.
  const threw = load(`${OLD}#/account`, { getRegistrations: () => { throw new Error('boom'); } });
  await settle();
  assert.deepEqual(threw.replaced, [`${BACK}e#/account`]);

  // Switching off fails.
  const failed = load(`${OLD}#/account`, {
    regs: (log) => [registration({ log, unsubscribe: async () => { throw new Error('no'); } })],
  });
  await settle();
  assert.deepEqual(failed.replaced, [`${BACK}e#/account`]);

  // The browser says it did not switch it off.
  const refusedOff = load(`${OLD}#/account`, {
    regs: (log) => [registration({ log, unsubscribe: async () => false })],
  });
  await settle();
  assert.deepEqual(refusedOff.replaced, [`${BACK}0#/account`]);

  // Removing the worker fails after the subscription is off: still counts.
  const keptWorker = load(`${OLD}#/account`, {
    regs: (log) => [registration({ log, unregister: async () => { throw new Error('busy'); } })],
  });
  await settle();
  assert.deepEqual(keptWorker.log, ['unsubscribe']);
  assert.deepEqual(keptWorker.replaced, [`${BACK}1#/account`]);

  // Nothing ever answers: the timer sends the member back.
  const hung = load(`${OLD}#/account`, { getRegistrations: () => new Promise(() => {}) });
  await settle();
  assert.deepEqual(hung.replaced, []);
  hung.timers[0].fn();
  assert.deepEqual(hung.replaced, [`${BACK}t#/account`]);
}

// ── The way back is always our own site ──────────────────────────────────
for (const hash of ['', '#', '#//evil.example', '#/a?sfretired=9', '#/<script>', `#/${'a'.repeat(81)}`, '#javascript:alert(1)']) {
  const r = load(`${OLD}${hash}`, { regs: (log) => [registration({ log })] });
  await settle();
  assert.deepEqual(r.replaced, [`${BACK}1#/account`], `hash "${hash}"`);
}

console.log('retirePushPage ok');
