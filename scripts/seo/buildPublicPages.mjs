/**
 * Build the public pages: /picks/, one page per sport (/nba/ …), one
 * permanent page per sport per day (/nba/2026-12-09/), /record/, /about/,
 * plus sitemap.xml, llms.txt and api/llm-context.json.
 *
 * Plain HTML, no app code, so search engines and AI assistants can read
 * the plays and the record. The fetch loop runs this every cycle and
 * copies the output onto what it publishes.
 *
 * Usage:
 *   node scripts/seo/buildPublicPages.mjs --out <dir> [--prev <dir>]
 *     --out      where the pages go. Written to a temp folder first and
 *                swapped in only when the whole build succeeded, so a
 *                failure leaves the last good pages in place.
 *     --prev     a copy of the live site (the gh-pages clone). A page whose
 *                content did not change keeps its "Updated" time.
 *   Test hooks: --pnl <file>  --fixture <firestore docs json>  --now <ISO>
 *               --no-firestore
 *
 * Exit 0 on success and when there is nothing safe to write (missing or
 * short pnl bundle); the caller treats any non-zero exit as a warning.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OWNED_TOP_LEVEL, RECENT_DAYS_LINKED, SPORT_ORDER, sportMeta } from './config.mjs';
import { addDays, archiveIndex, buildRecord, etDate, groupBy, normalizeFirestoreDocs, pnlPlaysForDates } from './data.mjs';
import {
  CONTENT_HASH, UPDATED_HUMAN, UPDATED_ISO, UPDATED_TIME, aboutPage, humanUpdated, picksHubPage, recordPage,
  signedUnits, sportDayPage, sportHubPage, timeET,
} from './render.mjs';
import { llmContextJson, llmsTxt, sitemapXml } from './feeds.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MIN_PICKS = 200;
const FIRESTORE_TIMEOUT_MS = 45000;

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    const next = argv[i + 1];
    if (next == null || next.startsWith('--')) o[k] = true;
    else { o[k] = next; i++; }
  }
  return o;
}

async function loadFirestoreDocs(dates) {
  const sak = join(ROOT, 'serviceAccountKey.json');
  const hasEnv = process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY;
  if (!existsSync(sak) && !hasEnv) return null;
  const { default: admin } = await import('firebase-admin');
  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.cert(existsSync(sak)
        ? JSON.parse(readFileSync(sak, 'utf8'))
        : {
          project_id: process.env.VITE_FIREBASE_PROJECT_ID,
          client_email: process.env.FIREBASE_CLIENT_EMAIL,
          private_key: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
        }),
    });
  }
  const db = admin.firestore();
  const cols = [['sharpFlowPicks', 'ml'], ['sharpFlowSpreads', 'spread'], ['sharpFlowTotals', 'total']];
  const snaps = await Promise.all(cols.map(([c]) => db.collection(c).where('date', 'in', dates).get()));
  const docs = [];
  snaps.forEach((snap, i) => snap.forEach((d) => docs.push({ ...d.data(), id: d.id, marketType: cols[i][1] })));
  return docs;
}

function withTimeout(promise, ms) {
  let t;
  return Promise.race([
    promise.finally(() => clearTimeout(t)),
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timed out after ${ms}ms`)), ms); }),
  ]);
}

/** The last published Beat the Sharps board, when it has a ranked field. */
function readContest(prevDir) {
  if (!prevDir) return null;
  try {
    const b = JSON.parse(readFileSync(join(prevDir, 'api', 'my-flow-board.json'), 'utf8'));
    return b && b.v === 1 && b.week && b.qualified > 0 ? b : null;
  } catch {
    return null;
  }
}

function readPrevMeta(prevDir, path) {
  if (!prevDir) return null;
  const file = join(prevDir, path, 'index.html');
  if (!existsSync(file)) return null;
  try {
    const head = readFileSync(file, 'utf8').slice(0, 4000);
    const hash = head.match(/<meta name="sf-content-hash" content="([0-9a-f]+)">/)?.[1];
    const updated = head.match(/<meta name="sf-updated" content="([^"]+)">/)?.[1];
    return hash && updated && Number.isFinite(Date.parse(updated)) ? { hash, updated } : null;
  } catch {
    return null;
  }
}

