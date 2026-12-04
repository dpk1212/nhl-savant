#!/usr/bin/env node
/**
 * Writes the loader that shows before the app has downloaded into
 * index.html, from the same component the app uses (FinLoader).
 *
 *   node scripts/brand/syncBootLoader.mjs          write it
 *   node scripts/brand/syncBootLoader.mjs --check  exit 1 if index.html is out of date
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT_END, BOOT_START, ROOT, bootBlock } from './brandSsr.mjs';

const file = join(ROOT, 'index.html');
const html = readFileSync(file, 'utf8');
const block = await bootBlock();

const filled = /<div id="root">[\s\S]*?<\/div>\n(\s*)<script type="module" src="\/src\/main\.jsx">/;
const start = html.indexOf(BOOT_START);
let next;
if (start !== -1) {
  const end = html.indexOf(BOOT_END, start);
  if (end === -1) throw new Error('sf-boot:end marker missing');
  next = html.slice(0, start) + block + html.slice(end + BOOT_END.length);
} else if (html.includes('<div id="root"></div>')) {
  next = html.replace('<div id="root"></div>', `<div id="root">${block}</div>`);
} else {
  throw new Error(`cannot find an empty #root or the sf-boot markers (${filled.test(html)})`);
}

if (process.argv.includes('--check')) {
  if (next !== html) {
    console.error('index.html boot loader is out of date. Run: node scripts/brand/syncBootLoader.mjs');
    process.exit(1);
  }
  console.log('boot loader in sync');
} else {
  writeFileSync(file, next);
  console.log(next === html ? 'boot loader already in sync' : 'boot loader written', `(${block.length} bytes)`);
}
