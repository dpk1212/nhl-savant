import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT_END, BOOT_START, ROOT, bootBlock, loadBrandSsr, loaderCss } from '../scripts/brand/brandSsr.mjs';
import { BRAND, FIN_MARK_PATH, FIN_TILE_PATH, TAGLINE, WORDMARK } from '../src/components/brand/brandPaths.js';

const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const count = (s, needle) => s.split(needle).length - 1;
const textOf = (markup) => markup.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '').trim();
const PALETTE = Object.values(BRAND).map((c) => c.toUpperCase());
const coloursIn = (s) => [...new Set((s.match(/#[0-9A-Fa-f]{6}\b/g) || []).map((c) => c.toUpperCase()))];

// ── The shapes are the guide's, unchanged ────────────────────────────────
assert.equal(FIN_MARK_PATH, 'M0 100 C10 50 40 8 100 0 C70 16 62 66 84 100 Z');
assert.equal(FIN_TILE_PATH, 'M19 78 C25 51 43 28.3 79 24 C61 32.6 56.2 59.6 69.4 78 Z');
assert.deepEqual(BRAND, { navy: '#0A0E27', cream: '#F4F1E8', gold: '#F5B82E', deepGold: '#E7A010', mist: '#B4BAD4', shadow: '#1B2255' });
// Wordmark: the fin is the A, 0.9em wide by 0.76em tall, sitting on the baseline.
assert.deepEqual([WORDMARK.fin.width, WORDMARK.fin.height, WORDMARK.fin.y, WORDMARK.height], [90, 76, 0, 76]);
assert.ok(WORDMARK.sh.length > 100 && WORDMARK.rpFlow.length > 400 && TAGLINE.d.length > 2000, 'letters are outlines, not live text');
assert.ok(WORDMARK.width > 690 && WORDMARK.width < 730, `wordmark width ${WORDMARK.width}`);

const ssr = await loadBrandSsr();

// ── Loader ───────────────────────────────────────────────────────────────
const loader = ssr.loader({ clipId: 't' });
assert.equal(count(loader, FIN_MARK_PATH), 1, 'one fin');
assert.equal(count(loader, 'class="sf-loader__dot"'), 16);
assert.equal(/transform=|rotate|skew|matrix|filter|stroke/.test(loader), false, 'the fin is only moved by CSS, never rotated, skewed or outlined');
assert.match(loader, /preserveAspectRatio="none"/);
assert.match(loader, /width="42" height="35\.46/, 'fin keeps the 0.9 : 0.76 proportion');
assert.deepEqual(coloursIn(loader).sort(), ['#F4F1E8', '#F5B82E'], 'cream dots, gold fin');
assert.equal(textOf(loader), '', 'no words unless a label is passed');
assert.match(loader, /role="status" aria-label="Loading"/);
assert.equal(textOf(ssr.loader({ label: 'Loading the board' })), 'Loading the board');
const delays = [...loader.matchAll(/--sf-d:(-?[\d.]+)s/g)].map((m) => Number(m[1]));
assert.equal(delays.length, 16);
assert.ok(delays.every((d, i) => i === 0 || d > delays[i - 1]), 'dots light left to right, in the direction the fin swims');
assert.ok(delays.at(-1) < 2.4, 'every dot lights within one pass');
assert.notEqual(ssr.loader(), ssr.loader({ clipId: 'other' }), 'each loader gets its own clip id');

const spinner = ssr.spinner();
assert.match(spinner, /class="sf-loader sf-loader--screen"/, 'the app-wide loading screen is the fin loader');
assert.equal(textOf(spinner), '');

// ── CSS ──────────────────────────────────────────────────────────────────
const css = read('src/components/brand/brand.css');
assert.equal(/rotate|scale|skew|matrix|filter|shadow|gradient/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), false, 'no rotation, stretch, glow, shadow or gradient');
assert.ok(coloursIn(css).every((c) => PALETTE.includes(c)), `only guide colours: ${coloursIn(css)}`);
assert.equal(count(css, 'prefers-reduced-motion:reduce'), 2, 'loader and splash both stand still when the device asks');
assert.match(loaderCss(), /animation-duration:2\.4s/);

// ── The copy in index.html that shows before the app downloads ───────────
const html = read('index.html');
assert.equal(count(html, BOOT_START), 1);
const inPage = html.slice(html.indexOf(BOOT_START), html.indexOf(BOOT_END) + BOOT_END.length);
assert.equal(inPage, await bootBlock(), 'index.html boot loader matches the component. Run: node scripts/brand/syncBootLoader.mjs');
assert.match(html, new RegExp(`<div id="root">${BOOT_START.replace(/[()]/g, '\\$&')}`), 'inside #root, so the app replaces it when it mounts');
assert.equal(/<script/.test(inPage), false, 'no script in the boot loader');
assert.ok(html.indexOf(BOOT_START) > html.indexOf('id="site-move"'), 'after the forward script');

// ── Splash ───────────────────────────────────────────────────────────────
const splash = ssr.splash();
assert.equal(count(splash, FIN_MARK_PATH), 1);
assert.equal(count(splash, WORDMARK.sh), 1);
assert.equal(count(splash, WORDMARK.rpFlow), 1);
assert.equal(count(splash, TAGLINE.d), 1);
assert.equal(textOf(splash), '', 'no live text: no numbers, no claims');
assert.match(splash, /aria-label="Sharp Flow\. Follow the money\. See the record\."/);
assert.deepEqual(coloursIn(splash).sort(), ['#B4BAD4', '#F4F1E8', '#F5B82E']);
assert.match(splash, /scale\(0\.35\)/, 'tagline at the lockup proportion');

// The old screens are gone from the loading path.
for (const f of ['src/components/SplashScreen.jsx', 'src/components/SplashScreenFallback.jsx', 'src/components/LoadingSpinner.jsx']) {
  const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/NHL|Savant|Accuracy|Data Points|94\.2|12\.4|1\.2M|🏒/i.test(src), false, `${f}: no old name, no made-up numbers`);
}
assert.equal(/Loading Sharp Flow\.\.\./.test(read('src/pages/SharpFlow.jsx')), false);

console.log('brandLoading ok');
