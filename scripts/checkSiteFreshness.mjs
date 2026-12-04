#!/usr/bin/env node
/**
 * Is sharpflowhq.com serving the same data as nhlsavant.com?
 *
 * The fetch loop publishes to nhlsavant.com, then copies that to
 * sharpflowhq.com at the end of each cycle (scripts/mirrorPagesSite.sh).
 * A failed copy only logs a warning in the loop, so this is the check
 * that says so out loud.
 *
 *   node scripts/checkSiteFreshness.mjs
 *
 * Reads each data file from both addresses and compares the time the data
 * was written (the file's own updatedAt, else the Last-Modified header).
 * Exits 1 when the new address is unreachable or more than
 * FRESHNESS_MAX_LAG_MIN behind (default 40: three loop cycles, which also
 * covers GitHub's 10-minute page cache on each side).
 *
 * A stale nhlsavant.com is reported but is not this check's failure: that
 * means the loop itself is down, and both addresses are equally old.
 *
 * Env: SITE_OLD, SITE_NEW, FRESHNESS_MAX_LAG_MIN, FRESHNESS_FILES (comma list).
 */
import { pathToFileURL } from 'node:url';

export const DEFAULT_FILES = ['polymarket_data.json', 'pinnacle_history.json'];
export const DEFAULT_MAX_LAG_MIN = 40;
/** Past this, say the source itself looks stuck. Informational only. */
export const SOURCE_STALE_MIN = 90;

const toMs = (v) => {
  if (v == null || v === '') return null;
  const t = typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/** When a fetched file's data was written: its own stamp, else the header. */
export function writtenAt({ body, lastModified }) {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    for (const key of ['updatedAt', 'lastUpdated', 'generatedAt', 'timestamp']) {
      const t = toMs(body[key]);
      if (t != null) return { ms: t, from: key };
    }
  }
  const t = toMs(lastModified);
  return t != null ? { ms: t, from: 'Last-Modified' } : { ms: null, from: null };
}

/**
 * Judge one file. `oldSide` / `newSide` are { ok, status, ms, error }.
 * Returns { level: 'ok' | 'fail' | 'unknown', lagMin, note }.
 */
export function judgeFile({ file, oldSide, newSide, maxLagMin = DEFAULT_MAX_LAG_MIN }) {
  if (!newSide.ok) {
    return { file, level: 'fail', lagMin: null, note: `new address: ${newSide.error || `HTTP ${newSide.status}`}` };
  }
  if (!oldSide.ok) {
    return { file, level: 'unknown', lagMin: null, note: `old address: ${oldSide.error || `HTTP ${oldSide.status}`}` };
  }
  if (newSide.ms == null || oldSide.ms == null) {
    return { file, level: 'unknown', lagMin: null, note: 'no time stamp to compare' };
  }
  const lagMin = Math.round((oldSide.ms - newSide.ms) / 60000);
  if (lagMin > maxLagMin) {
    return { file, level: 'fail', lagMin, note: `new address is ${lagMin} min behind (limit ${maxLagMin})` };
  }
  return { file, level: 'ok', lagMin, note: lagMin <= 0 ? 'same data' : `${lagMin} min behind, inside the limit` };
}

/** Overall: any fail fails. Nothing comparable at all also fails. */
export function judgeAll(results) {
  if (!results.length) return 'fail';
  if (results.some((r) => r.level === 'fail')) return 'fail';
  if (results.every((r) => r.level === 'unknown')) return 'fail';
  return 'ok';
}

async function fetchSide(origin, file, fetchImpl) {
  const url = `${origin}/${file}?fresh=${Date.now()}`;
  try {
    const res = await fetchImpl(url, {
      headers: { 'cache-control': 'no-cache', 'user-agent': 'sharpflow-freshness-check' },
      redirect: 'follow',
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return { ok: false, status: res.status, ms: null };
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    const { ms, from } = writtenAt({ body, lastModified: res.headers.get('last-modified') });
    return { ok: true, status: res.status, ms, from };
  } catch (err) {
    return { ok: false, status: 0, ms: null, error: err?.cause?.code || err?.name || 'request failed' };
  }
}

export async function checkSites({
  oldOrigin,
  newOrigin,
  files = DEFAULT_FILES,
  maxLagMin = DEFAULT_MAX_LAG_MIN,
  fetchImpl = fetch,
  now = Date.now(),
}) {
  const results = [];
  for (const file of files) {
    const [oldSide, newSide] = await Promise.all([
      fetchSide(oldOrigin, file, fetchImpl),
      fetchSide(newOrigin, file, fetchImpl),
    ]);
    const verdict = judgeFile({ file, oldSide, newSide, maxLagMin });
    const sourceAgeMin = oldSide.ms != null ? Math.round((now - oldSide.ms) / 60000) : null;
    results.push({ ...verdict, oldSide, newSide, sourceAgeMin });
  }
  return { level: judgeAll(results), results };
}

const stamp = (ms) => (ms == null ? '—' : new Date(ms).toISOString().slice(11, 19) + 'Z');

async function main() {
  const oldOrigin = (process.env.SITE_OLD || 'https://nhlsavant.com').replace(/\/+$/, '');
  const newOrigin = (process.env.SITE_NEW || 'https://sharpflowhq.com').replace(/\/+$/, '');
  const maxLagMin = Number(process.env.FRESHNESS_MAX_LAG_MIN) > 0 ? Number(process.env.FRESHNESS_MAX_LAG_MIN) : DEFAULT_MAX_LAG_MIN;
  const files = (process.env.FRESHNESS_FILES || '').split(',').map((s) => s.trim()).filter(Boolean);

  const { level, results } = await checkSites({
    oldOrigin,
    newOrigin,
    maxLagMin,
    files: files.length ? files : DEFAULT_FILES,
  });

  console.log(`${newOrigin} against ${oldOrigin} (limit ${maxLagMin} min)`);
  for (const r of results) {
    console.log(`  ${r.level.toUpperCase().padEnd(7)} ${r.file}: ${r.note}  [old ${stamp(r.oldSide.ms)}, new ${stamp(r.newSide.ms)}]`);
    if (r.sourceAgeMin != null && r.sourceAgeMin > SOURCE_STALE_MIN) {
      console.log(`          note: ${oldOrigin} itself is ${r.sourceAgeMin} min old — check the fetch loop`);
    }
  }
  if (level !== 'ok') {
    console.log(`::error::${newOrigin} is not current with ${oldOrigin}. Check the "copy site" step in the latest Fetch Polymarket run.`);
    process.exit(1);
  }
  console.log('current');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
