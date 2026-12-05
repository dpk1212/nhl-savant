/**
 * The address-move script in index.html, run exactly as shipped.
 *
 * It is inline so it runs before anything else loads, which means it cannot
 * be imported. This pulls the <script id="site-move"> text out of index.html
 * and runs it against a fake window.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync('index.html', 'utf8');
const m = /<script id="site-move">([\s\S]*?)<\/script>/.exec(html);
assert.ok(m, 'index.html has the site-move script');
const SCRIPT = m[1];

// It must be the first script on the page: before OneSignal and the bundle.
assert.ok(html.indexOf('<script id="site-move">') < html.indexOf('OneSignalSDK.page.js'), 'runs before OneSignal');
assert.ok(html.indexOf('<script id="site-move">') < html.indexOf('/src/main.jsx'), 'runs before the app');
assert.equal(html.indexOf('<script'), html.indexOf('<script id="site-move">'), 'is the first script tag');

function makeStorage(initial = {}, { broken = false } = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(k) { if (broken) throw new Error('blocked'); return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { if (broken) throw new Error('blocked'); data.set(k, String(v)); },
  };
}

function load(href, { storage = {}, referrer = '', push = 'default', brokenStorage = false, noNotification = false, writeThrows = false, replaceThrows = false } = {}) {
  const u = new URL(href);
  const calls = { replace: null, replaceState: null, writes: [], order: [] };
  const localStorage = makeStorage(storage, { broken: brokenStorage });
  const window = {
    location: {
      hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash,
      replace(to) { if (replaceThrows) throw new Error('blocked'); calls.replace = to; calls.order.push('replace'); },
    },
    localStorage,
    history: { replaceState(_s, _t, to) { calls.replaceState = to; } },
  };
  if (!noNotification) window.Notification = { permission: push };
  const document = {
    referrer,
    write(html) { if (writeThrows) throw new Error('not allowed'); calls.writes.push(html); calls.order.push('write'); },
  };
  const ctx = vm.createContext({ window, document, URL, JSON, encodeURIComponent, decodeURIComponent, String });
  vm.runInContext(SCRIPT, ctx);
  return { calls, store: Object.fromEntries(localStorage.data) };
}

function payloadOf(url) {
  const p = new URL(url).searchParams.get('sfmove');
  return p ? JSON.parse(p) : null;
}

const OLD = 'https://nhlsavant.com';
const NEW = 'https://sharpflowhq.com';

// ── old address: forwards, keeping path, query and #route ────────────────
{
  const { calls } = load(`${OLD}/#/account`);
  assert.equal(calls.replace, `${NEW}/#/account`, 'bare visit forwards with the route');
}
{
  const { calls } = load(`${OLD}/`);
  assert.equal(calls.replace, `${NEW}/`);
}
{
  const { calls } = load(`${OLD}/?checkout=success`);
  assert.equal(calls.replace, `${NEW}/?checkout=success`, 'Stripe return survives');
}
{
  const { calls } = load(`${OLD}/privacy.html`);
  assert.equal(calls.replace, `${NEW}/privacy.html`);
}
{
  const { calls } = load(`https://www.nhlsavant.com/?utm_source=x#/pricing`);
  assert.equal(calls.replace, `${NEW}/?utm_source=x#/pricing`, 'www forwards too');
}

// ── old address: hands over allow-listed settings only ───────────────────
{
  const { calls } = load(`${OLD}/?utm_source=x#/sharps`, {
    storage: {
      nhlsavant_free_picks_remaining: '1',
      nhlsavant_free_picks_used: '["g1","g2"]',
      nhl_savant_discount_spin: '{"pct":20}',
      sf_unit_display_scale: 'half',
      'firebase:authUser:abc': '{"secret":"token"}',
      'sf_my_sharps_v1:uid123': '{"members":[]}',
      nhl_starting_goalies: 'x'.repeat(50),
      nhlsavant_has_visited: 'x'.repeat(301),
    },
    push: 'granted',
  });
  const to = new URL(calls.replace);
  assert.equal(to.origin, NEW);
  assert.equal(to.hash, '#/sharps');
  assert.equal(to.searchParams.get('utm_source'), 'x', 'existing query kept');
  assert.deepEqual(payloadOf(calls.replace), {
    nhlsavant_free_picks_remaining: '1',
    nhlsavant_free_picks_used: '["g1","g2"]',
    nhl_savant_discount_spin: '{"pct":20}',
    sf_unit_display_scale: 'half',
    __push: '1',
  }, 'sign-in, My Sharps cache, caches and over-long values are not sent');
}
{
  const { calls } = load(`${OLD}/`, { push: 'denied', storage: { sf_view_v1: 'board' } });
  assert.deepEqual(payloadOf(calls.replace), { sf_view_v1: 'board' }, 'no push flag unless alerts were allowed');
}
{
  const { calls } = load(`${OLD}/#/x`, { noNotification: true });
  assert.equal(calls.replace, `${NEW}/#/x`, 'browser without notifications still forwards');
}

// ── old address: nothing can stop the forward ────────────────────────────
{
  const { calls } = load(`${OLD}/#/account`, { brokenStorage: true, push: 'granted' });
  const to = new URL(calls.replace);
  assert.equal(to.origin + to.pathname + to.hash, `${NEW}/#/account`, 'blocked storage still forwards');
  assert.deepEqual(payloadOf(calls.replace), { __push: '1' });
}
{
  const big = {};
  for (const k of ['nhlsavant_free_picks_used', 'nhl_savant_daily_spins', 'nhl_savant_discount_spin',
    'nhl_savant_spins_left', 'nhl_savant_spins_reset', 'sf_view_v1', 'sf-locked-filter-v1',
    'nhl-savant-welcome', 'nhl_savant_splash_date', 'nhl_savant_disclaimer_date', 'nhl_savant_first_visit']) {
    big[k] = '"'.repeat(300); // each quote is 3 chars once encoded
  }
  const { calls } = load(`${OLD}/?a=1#/x`, { storage: big });
  assert.equal(calls.replace, `${NEW}/?a=1#/x`, 'over-size hand-over is dropped, forward still happens');
}
{
  // A forwarded link pasted back onto the old address does not double up.
  const { calls } = load(`${OLD}/?sfmove=%7B%22sf_view_v1%22%3A%22old%22%7D&a=1`, { storage: { sf_view_v1: 'new' } });
  const to = new URL(calls.replace);
  assert.equal(to.searchParams.getAll('sfmove').length, 1);
  assert.deepEqual(payloadOf(calls.replace), { sf_view_v1: 'new' });
  assert.equal(to.searchParams.get('a'), '1');
}

// ── old address: ?nomove=1 stays put ─────────────────────────────────────
for (const q of ['?nomove=1', '?a=1&nomove=1', '?nomove=1&a=1']) {
  const { calls } = load(`${OLD}/${q}#/account`);
  assert.equal(calls.replace, null, `${q} stays on the old address`);
  assert.equal(calls.replaceState, null);
}
{
  const { calls } = load(`${OLD}/?nomove=10`);
  assert.ok(calls.replace, 'only the exact flag stays');
}

// ── new address: takes the hand-over once, where nothing is set ──────────
const handed = encodeURIComponent(JSON.stringify({
  nhlsavant_free_picks_remaining: '0',
  sf_unit_display_scale: 'half',
  sf_view_v1: 'board',
  __push: '1',
  'firebase:authUser:abc': 'evil',
  sf_move_push: 'evil',
  nhl_savant_spins_left: 5,
  nhl_savant_discount_spin: 'x'.repeat(301),
}));
{
  const { calls, store } = load(`${NEW}/?utm_source=x&sfmove=${handed}#/sharps`, {
    referrer: 'https://nhlsavant.com/',
    storage: { sf_view_v1: 'already-chosen-here' },
  });
  assert.equal(calls.replace, null, 'the new address never forwards');
  assert.deepEqual(store, {
    sf_view_v1: 'already-chosen-here',
    nhlsavant_free_picks_remaining: '0',
    sf_unit_display_scale: 'half',
    sf_move_push: '1',
  }, 'allow-listed strings only, nothing overwritten');
  assert.equal(calls.replaceState, '/?utm_source=x#/sharps', 'hand-over removed from the address bar');
}
{
  const { calls, store } = load(`${NEW}/?sfmove=${handed}`, { referrer: 'https://www.nhlsavant.com/' });
  assert.equal(store.nhlsavant_free_picks_remaining, '0');
  assert.equal(calls.replaceState, '/');
}

// ── new address: a link from anywhere else is ignored ────────────────────
for (const referrer of ['', 'https://evil.example/', 'https://nhlsavant.com.evil.example/', 'not a url', 'https://sharpflowhq.com/']) {
  const { calls, store } = load(`${NEW}/?sfmove=${handed}#/x`, { referrer });
  assert.deepEqual(store, {}, `nothing taken with referrer "${referrer}"`);
  assert.equal(calls.replaceState, '/#/x', 'still cleaned from the address bar');
}

// ── new address: bad hand-over never breaks the page ─────────────────────
for (const bad of ['%7Bnot-json', '%', 'null', '%5B1%2C2%5D', '']) {
  const { calls, store } = load(`${NEW}/?sfmove=${bad}&a=1`, { referrer: 'https://nhlsavant.com/' });
  assert.deepEqual(store, {}, `bad payload "${bad}" ignored`);
  assert.equal(calls.replaceState, '/?a=1');
}
{
  const { calls } = load(`${NEW}/?sfmove=${handed}`, { referrer: 'https://nhlsavant.com/', brokenStorage: true });
  assert.equal(calls.replaceState, '/', 'blocked storage: page still loads clean');
}

// ── new address and everywhere else: a normal visit does nothing ─────────
for (const href of [`${NEW}/`, `${NEW}/?checkout=success#/account`, 'https://www.sharpflowhq.com/', 'http://localhost:5173/#/sharps', 'https://nhl-savant.web.app/', 'https://nhlsavant.com.evil.example/']) {
  const { calls, store } = load(href, { storage: {}, referrer: 'https://nhlsavant.com/' });
  assert.equal(calls.replace, null, `${href} does not forward`);
  assert.equal(calls.replaceState, null, `${href} is left alone`);
  assert.deepEqual(store, {});
}

// ── round trip: old → new ────────────────────────────────────────────────
{
  const start = {
    nhlsavant_free_picks_remaining: '2',
    nhlsavant_free_picks_used: '["2026-12-04_NYR_BOS"]',
    nhl_savant_daily_spins: '{"date":"2026-12-04","count":1}',
    nhl_savant_disclaimer_acknowledged: 'true',
    'nhlSavant.lockAlertMode': 'edge11',
    'sf-locked-filter-v1': '{"sport":"NHL","tier":"all"}',
  };
  const out = load(`${OLD}/?ref=a%20b#/account`, { storage: start, push: 'granted' });
  const arrived = load(out.calls.replace, { referrer: 'https://nhlsavant.com/' });
  assert.deepEqual(arrived.store, { ...start, sf_move_push: '1' });
  assert.equal(arrived.calls.replaceState, '/?ref=a%20b#/account');
}

// ── After the forward: nothing else on the old page may run ──────────────
const BLOCK = `<meta http-equiv="Content-Security-Policy" content="script-src 'none'">`;
{
  const { calls } = load(`${OLD}/?utm_source=x#/account`);
  assert.deepEqual(calls.writes, [BLOCK], 'later scripts are switched off, once');
  assert.deepEqual(calls.order, ['replace', 'write'], 'only after the forward was accepted');
}
{
  const { calls } = load(`${OLD}/?nomove=1`);
  assert.equal(calls.replace, null);
  assert.deepEqual(calls.writes, [], '?nomove=1 leaves the old page working');
}
{
  const { calls } = load(`${OLD}/#/x`, { replaceThrows: true });
  assert.deepEqual(calls.writes, [], 'forward refused: the old page is left working');
}
{
  const { calls } = load(`${OLD}/#/x`, { writeThrows: true });
  assert.equal(calls.replace, `${NEW}/#/x`, 'a browser that refuses the switch-off still forwards');
}
for (const href of [`${NEW}/#/account`, `${NEW}/?sfmove=%7B%7D`, 'http://localhost:5173/', 'https://nhl-savant.web.app/', 'https://nhlsavant.com.evil.example/']) {
  const { calls } = load(href, { referrer: `${OLD}/` });
  assert.deepEqual(calls.writes, [], `never on ${href}`);
}

// ── Logged-out visitor id (My Picks is saved under it) ───────────────────
const ANON = 'anon_1764871200000_k3j9x2a';
{
  const { calls } = load(`${OLD}/#/my-picks`, { storage: { nhl_savant_user_id: ANON } });
  assert.deepEqual(payloadOf(calls.replace), { nhl_savant_user_id: ANON }, 'handed over');
}
for (const bad of ['', 'admin', 'anon_abc_def', 'anon_1764871200000_<script>', `${ANON}/../x`, 'anon_1764871200000_ABC', ` ${ANON}`]) {
  const { calls } = load(`${OLD}/`, { storage: { nhl_savant_user_id: bad } });
  assert.equal(new URL(calls.replace).searchParams.has('sfmove'), false, `not handed over: ${JSON.stringify(bad)}`);
  const got = load(`${NEW}/?sfmove=${encodeURIComponent(JSON.stringify({ nhl_savant_user_id: bad }))}`, { referrer: `${OLD}/` });
  assert.equal('nhl_savant_user_id' in got.store, false, `not accepted: ${JSON.stringify(bad)}`);
}
{
  const link = `${NEW}/?sfmove=${encodeURIComponent(JSON.stringify({ nhl_savant_user_id: ANON }))}#/my-picks`;
  const fresh = load(link, { referrer: `${OLD}/` });
  assert.equal(fresh.store.nhl_savant_user_id, ANON, 'accepted on first arrival');
  assert.equal(fresh.calls.replaceState, '/#/my-picks', 'and gone from the address bar');
  const existing = load(link, { referrer: `${OLD}/`, storage: { nhl_savant_user_id: 'anon_1764879999999_zzzzzzz' } });
  assert.equal(existing.store.nhl_savant_user_id, 'anon_1764879999999_zzzzzzz', 'an id already on the new address is kept');
  for (const referrer of ['', 'https://evil.example/', `${NEW}/`]) {
    const forged = load(link, { referrer });
    assert.equal('nhl_savant_user_id' in forged.store, false, `a link from ${referrer || 'nowhere'} cannot plant an id`);
  }
}
{
  // The id the site generates today always passes the shape check.
  for (let i = 0; i < 2000; i++) {
    const id = `anon_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const { calls } = load(`${OLD}/`, { storage: { nhl_savant_user_id: id } });
    assert.equal(payloadOf(calls.replace).nhl_savant_user_id, id);
  }
}

console.log('siteMove ok');
