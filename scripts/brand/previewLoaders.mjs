#!/usr/bin/env node
/**
 * Writes brand/preview/loaders.html: the loader and the splash, frozen at
 * a series of moments, plus one of each running. Open it in a browser.
 * Uses the real components and the real CSS.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, loadBrandSsr } from './brandSsr.mjs';

const ssr = await loadBrandSsr();
const css = readFileSync(join(ROOT, 'src/components/brand/brand.css'), 'utf8');
const frame = (t, inner, cls = '') =>
  `<figure class="frame ${cls}" style="--sf-seek:-${t}s">${inner}<figcaption>${t.toFixed(1)}s</figcaption></figure>`;

const html = `<!doctype html><meta charset="utf-8"><title>Sharp Flow loaders</title>
<style>${css}
body{margin:0;padding:28px 32px;background:#0A0E27;color:#B4BAD4;font:500 13px/1.4 -apple-system,system-ui,sans-serif}
h2{color:#F4F1E8;font-size:15px;margin:22px 0 10px}
.strip{display:flex;flex-wrap:wrap;gap:14px}
.frame{margin:0;padding:14px 14px 8px;border:1px solid #2A3160;border-radius:12px;background:#0A0E27}
.frame.paused *{animation-play-state:paused!important}
.frame figcaption{margin-top:8px;font-size:11px;color:#8A90B0;text-align:center}
.frame .sf-splash{position:relative;inset:auto;width:330px;height:120px}
.frame .sf-splash__art{width:290px}
.frame.big .sf-splash{width:700px;height:230px}.frame.big .sf-splash__art{width:560px}
</style>
<h2>Loader, one pass (2.4s, repeats)</h2>
<div class="strip">${[0, 0.2, 0.4, 0.8, 1.2, 1.6, 2.0, 2.2].map((t) => frame(t, ssr.loader({ clipId: `l${t * 10}` }), 'paused')).join('')}</div>
<h2>First-visit splash (2.3s, once)</h2>
<div class="strip">${[0, 0.2, 0.4, 0.7, 1.0, 1.3].map((t) => frame(t, ssr.splash().replaceAll('sf-splash-water', `w${t * 10}`), 'paused')).join('')}</div>
<div class="strip" style="margin-top:14px">${frame(2, ssr.splash().replaceAll('sf-splash-water', 'wend'), 'paused big')}</div>
<h2>Running</h2>
<div class="strip"><figure class="frame">${ssr.loader({ clipId: 'live' })}<figcaption>live</figcaption></figure><figure class="frame">${ssr.loader({ clipId: 'bare', label: false })}<figcaption>no words (label={false})</figcaption></figure></div>`;
mkdirSync(join(ROOT, 'brand/preview'), { recursive: true });
writeFileSync(join(ROOT, 'brand/preview/loaders.html'), html);
console.log('brand/preview/loaders.html', html.length);
