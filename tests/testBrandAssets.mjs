import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// The fin and colours exactly as drawn in the brand guidelines (v1, Dec 2026).
const TILE_FIN = 'M19 78 C25 51 43 28.3 79 24 C61 32.6 56.2 59.6 69.4 78 Z';
const GOLD = '#F5B82E';
const NAVY = '#0A0E27';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url));
const pngSize = (p) => {
  const b = read(p);
  assert.equal(b.subarray(1, 4).toString(), 'PNG', `${p} is a PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

for (const f of ['brand/src/fin-tile.svg', 'brand/src/fin-square.svg', 'brand/src/fin-maskable.svg', 'public/favicon.svg']) {
  const svg = read(f).toString();
  assert.equal(svg.split(TILE_FIN).length - 1, 1, `${f}: the guide's fin, once, not redrawn`);
  const colours = [...new Set(svg.match(/#[0-9A-Fa-f]{6}/g))].sort();
  assert.deepEqual(colours, [NAVY, GOLD].sort(), `${f}: gold tile, navy fin, nothing else`);
  assert.equal(/filter|stroke|gradient|rotate|skew/i.test(svg), false, `${f}: no effects, outlines or rotation`);
}
assert.match(read('brand/src/fin-tile.svg').toString(), /rx="22"/, 'tile corner radius is 22%');
assert.equal(read('public/favicon.svg').toString(), read('brand/src/fin-tile.svg').toString());

const sizes = {
  'public/icons/icon-192.png': [192, 192],
  'public/icons/icon-256.png': [256, 256],
  'public/icons/icon-384.png': [384, 384],
  'public/icons/icon-512.png': [512, 512],
  'public/icons/icon-maskable-512.png': [512, 512],
  'public/apple-touch-icon.png': [180, 180],
  'public/favicon-32.png': [32, 32],
  'public/og-image.png': [1200, 630],
};
for (const [f, want] of Object.entries(sizes)) assert.deepEqual(pngSize(f), want, f);

// Every icon the manifest and the page name exists at the size they claim.
const manifest = JSON.parse(read('public/manifest.json').toString());
for (const icon of manifest.icons) {
  const f = `public${icon.src}`;
  assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), `${f} exists`);
  assert.equal(pngSize(f).join('x'), icon.sizes, `${f} is ${icon.sizes}`);
}
assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'), 'a maskable icon for Android');
// The name the phone puts under the icon. Fixed when the site is added to the Home Screen.
assert.equal(manifest.name, 'Sharp Flow');
assert.equal(manifest.short_name, 'Sharp Flow');
assert.match(read('index.html').toString(), /apple-mobile-web-app-title" content="Sharp Flow"/);
assert.equal(manifest.theme_color, NAVY);
assert.equal(manifest.background_color, NAVY);

const html = read('index.html').toString();
for (const href of [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map((m) => m[1])) {
  assert.ok(existsSync(new URL(`../public${href}`, import.meta.url)), `${href} named in index.html exists`);
}
const ogW = Number(/og:image:width" content="(\d+)"/.exec(html)[1]);
const ogH = Number(/og:image:height" content="(\d+)"/.exec(html)[1]);
assert.deepEqual(pngSize('public/og-image.png'), [ogW, ogH], 'link-preview image is the size the page says');

console.log('brandAssets ok');