function daySummary(plays) {
  let w = 0, l = 0, pu = 0, profit = 0, open = 0;
  for (const p of plays) {
    if (p.outcome === 'WIN') w++;
    else if (p.outcome === 'LOSS') l++;
    else if (p.outcome === 'PUSH') pu++;
    else { open++; continue; }
    profit += p.profit;
  }
  if (w + l + pu === 0) return `${plays.length} play${plays.length === 1 ? '' : 's'}, not graded yet`;
  return `${w}-${l}${pu ? `-${pu}` : ''}, ${signedUnits(profit)}${open ? ` (${open} pending)` : ''}`;
}

export async function buildPublicPages(opts = {}) {
  const nowMs = opts.now ? Date.parse(opts.now) : Date.now();
  if (!Number.isFinite(nowMs)) throw new Error('bad --now');
  const today = etDate(nowMs);
  const yesterday = addDays(today, -1);
  const log = opts.log || console.log;

  const pnlFile = opts.pnl || join(ROOT, 'public', 'sharp-flow-pnl.json');
  let pnl;
  try {
    pnl = JSON.parse(readFileSync(pnlFile, 'utf8'));
  } catch (e) {
    log(`[public-pages] no readable pnl bundle (${e.message}) — keeping last pages`);
    return { written: false };
  }
  if (!Array.isArray(pnl?.picks) || pnl.picks.length < MIN_PICKS) {
    log(`[public-pages] pnl bundle has ${pnl?.picks?.length ?? 0} picks (min ${MIN_PICKS}) — keeping last pages`);
    return { written: false };
  }
  const pnlPicks = pnl.picks;

  let docs = null;
  if (opts.fixtureDocs) docs = opts.fixtureDocs;
  else if (!opts.noFirestore) {
    try {
      docs = await withTimeout(loadFirestoreDocs([today, yesterday]), FIRESTORE_TIMEOUT_MS);
      if (docs == null) log('[public-pages] no Firestore credentials — graded results only');
    } catch (e) {
      log(`[public-pages] Firestore read failed (${e.message}) — graded results only`);
      docs = null;
    }
  }

  const fresh = docs ? normalizeFirestoreDocs(docs, nowMs) : { plays: [], board: [] };
  const pnlRecent = pnlPlaysForDates(pnlPicks, [today, yesterday]);

  let todayPlays;
  let yesterdayPlays;
  if (docs) {
    todayPlays = fresh.plays.filter((p) => p.date === today);
    yesterdayPlays = fresh.plays.filter((p) => p.date === yesterday);
  } else {
    // Without start times only graded plays are safe to print.
    todayPlays = pnlRecent.filter((p) => p.date === today && p.outcome);
    yesterdayPlays = pnlRecent.filter((p) => p.date === yesterday);
  }
  const board = fresh.board.filter((g) => g.date === today);

  const record = buildRecord(pnlPicks, today);
  const archive = archiveIndex(pnlPicks);
  const playsBySport = groupBy(todayPlays, (p) => p.sport);
  const yesterdayBySport = groupBy(yesterdayPlays, (p) => p.sport);
  const boardBySport = groupBy(board, (g) => g.sport);

  const sportsWithPages = SPORT_ORDER.filter((c) =>
    record.sports[c] || playsBySport[c]?.length || boardBySport[c]?.length || archive[c]?.length);

  const pages = [];
  const sitemap = [];

  for (const code of sportsWithPages) {
    const dates = new Set((archive[code] || []).filter((d) => d < yesterday));
    if (yesterdayBySport[code]?.length) dates.add(yesterday);
    if (playsBySport[code]?.length || boardBySport[code]?.length) dates.add(today);
    const sorted = [...dates].sort();

    const playsFor = (d) => {
      if (d === today) return playsBySport[code] || [];
      if (d === yesterday) return yesterdayBySport[code] || [];
      return pnlPlaysForDates(pnlPicks, [d]).filter((p) => p.sport === code);
    };

    const recentDays = sorted.filter((d) => d < today).slice(-RECENT_DAYS_LINKED).reverse()
      .map((d) => ({ date: d, summary: daySummary(playsFor(d)) }));

    pages.push({ ...sportHubPage({
      code, today, yesterday,
      todayPlays: playsBySport[code] || [],
      board: boardBySport[code] || [],
      yesterdayPlays: yesterdayBySport[code] || [],
      record: record.sports[code],
      recentDays,
      nextBoard: null,
    }), priority: '0.9' });

    sorted.forEach((d, i) => {
      const plays = playsFor(d);
      const dayBoard = d === today ? (boardBySport[code] || []) : [];
      if (!plays.length && !dayBoard.length) return;
      pages.push({ ...sportDayPage({
        code, date: d, today, plays, board: dayBoard,
        prevDate: sorted[i - 1] || null,
        nextDate: sorted[i + 1] || null,
      }), priority: d >= addDays(today, -7) ? '0.7' : '0.5' });
    });
  }

  const contest = readContest(opts.prev);
  pages.push({ ...picksHubPage({ today, yesterday, playsBySport, boardBySport, yesterdayBySport, record, sportsWithPages, contest }), priority: '1.0' });
  pages.push({ ...recordPage({ record, sportsWithPages, contest }), priority: '0.8' });
  pages.push({ ...aboutPage({ record }), priority: '0.6' });

  const files = new Map();
  let latestMs = 0;
  let changed = 0;
  for (const page of pages) {
    const hash = createHash('sha1').update(page.html).digest('hex').slice(0, 16);
    const prev = readPrevMeta(opts.prev, page.path);
    const keep = prev && prev.hash === hash;
    const updatedIso = keep ? prev.updated : new Date(Math.floor(nowMs / 1000) * 1000).toISOString();
    if (!keep) changed++;
    latestMs = Math.max(latestMs, Date.parse(updatedIso));
    const html = page.html
      .replaceAll(CONTENT_HASH, hash)
      .replaceAll(UPDATED_ISO, updatedIso)
      .replaceAll(UPDATED_HUMAN, humanUpdated(Date.parse(updatedIso)))
      .replaceAll(UPDATED_TIME, timeET(Date.parse(updatedIso)));
    files.set(`${page.path.replace(/^\//, '')}index.html`, html);
    sitemap.push({ path: page.path, lastmod: updatedIso, priority: page.priority });
  }

  const latestIso = new Date(latestMs || nowMs).toISOString();
  files.set('sitemap.xml', sitemapXml(sitemap));
  files.set('llms.txt', llmsTxt({ today, record, playsBySport, boardBySport, sportsWithPages, updatedHuman: humanUpdated(Date.parse(latestIso)) }));
  files.set('api/llm-context.json', llmContextJson({ today, record, playsBySport, boardBySport, sportsWithPages, updatedIso: latestIso }));

  for (const rel of files.keys()) {
    const top = rel.split('/')[0];
    if (!OWNED_TOP_LEVEL.has(top) || rel === 'index.html') throw new Error(`refusing to write outside owned paths: ${rel}`);
  }

  const stats = {
    today,
    firestore: !!docs,
    pages: pages.length,
    changed,
    startedToday: todayPlays.length,
    onBoard: board.length,
    freeReads: board.filter((g) => g.read).length,
    sports: sportsWithPages.map((c) => sportMeta(c).slug),
  };

  if (!opts.out) return { written: false, files, stats };

  const out = resolve(opts.out);
  const tmp = `${out}.tmp-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  for (const [rel, body] of files) {
    const f = join(tmp, rel);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, body);
  }
  const old = `${out}.old-${process.pid}`;
  if (existsSync(out)) renameSync(out, old);
  renameSync(tmp, out);
  rmSync(old, { recursive: true, force: true });

  log(`[public-pages] ${today}: ${stats.pages} pages (${changed} changed), ${stats.onBoard} on the board (${stats.freeReads} free reads), ${stats.startedToday} started, Firestore ${stats.firestore ? 'on' : 'off'} → ${out}`);
  return { written: true, files, stats };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = args(process.argv.slice(2));
  const opts = {
    out: typeof a.out === 'string' ? a.out : null,
    prev: typeof a.prev === 'string' && a.prev ? a.prev : null,
    pnl: typeof a.pnl === 'string' ? a.pnl : null,
    now: typeof a.now === 'string' ? a.now : null,
    noFirestore: !!a['no-firestore'],
    fixtureDocs: typeof a.fixture === 'string' ? JSON.parse(readFileSync(a.fixture, 'utf8')) : null,
  };
  buildPublicPages(opts)
    .then(() => process.exit(0))
    .catch((e) => { console.error(`[public-pages] failed: ${e?.stack || e}`); process.exit(1); });
}
