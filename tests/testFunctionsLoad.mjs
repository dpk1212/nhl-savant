/**
 * Does every function still start?
 *
 * Every Cloud Function loads functions/src/index.js, and so every file in it.
 * A file that throws while loading stops a function from starting at all.
 * That is what happened to ladderNightly on its first deploy (Dec 15, 2026):
 * a brand-new 2nd-gen function has no Stripe key in its environment, and the
 * old fallback, functions.config(), throws on 2nd gen. The deploy tool's own
 * dry run cannot see this, because it loads the code as 1st gen.
 *
 * Part 1 checks the fallback on its own, with stand-ins (no packages needed).
 * Part 2 loads the real index.js the way each kind of function does. It needs
 * the functions packages (functions/node_modules, or NODE_PATH pointing at a
 * copy); without them it says so and is skipped.
 *
 * Usage: node tests/testFunctionsLoad.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

// ── Part 1: the fallback itself ─────────────────────────────────────────
{
  const helperPath = require.resolve('../functions/src/legacyStripeConfig.js');
  const realLoad = Module._load;
  const withConfig = (config) => {
    delete require.cache[helperPath];
    Module._load = function load(request, ...rest) {
      if (request === 'firebase-functions') return { config };
      return realLoad.call(this, request, ...rest);
    };
    try {
      return require(helperPath).legacyStripeConfig();
    } finally {
      Module._load = realLoad;
      delete require.cache[helperPath];
    }
  };
  eq(withConfig(() => { throw new Error('functions.config() is no longer available in Cloud Functions for Firebase v2'); }), {}, '2nd gen, where the old call throws: an empty answer, not a crash');
  eq(withConfig(() => ({})), {}, '1st gen with nothing kept there: an empty answer');
  eq(withConfig(() => ({ stripe: { secret_key: 'stand-in', webhook_secret: 'stand-in-2' } })), { secret_key: 'stand-in', webhook_secret: 'stand-in-2' }, '1st gen with keys kept there: they are still read');
  eq(withConfig(() => ({ other: 1 })).secret_key, undefined, 'no stripe section: no key');

  // No payment file may call the old function directly any more.
  const src = fileURLToPath(new URL('../functions/src/', import.meta.url));
  const callers = fs.readdirSync(src)
    .filter((f) => f.endsWith('.js') && f !== 'legacyStripeConfig.js')
    .filter((f) => fs.readFileSync(src + f, 'utf8').split('\n').some((line) => !line.trim().startsWith('//') && !line.trim().startsWith('*') && /functions\.config\(\)\s*[.?[]/.test(line)));
  eq(callers, [], 'no file reads functions.config() directly while loading');
}

// ── Part 2: the real index.js, loaded as each kind of function ──────────
{
  const functionsDir = fileURLToPath(new URL('../functions/', import.meta.url));
  const child = (env) => spawnSync(process.execPath, ['-e', `
    try {
      const all = require('./src/index.js');
      console.log('LOADED ' + Object.keys(all).sort().join(','));
      process.exit(0);
    } catch (err) {
      console.log((err.code === 'MODULE_NOT_FOUND' && /firebase-(functions|admin)|'stripe'/.test(err.message) ? 'NO_PACKAGES ' : 'FAILED ') + String(err.message).split('\\n')[0]);
      process.exit(0);
    }`], { cwd: functionsDir, encoding: 'utf8', timeout: 120000, env });

  const base = { ...process.env };
  for (const k of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'K_CONFIGURATION', 'K_SERVICE', 'FUNCTION_TARGET']) delete base[k];
  const cases = [
    ['a brand-new 2nd-gen function (no Stripe key of its own)', { ...base, K_CONFIGURATION: 'laddernightly', K_SERVICE: 'laddernightly' }],
    ['an existing 2nd-gen function (has the Stripe key)', { ...base, K_CONFIGURATION: 'sendlockalerts', K_SERVICE: 'sendlockalerts', STRIPE_SECRET_KEY: 'stand-in-key', STRIPE_WEBHOOK_SECRET: 'stand-in-secret' }],
    ['an existing 1st-gen function (has the Stripe key)', { ...base, STRIPE_SECRET_KEY: 'stand-in-key', STRIPE_WEBHOOK_SECRET: 'stand-in-secret' }],
    ['a 1st-gen function with no Stripe key', { ...base }],
  ];
  let skipped = false;
  for (const [label, env] of cases) {
    const out = (child(env).stdout || '').split('\n').filter((l) => /^(LOADED|FAILED|NO_PACKAGES) /.test(l)).pop() || 'FAILED no answer';
    if (out.startsWith('NO_PACKAGES')) { skipped = true; break; }
    ok(out.startsWith('LOADED '), `${label}: every file loads (${out.slice(0, 160)})`);
    const names = out.slice(7).split(',');
    ok(names.includes('stripeWebhook') && names.includes('ladderNightly'), `${label}: the payment function and the nightly check are both there`);
    ok(names.includes('claimLadderReferral'), `${label}: the invite-code function is there`);
    ok(!out.includes('stand-in'), `${label}: no key in the output`);
  }
  if (skipped) console.log('testFunctionsLoad: part 2 SKIPPED, the functions packages are not installed here (run from a copy with functions/node_modules, or set NODE_PATH)');
}

console.log(`testFunctionsLoad: ${n} checks passed`);
