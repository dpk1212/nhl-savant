/**
 * Bundles scripts/brand/ssrEntry.jsx with esbuild (already installed with
 * Vite) and returns its exports. Dev tooling only; not part of the site build.
 */
import { build } from 'esbuild';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export async function loadBrandSsr() {
  const outfile = join(mkdtempSync(join(tmpdir(), 'sf-brand-')), 'ssr.mjs');
  await build({
    entryPoints: [join(ROOT, 'scripts/brand/ssrEntry.jsx')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    loader: { '.css': 'empty' },
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

/** The loader's CSS, exactly as in brand.css. */
export function loaderCss() {
  const css = readFileSync(join(ROOT, 'src/components/brand/brand.css'), 'utf8');
  const m = /\/\* sf-loader:start \*\/\n([\s\S]*?)\n\/\* sf-loader:end \*\//.exec(css);
  if (!m) throw new Error('sf-loader block not found in brand.css');
  return m[1];
}

export const BOOT_START = '<!-- sf-boot:start (written by scripts/brand/syncBootLoader.mjs; do not edit) -->';
export const BOOT_END = '<!-- sf-boot:end -->';

/** What index.html should carry inside #root until the app takes over. */
export async function bootBlock() {
  const ssr = await loadBrandSsr();
  // The page-level rule only lives until the app mounts and replaces #root.
  const css = `html,body{margin:0;background:#0A0E27}${loaderCss().replace(/\n/g, '')}`;
  return `${BOOT_START}<style>${css}</style>${ssr.bootLoader()}${BOOT_END}`;
}
