/**
 * Public pages (scripts/seo). No network, no Firestore.
 * Usage: node tests/testPublicPages.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPublicPages } from '../scripts/seo/buildPublicPages.mjs';
import { OWNED_TOP_LEVEL } from '../scripts/seo/config.mjs';
import { buildRecord, isRecordPick, normalizeFirestoreDocs, tally } from '../scripts/seo/data.mjs';
import { contestBlock, esc, selection } from '../scripts/seo/render.mjs';
import { INDEXNOW_KEY, changedUrls } from '../scripts/seo/indexNowPing.mjs';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

const ET = (s) => Date.parse(`${s}-05:00`); // December: ET = UTC-5
const NOW = '2026-12-09T19:10:00-05:00';
const NOW_MS = Date.parse(NOW);

// ── pnl bundle: 250 graded filler picks + named ones ────────────────────
const pnlPicks = [];
for (let i = 0; i < 250; i++) {
  const d = `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`;
  pnlPicks.push({
    date: d, sport: 'NHL', marketType: 'ml', units: 1, status: 'COMPLETED',
    outcome: i % 3 === 0 ? 'LOSS' : 'WIN', profit: i % 3 === 0 ? -1 : 0.9,
    cancelled: false, tracked: false, v8_agsTier: 'LOCK',
    team: `Team${i}`, away: `Away${i}`, home: `Team${i}`, oddsLock: -110,
  });
}
pnlPicks.push(
  // NBA day with a spread line from the bundle
  { date: '2026-12-07', sport: 'NBA', marketType: 'spread', units: 2, status: 'COMPLETED', outcome: 'WIN', profit: 1.8, cancelled: false, tracked: false, v8_agsTier: 'ELITE', team: 'Knicks', away: 'Knicks', home: 'Hornets', oddsLock: -110, line: -5.5 },
  // cancelled and tracked never count or print
  { date: '2026-12-07', sport: 'NBA', marketType: 'ml', units: 3, status: 'COMPLETED', outcome: 'LOSS', profit: -3, cancelled: true, tracked: false, v8_agsTier: 'LOCK', team: 'CancelledTeam', away: 'A', home: 'B', oddsLock: 120 },
  { date: '2026-12-07', sport: 'NBA', marketType: 'ml', units: 0, status: 'COMPLETED', outcome: 'WIN', profit: 0, cancelled: false, tracked: true, v8_agsTier: 'LEAN', team: 'TrackedTeam', away: 'A', home: 'B', oddsLock: 120 },
  // before the record start: not in the record
  { date: '2026-05-20', sport: 'NBA', marketType: 'ml', units: 1, status: 'COMPLETED', outcome: 'WIN', profit: 1, cancelled: false, tracked: false, v8_agsTier: 'LOCK', team: 'OldTeam', away: 'A', home: 'B', oddsLock: 100 },
  // today, staked but not graded: must not print without Firestore lock times
  { date: '2026-12-09', sport: 'NBA', marketType: 'ml', units: 2, status: 'PENDING', outcome: null, profit: 0, cancelled: false, tracked: false, v8_agsTier: 'PREMIUM', team: 'PendingPnlTeam', away: 'PendingPnlTeam', home: 'Z', oddsLock: -120 },
  // unknown sport gets no page
  { date: '2026-12-07', sport: 'XYZ', marketType: 'ml', units: 1, status: 'COMPLETED', outcome: 'WIN', profit: 1, cancelled: false, tracked: false, v8_agsTier: 'LOCK', team: 'Xteam', away: 'A', home: 'B', oddsLock: 100 },
);

// ── Firestore docs for today and yesterday ──────────────────────────────
const side = (o) => ({ lockStage: 'LOCKED', health: { status: 'ACTIVE' }, v8_agsTier: 'LOCK', status: 'PENDING', ...o });
const docs = [
  { id: '2026-12-09_NBA_bos-nyk', marketType: 'ml', date: '2026-12-09', sport: 'NBA', gameKey: 'bos-nyk', away: 'Celtics', home: 'Knicks',
    commenceTime: ET('2026-12-09T19:00:00'),
    sides: { home: side({ team: 'Knicks', finalUnits: 2, peak: { odds: -138 } }), away: side({ team: 'Celtics', finalUnits: 0 }) } },
  // past T-15 but muted, and a LEAN stage side: neither prints
  { id: '2026-12-09_NBA_mia-orl', marketType: 'ml', date: '2026-12-09', sport: 'NBA', gameKey: 'mia-orl', away: 'Heat', home: 'Magic',
    commenceTime: ET('2026-12-09T19:00:00'),
    sides: { home: side({ team: 'MutedMagic', finalUnits: 2, health: { status: 'MUTED' } }), away: side({ team: 'LeanHeat', finalUnits: 1, lockStage: 'LEAN' }) } },
  // starts at 10pm: never the free read (the day's earliest NBA game is bos-nyk)
  { id: '2026-12-09_NBA_lal-gsw', marketType: 'spread', date: '2026-12-09', sport: 'NBA', gameKey: 'lal-gsw', away: 'Lakers', home: 'Warriors',
    commenceTime: { _seconds: ET('2026-12-09T22:00:00') / 1000 },
    sides: { away: side({ team: 'LateLakers', finalUnits: 3, peak: { odds: -177, line: 4.5 }, v8_agsProvenForCount: 4, v8_agsProvenAgCount: 0 }) } },
  // starts at 10:30pm: members-only side, two staked markets on one game
  { id: '2026-12-09_NBA_den-sac', marketType: 'ml', date: '2026-12-09', sport: 'NBA', gameKey: 'den-sac', away: 'Nuggets', home: 'Kings',
    commenceTime: ET('2026-12-09T22:30:00'),
    sides: { home: side({ team: 'SecretKings', finalUnits: 2, peak: { odds: 155 }, v8_agsProvenForCount: 3, v8_agsProvenAgCount: 1 }) } },
  { id: '2026-12-09_NBA_den-sac-t', marketType: 'total', date: '2026-12-09', sport: 'NBA', gameKey: 'den-sac', away: 'Nuggets', home: 'Kings',
    commenceTime: ET('2026-12-09T22:30:00'),
    sides: { over: side({ team: 'Over 231.5 SecretTotal', finalUnits: 1, peak: { odds: -110 } }) } },
  // legacy id duplicated by the canonical one: counted once
  { id: '2026-12-09_bos-nyk', marketType: 'ml', date: '2026-12-09', sport: 'NBA', gameKey: 'bos-nyk', away: 'Celtics', home: 'Knicks',
    commenceTime: ET('2026-12-09T19:00:00'),
    sides: { home: side({ team: 'Knicks', finalUnits: 2, peak: { odds: -138 } }) } },
  // total, frozen, with an escape-worthy name
  { id: '2026-12-09_NHL_a-b', marketType: 'total', date: '2026-12-09', sport: 'NHL', gameKey: 'a-b', away: 'Ducks <b>', home: 'Kings',
    commenceTime: new Date(ET('2026-12-09T19:05:00')).toISOString(),
    sides: { under: side({ team: 'Under 6.5', finalUnits: 1, peak: { odds: 105 } }) } },
  // yesterday graded win, spread line from the snapshot
  { id: '2026-12-08_NBA_phx-okc', marketType: 'spread', date: '2026-12-08', sport: 'NBA', gameKey: 'phx-okc', away: 'Suns', home: 'Thunder',
    commenceTime: ET('2026-12-08T21:00:00'),
    sides: { away: side({ team: 'Suns', finalUnits: 3, peak: { odds: -105, line: 2.5 }, status: 'COMPLETED', result: { outcome: 'WIN', profit: 2.86 } }) } },
];

// ── normalizeFirestoreDocs: what is public when ─────────────────────────
{
  const { plays, board } = normalizeFirestoreDocs(docs, NOW_MS);
  const teams = plays.map((p) => p.team).sort();
  eq(teams, ['Knicks', 'Suns', 'Under 6.5'], 'only staked, locked, started, unmuted sides print in full; legacy duplicate dropped');
  eq(board.map((g) => g.away), ['Lakers', 'Nuggets'], 'not-started games on the board, one entry per game, earliest first');
  const [lal, den] = board;
  eq(lal.read, null, "day's earliest game has started: no later game inherits the free read");
  eq(den.read, null, 'other games carry no side');
  for (const g of board) {
    ok(!('odds' in g) && !('units' in g) && !('team' in g), 'board entry carries no price, units or side at top level');
    ok(!g.read || (!('odds' in g.read) && !('units' in g.read)), 'free read carries no price or units');
  }
  eq([den.provenFor, den.provenAgainst], [3, 1], 'counts from the biggest staked side');
  eq(lal.lockMs, ET('2026-12-09T21:45:00'), 'lock time is start minus 15 minutes');
  const suns = plays.find((p) => p.team === 'Suns');
  eq([suns.outcome, suns.profit, suns.line], ['WIN', 2.86, 2.5], 'graded result carried');
  eq(selection(suns), 'Suns +2.5', 'spread selection is sign-correct');

  // price and units go public at the start, not at lock
  const lalDoc = docs[2];
  const atLock = normalizeFirestoreDocs([lalDoc], ET('2026-12-09T21:45:00'));
  eq([atLock.plays.length, atLock.board[0].locked], [0, true], 'locked at T-15 but still on the board');
  const atStart = normalizeFirestoreDocs([lalDoc], ET('2026-12-09T22:00:00'));
  eq([atStart.plays.length, atStart.board.length], [1, 0], 'full play public at the start');
  const early = normalizeFirestoreDocs([lalDoc], ET('2026-12-09T21:00:00'));
  eq(early.board[0].locked, false, 'lean before T-15');
  const AFTERNOON = ET('2026-12-09T15:00:00');
  const pm = normalizeFirestoreDocs(docs, AFTERNOON);
  eq(pm.board.filter((g) => g.read).map((g) => g.read.team), ['Knicks'], "afternoon: only the day's earliest NBA game is a free read");
  ok(!pm.board.find((g) => g.sport === 'NHL').read, 'NHL with 1 staked game: no free read (3-game minimum)');
  eq(normalizeFirestoreDocs(docs, AFTERNOON, { freePerSport: 0 }).board.filter((g) => g.read).length, 0, 'free reads can be turned off');
  const soc = ['a', 'b', 'c'].map((k, i) => ({ id: `2026-12-09_SOC_${k}`, marketType: 'ml', date: '2026-12-09', sport: 'SOC', gameKey: k, away: `SA${k}`, home: `SH${k}`,
    commenceTime: ET(`2026-12-09T1${2 + i}:00:00`), sides: { home: side({ team: `SocSide${k}`, finalUnits: 1, peak: { odds: 100 } }) } }));
  eq(normalizeFirestoreDocs(soc, ET('2026-12-09T09:00:00')).board.filter((g) => g.read).length, 0, 'sport outside the free-read list: no free read');
  eq(normalizeFirestoreDocs(soc, ET('2026-12-09T09:00:00'), { freeSports: ['SOC'] }).board.filter((g) => g.read).map((g) => g.read.team), ['SocSidea'], 'listed sport with 3 games: earliest is the free read');
}

// ── record matches the dashboard gate ───────────────────────────────────
{
  const rec = buildRecord(pnlPicks, '2026-12-09');
  const manual = pnlPicks.filter((p) => p.date >= '2026-06-01' && !p.cancelled && !p.tracked && p.outcome && p.v8_agsTier);
  eq(rec.all.n, manual.length, 'record population = dashboard v12 gate');
  ok(!pnlPicks.filter(isRecordPick).some((p) => ['CancelledTeam', 'TrackedTeam', 'OldTeam'].includes(p.team)), 'cancelled, tracked and pre-start excluded');
  const t = tally([{ outcome: 'WIN', profit: 1.5, units: 2 }, { outcome: 'LOSS', profit: -1, units: 1 }, { outcome: 'PUSH', profit: 0, units: 1 }]);
  eq([t.record, t.profit, t.units, t.roi], ['1-1-1', 0.5, 4, 12.5], 'tally');
  eq(rec.sports.NBA.byMarket.spread.record, '1-0', 'per-market record');
  ok(!rec.sports.XYZ, 'unknown sport left out');
}

// ── full build with Firestore docs ──────────────────────────────────────
const root = mkdtempSync(join(tmpdir(), 'public-pages-'));
const pnlFile = join(root, 'pnl.json');
writeFileSync(pnlFile, JSON.stringify({ picks: pnlPicks }));
const out = join(root, 'out');
const quiet = () => {};

const first = await buildPublicPages({ out, pnl: pnlFile, now: NOW, fixtureDocs: docs, log: quiet });
ok(first.written, 'written');
const read = (rel) => readFileSync(join(out, rel), 'utf8');
const allHtml = [...first.files.entries()].filter(([k]) => k.endsWith('.html'));

for (const rel of first.files.keys()) {
  ok(OWNED_TOP_LEVEL.has(rel.split('/')[0]) && rel !== 'index.html', `owned path ${rel}`);
}
const everything = [...first.files.values()].join('\n');
ok(!everything.includes('SecretKings') && !everything.includes('SecretTotal'), 'members-only sides never printed in any page or feed');
ok(!everything.includes('-177') && !everything.includes('+155'), 'no price before the start');
ok(!everything.includes('LateLakers'), 'evening: no side shown before its start');
ok(read('nba/index.html').includes('Nuggets @ Kings: 3 proven bettors on one side, 1 on the other. Locks at 10:15 PM ET; side on the live board.'), 'members-only game shows counts and lock time');
{
  const docsPm = docs.map((d) => (d.id === '2026-12-09_NBA_bos-nyk' ? { ...d, sides: { home: { ...d.sides.home, v8_agsProvenForCount: 4, v8_agsProvenAgCount: 0 } } } : d));
  const pm = await buildPublicPages({ pnl: pnlFile, now: '2026-12-09T15:00:00-05:00', fixtureDocs: docsPm, log: quiet });
  const nbaPm = pm.files.get('nba/index.html');
  ok(nbaPm.includes('Free NBA read for Wednesday, December 9, 2026: Proven money leans Knicks moneyline in Celtics @ Knicks, with 4 proven bettors on that side, none against (updated 3:00 PM ET).'), 'free read sentence with counts and time');
  ok(pm.files.get('llms.txt').includes('free read Knicks moneyline') && pm.files.get('api/llm-context.json').includes('"lean": "Knicks moneyline"'), 'free read in the feeds');
  const allPm = [...pm.files.values()].join('\n');
  ok(!/LateLakers|SecretKings|SecretTotal/.test(allPm) && !allPm.includes('-138') && !allPm.includes('-177'), 'afternoon: other sides and every price stay hidden');
}
ok(!allHtml.some(([, h]) => /MutedMagic|LeanHeat|CancelledTeam|TrackedTeam|Xteam/.test(h)), 'muted, lean, cancelled, tracked, unknown sport never printed');
ok(!allHtml.some(([, h]) => h.includes('Ducks <b>')) && read('nhl/index.html').includes(esc('Ducks <b>')), 'names escaped');
ok(!allHtml.some(([, h]) => /__SF_[A-Z_]+__/.test(h)), 'no tokens left');
ok(allHtml.every(([, h]) => h.includes('googletagmanager.com/gtag/js?id=G-CD4CG06J6B') && h.includes("content_group:'Public pages'")), 'GA4 tag on every page');

const nba = read('nba/index.html');
ok(nba.includes('<h1>NBA picks for Wednesday, December 9, 2026</h1>'), 'dated H1');
ok(nba.includes('Knicks moneyline at -138 (2 units)'), 'started play named with price and units');
ok(nba.includes('Celtics @ Knicks'), 'matchup');
ok(nba.includes('2 NBA games have sharp money on the board; members see every side'), 'lead counts the members-only games');
ok(nba.includes('<link rel="canonical" href="https://sharpflowhq.com/nba/">'), 'canonical on the new address');
ok(nba.includes('Suns +2.5'), 'yesterday results on the sport page');
for (const [rel, h] of allHtml) {
  const ld = h.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1];
  ok(ld && JSON.parse(ld)['@graph'].length >= 2, `JSON-LD parses on ${rel}`);
}

ok(existsSync(join(out, 'nba/2026-12-09/index.html')), "today's dated page exists");
ok(existsSync(join(out, 'nba/2026-12-08/index.html')), "yesterday's dated page exists");
const past = read('nba/2026-12-07/index.html');
ok(past.includes('Knicks -5.5') && past.includes('went 1-0, +1.8 units'), 'archived day from the bundle with its spread line');
ok(read('nba/2026-12-08/index.html').includes('href="/nba/2026-12-07/"'), 'days link to each other');
ok(!existsSync(join(out, 'xyz')), 'no page for unknown sport');

const sm = read('sitemap.xml');
for (const [rel] of allHtml) ok(sm.includes(`<loc>https://sharpflowhq.com/${rel.replace(/index\.html$/, '')}</loc>`), `sitemap lists ${rel}`);
JSON.parse(read('api/llm-context.json'));
n++;

// ── unchanged pages keep their Updated time ─────────────────────────────
{
  const later = '2026-12-09T19:20:00-05:00';
  const second = await buildPublicPages({ out: join(root, 'out2'), prev: out, pnl: pnlFile, now: later, fixtureDocs: docs, log: quiet });
  const meta = (h) => h.match(/<meta name="sf-updated" content="([^"]+)">/)[1];
  eq(meta(second.files.get('record/index.html')), meta(first.files.get('record/index.html')), 'unchanged page keeps its time');
  const docs2 = docs.map((d) => (d.id.startsWith('2026-12-09_NBA_den-sac') ? { ...d, commenceTime: ET('2026-12-09T19:15:00') } : d));
  const third = await buildPublicPages({ prev: out, pnl: pnlFile, now: later, fixtureDocs: docs2, log: quiet });
  ok(third.files.get('nba/index.html').includes('SecretKings moneyline') && third.files.get('nba/index.html').includes('+155'), 'game that started now prints in full');
  ok(meta(third.files.get('nba/index.html')) !== meta(first.files.get('nba/index.html')), 'changed page gets a new time');
}

// ── no Firestore: only graded plays for today ───────────────────────────
{
  const r = await buildPublicPages({ pnl: pnlFile, now: NOW, noFirestore: true, log: quiet });
  ok(![...r.files.values()].some((h) => h.includes('PendingPnlTeam')), 'ungraded play not printed without lock times');
}

// ── bad input keeps the last pages ──────────────────────────────────────
{
  const before = read('nba/index.html');
  const short = join(root, 'short.json');
  writeFileSync(short, JSON.stringify({ picks: pnlPicks.slice(0, 10) }));
  const r = await buildPublicPages({ out, pnl: short, now: NOW, fixtureDocs: docs, log: quiet });
  ok(!r.written && read('nba/index.html') === before, 'short bundle: nothing replaced');
  const r2 = await buildPublicPages({ out, pnl: join(root, 'missing.json'), now: NOW, log: quiet });
  ok(!r2.written && read('nba/index.html') === before, 'missing bundle: nothing replaced');
}

// ── IndexNow picks only recently changed pages on the new address ───────
{
  const xml = '<url><loc>https://sharpflowhq.com/nba/</loc><lastmod>2026-12-09T23:00:00.000Z</lastmod></url>'
    + '<url><loc>https://sharpflowhq.com/nba/2026-06-03/</loc><lastmod>2026-12-01T10:00:00.000Z</lastmod></url>'
    + '<url><loc>https://example.com/x/</loc><lastmod>2026-12-09T23:00:00.000Z</lastmod></url>';
  eq(changedUrls(xml, Date.parse('2026-12-09T22:00:00Z')), ['https://sharpflowhq.com/nba/'], 'IndexNow window');
  const pub = (f) => fileURLToPath(new URL(`../public/${f}`, import.meta.url));
  ok(existsSync(pub(`${INDEXNOW_KEY}.txt`)) && readFileSync(pub(`${INDEXNOW_KEY}.txt`), 'utf8').trim() === INDEXNOW_KEY, 'IndexNow key file served from public/');
  ok(readFileSync(pub('robots.txt'), 'utf8').includes('Sitemap: https://sharpflowhq.com/sitemap.xml'), 'robots.txt points at the sitemap');
}

// ── Beat the Sharps on the free pages ──
const contest = { week: { number: 1, label: 'Week of Dec 7' }, line: { units: -0.96, record: '29-28' }, qualified: 4, beating: 1, entries: [{ h: 'sharp-flow-dale', rank: 1, u: 3.2, rec: '5-2' }] };
const cb = contestBlock(contest);
ok(cb.includes('Beat the Sharps') && cb.includes('week 1'), 'contest heading');
ok(cb.includes('sharp-flow-dale leads at +3.2 units (5-2)'), 'leader named');
ok(cb.includes('1 of 4 ranked members are ahead of the line'), 'ahead of the line');
eq(contestBlock(null), '', 'no board, no block');
ok(contestBlock({ ...contest, entries: [] }).includes('The line this week (Week of Dec 7)'), 'line without a leader');

rmSync(root, { recursive: true, force: true });
console.log(`testPublicPages: ${n} checks passed`);
