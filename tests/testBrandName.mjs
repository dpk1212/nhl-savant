// The name is "Sharp Flow", two words, and the logo is the outlined wordmark.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// Header and footer draw the wordmark; they do not type the name.
const nav = noComments(read('src/components/Navigation.jsx'));
assert.match(nav, /className="sf-nav-brand"[\s\S]{0,400}<Wordmark height=\{15\} \/>/, 'header brand link is the wordmark');
assert.equal(/TrendingUp/.test(nav), false, 'the up arrow is gone from the header');
assert.equal(/>\s*SharpFlow\s*</.test(nav), false);
// Lock-top mode used to hide every svg in the brand link; that would hide the wordmark.
assert.equal(/\.sf-nav-brand\s+svg\s*\{[^}]*display:\s*none/.test(read('src/index.css')), false, 'no rule hides the wordmark');

const footer = noComments(read('src/components/LegalFooter.jsx'));
assert.match(footer, /<Wordmark height=\{14\} \/>/);
assert.match(footer, /© \{new Date\(\)\.getFullYear\(\)\} Sharp Flow\. All rights reserved\./);

// Wordmark is never below the guide's 120px minimum width at these sizes.
const { WORDMARK } = await import('../src/components/brand/brandPaths.js');
for (const h of [14, 15, 22, 26]) assert.ok((h * WORDMARK.width) / WORDMARK.height >= 120, `wordmark at ${h}px tall is at least 120px wide`);

// Sign-in, board heading.
assert.match(noComments(read('src/components/AuthModal.jsx')), /<Wordmark height=\{isMobile \? 22 : 26\} \/>/);
const board = read('src/pages/SharpFlow.jsx');
assert.match(board, /<FinMark width=\{isMobile \? 22 : 27\} \/>\s*Sharp Flow\s*<\/h1>/, 'the fin, not a lightning bolt, sits by the page heading');

// Page title and link-preview text.
const html = read('index.html');
assert.match(html, /<title>Sharp Flow — Follow Winning Bettors' Money<\/title>/);
for (const tag of ['name="title"', 'name="description"', 'name="author"', 'property="og:title"', 'property="og:site_name"', 'property="twitter:title"', 'property="twitter:image:alt"']) {
  const m = new RegExp(`<meta ${tag} content="([^"]*)"`).exec(html);
  assert.ok(m, tag);
  assert.equal(/SharpFlow|NHL Savant/.test(m[1]), false, `${tag}: ${m[1]}`);
  assert.match(m[1], /Sharp Flow/, tag);
}

// Visible copy: no one-word name, no old name, in the product's own pages.
const TWO_WORDS = [
  'src/components/Navigation.jsx', 'src/components/LegalFooter.jsx', 'src/components/AuthModal.jsx',
  'src/pages/FAQ.jsx', 'src/pages/Data.jsx', 'src/components/Methodology.jsx',
];
for (const f of TWO_WORDS) assert.equal(/SharpFlow(?![A-Za-z0-9_])/.test(noComments(read(f))), false, `${f}: one-word name`);
const NO_OLD_NAME = [
  'src/components/Navigation.jsx', 'src/components/LegalFooter.jsx', 'src/components/AuthModal.jsx', 'src/App.jsx',
  'src/pages/Pricing.jsx', 'src/components/DisclaimerModal.jsx', 'src/components/sharpFlow/cards/PositionCards.jsx',
];
for (const f of NO_OLD_NAME) assert.equal(/NHL Savant|NHL SAVANT/.test(noComments(read(f))), false, `${f}: old name`);
// The FAQ keeps one entry that explains the old name.
assert.match(read('src/pages/FAQ.jsx'), /What happened to NHL Savant\?/);
// The connector's name must match the real connector, so it stays.
assert.match(read('src/components/SharpFlowConnectCard.jsx'), /const CONNECTOR_NAME = 'NHL Savant - Sharpflow';/);

console.log('brandName ok');
