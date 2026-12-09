/**
 * Tell IndexNow (Bing, which ChatGPT search and Copilot read, plus Yandex,
 * Seznam, Naver) which public pages changed recently.
 *
 * Reads the live sitemap and submits every URL whose lastmod falls inside
 * the window. Read-only against the site; the only write is the ping.
 * The key is public by design: IndexNow checks it at keyLocation.
 *
 * Usage: node scripts/seo/indexNowPing.mjs [--minutes 70] [--dry-run]
 */
import { SITE_ORIGIN } from './config.mjs';

export const INDEXNOW_KEY = 'f689b3dc50043ae82cc20e240c9489f7';
const ENDPOINT = 'https://api.indexnow.org/indexnow';

export function changedUrls(sitemapXml, sinceMs) {
  const out = [];
  for (const m of sitemapXml.matchAll(/<url><loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)) {
    const t = Date.parse(m[2]);
    if (Number.isFinite(t) && t >= sinceMs && m[1].startsWith(`${SITE_ORIGIN}/`)) out.push(m[1]);
  }
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const minutes = Number(argv[argv.indexOf('--minutes') + 1]) || 70;
  const dryRun = argv.includes('--dry-run');
  const host = new URL(SITE_ORIGIN).host;
  const keyLocation = `${SITE_ORIGIN}/${INDEXNOW_KEY}.txt`;

  const keyRes = await fetch(keyLocation, { cache: 'no-store' });
  const keyBody = keyRes.ok ? (await keyRes.text()).trim() : '';
  if (keyBody !== INDEXNOW_KEY) {
    console.log(`[indexnow] key file not live yet at ${keyLocation} (${keyRes.status}) — skipping`);
    return;
  }

  const smRes = await fetch(`${SITE_ORIGIN}/sitemap.xml`, { cache: 'no-store' });
  if (!smRes.ok) {
    console.log(`[indexnow] sitemap ${smRes.status} — skipping`);
    return;
  }
  const urls = changedUrls(await smRes.text(), Date.now() - minutes * 60000).slice(0, 10000);
  if (!urls.length) {
    console.log(`[indexnow] nothing changed in the last ${minutes} minutes`);
    return;
  }
  console.log(`[indexnow] ${urls.length} changed URL(s)${dryRun ? ' (dry run)' : ''}`);
  for (const u of urls.slice(0, 15)) console.log(`  ${u}`);
  if (dryRun) return;

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host, key: INDEXNOW_KEY, keyLocation, urlList: urls }),
  });
  console.log(`[indexnow] submitted: HTTP ${res.status}`);
  if (res.status >= 400 && res.status !== 429) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(`[indexnow] ${e?.message || e}`); process.exitCode = 1; });
}
