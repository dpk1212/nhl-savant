#!/usr/bin/env node
/**
 * Renders the Sharp Flow icons and link-preview image from brand/src.
 * Not part of the site build; run by hand when the artwork changes.
 *
 *   BRAND_RENDER_MODULES=/path/to/node_modules node scripts/brand/renderBrandAssets.mjs
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const modules = process.env.BRAND_RENDER_MODULES || join(root, 'node_modules');
const { Resvg } = createRequire(join(modules, 'x.js'))('@resvg/resvg-js');

const src = (name) => readFileSync(join(root, 'brand/src', name));
const png = (svg, width) => new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng();
const out = (path, data) => { writeFileSync(join(root, 'public', path), data); console.log(path, data.length); };

const tile = src('fin-tile.svg').toString();
const square = src('fin-square.svg').toString();
const maskable = src('fin-maskable.svg').toString();

for (const size of [192, 256, 384, 512]) out(`icons/icon-${size}.png`, png(tile, size));
out('icons/icon-maskable-512.png', png(maskable, 512));
out('apple-touch-icon.png', png(square, 180));
out('favicon-32.png', png(tile, 32));
copyFileSync(join(root, 'brand/src/fin-tile.svg'), join(root, 'public/favicon.svg'));
console.log('favicon.svg');

// Link preview, 1200x630: the primary lockup on navy, nothing else.
const W = 1200, H = 630, LOCKUP_W = 2400, LOCKUP_H = 595, w = 920;
const h = Math.round((w * LOCKUP_H) / LOCKUP_W);
const og = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#0A0E27"/>
  <image x="${(W - w) / 2}" y="${(H - h) / 2}" width="${w}" height="${h}" xlink:href="data:image/png;base64,${src('lockup-on-navy.png').toString('base64')}"/>
</svg>`;
out('og-image.png', png(og, W));
