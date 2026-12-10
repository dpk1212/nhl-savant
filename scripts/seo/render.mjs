/**
 * HTML for the public pages. Pure string templates, no I/O.
 *
 * Every page carries two tokens, UPDATED_ISO and UPDATED_HUMAN, that the
 * builder fills in after hashing the page. The hash ignores the time, so a
 * page whose content did not change keeps its previous "Updated" time.
 */
import {
  BRAND, FREEZE_MINUTES, GA_MEASUREMENT_ID, MARKET_LABEL, OLD_HOSTS, RECORD_START, SITE_ORIGIN,
  SPORT_ORDER, X_HANDLE, X_URL, sportMeta,
} from './config.mjs';

export const UPDATED_ISO = '__SF_UPDATED_ISO__';
export const UPDATED_HUMAN = '__SF_UPDATED_HUMAN__';
export const CONTENT_HASH = '__SF_CONTENT_HASH__';
export const UPDATED_TIME = '__SF_UPDATED_TIME__';

export const HOW_IT_PUBLISHES = `${BRAND} follows the money of bettors with long winning records. Members see every play on the live board before it locks, ${FREEZE_MINUTES} minutes before the start. These pages show one free read per sport each day, how many proven bettors are on every other game, and every play with its price and units once the game begins. Every play is graded after the final, losses included.`;

const NAV_SPORTS = ['NBA', 'NHL', 'NFL', 'CBB', 'CFB', 'MLB'];

// ─── Formatting ──────────────────────────────────────────────────────────

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const noon = (d) => new Date(`${d}T12:00:00Z`);

export function longDate(d) {
  return noon(d).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}
export function shortDate(d) {
  return noon(d).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
}
export function monthDay(d) {
  return noon(d).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
}
export function monthName(ym) {
  return noon(`${ym}-15`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
}
export function timeET(ms) {
  return `${new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })} ET`;
}
export function humanUpdated(ms) {
  const d = new Date(ms);
  const day = d.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' });
  return `${timeET(ms)}, ${day}`;
}

export function odds(o) {
  if (!Number.isFinite(o)) return '';
  return o > 0 ? `+${o}` : `${o}`;
}
const trim = (n) => String(Math.round(n * 100) / 100);
export function unitsText(u) {
  return `${trim(u)} unit${Math.abs(u) === 1 ? '' : 's'}`;
}
export function signedUnits(u) {
  const r = Math.round(u * 100) / 100;
  return `${r > 0 ? '+' : r < 0 ? '-' : ''}${trim(Math.abs(r))} units`;
}
function signedShort(u) {
  const r = Math.round(u * 100) / 100;
  return `${r > 0 ? '+' : r < 0 ? '-' : ''}${trim(Math.abs(r))}u`;
}
const pct = (v) => (v == null ? '—' : `${v}%`);

export function matchup(p) {
  const m = sportMeta(p.sport);
  if (!p.away && !p.home) return '';
  return `${p.away || 'TBD'} ${m?.sep || '@'} ${p.home || 'TBD'}`;
}

export function selection(p) {
  const team = p.team || '';
  if (p.marketType === 'spread') {
    return Number.isFinite(p.line) ? `${team} ${p.line > 0 ? '+' : ''}${p.line}` : `${team} spread`;
  }
  if (p.marketType === 'total') return team;
  return `${team} moneyline`;
}

/** "Knicks moneyline at -138 (2 units)" */
export function playSentence(p) {
  const price = odds(p.odds);
  return `${selection(p)}${price ? ` at ${price}` : ''} (${unitsText(p.units)})`;
}

export function recordSentence(t) {
  if (!t || t.n === 0) return null;
  return `${t.record}, ${signedUnits(t.profit)}`;
}

function resultCell(p) {
  if (p.outcome === 'WIN') return `<span class="r win">Won ${esc(signedShort(p.profit))}</span>`;
  if (p.outcome === 'LOSS') return `<span class="r loss">Lost ${esc(signedShort(p.profit))}</span>`;
  if (p.outcome === 'PUSH') return '<span class="r push">Push</span>';
  return '<span class="r open">In play</span>';
}

/** "4 proven bettors on that side, none against" */
function countsPhrase(g, sideWord) {
  const f = g.provenFor;
  const a = g.provenAgainst;
  if (!Number.isFinite(f)) return null;
  const n = (x) => `${x} proven bettor${x === 1 ? '' : 's'}`;
  const against = !Number.isFinite(a) ? '' : a === 0 ? (sideWord ? ', none against' : ', none on the other') : `, ${a} ${sideWord ? 'against' : 'on the other'}`;
  return `${n(f)} on ${sideWord || 'one side'}${against}`;
}

/** Sentence for the free read on a board game. */
export function freeReadSentence(g) {
  const sel = selection(g.read);
  const counts = countsPhrase(g, 'that side');
  const state = g.locked
    ? `It locked at ${timeET(g.lockMs)}; the price and units go up when the game starts.`
    : `It is a lean, not a locked play, and can still change before it locks at ${timeET(g.lockMs)}.`;
  return `Proven money leans ${sel} in ${matchup(g)}${counts ? `, with ${counts}` : ''} (updated ${UPDATED_TIME}). ${state}`;
}

function boardGameLine(g) {
  if (g.read) return `<li><b>Free read: ${esc(selection(g.read))}</b> in ${esc(matchup(g))}. ${esc(countsPhrase(g, 'that side') ? `${countsPhrase(g, 'that side')}. ` : '')}${g.locked ? `Locked at ${esc(timeET(g.lockMs))}.` : `Lean until it locks at ${esc(timeET(g.lockMs))}.`} Starts ${esc(timeET(g.commenceMs))}.</li>`;
  const c = countsPhrase(g, null);
  return `<li>${esc(matchup(g))}: ${esc(c ? `${c}` : 'sharp money on the board')}. ${g.locked ? `Locked at ${esc(timeET(g.lockMs))}` : `Locks at ${esc(timeET(g.lockMs))}`}; side on the live board. Starts ${esc(timeET(g.commenceMs))}.</li>`;
}

export const sportPath = (code) => `/${sportMeta(code).slug}/`;
export const dayPath = (code, date) => `/${sportMeta(code).slug}/${date}/`;
const boardUrl = (ref) => `${SITE_ORIGIN}/?ref=${encodeURIComponent(ref)}`;

// ─── Shared chrome ───────────────────────────────────────────────────────

const CSS = `
:root{--bg:#0A0E27;--panel:#11163a;--line:#232a57;--text:#e9ecf5;--muted:#a3abc8;--gold:#F5B82E;--win:#22c55e;--loss:#f87171}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.6 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--gold)}
.wrap{max-width:920px;margin:0 auto;padding:0 18px}
header.top{border-bottom:1px solid var(--line)}
header.top .wrap{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding-top:12px;padding-bottom:12px}
.brand{display:flex;align-items:center;gap:8px;color:var(--text);text-decoration:none;font-weight:800;letter-spacing:.01em}
.brand svg{width:28px;height:28px}
nav.sports{display:flex;gap:12px;flex-wrap:wrap;font-size:14px;flex:1}
nav.sports a{color:var(--muted);text-decoration:none}
nav.sports a:hover{color:var(--text)}
.btn{display:inline-block;background:var(--gold);color:#0A0E27;font-weight:700;text-decoration:none;border-radius:8px;padding:8px 14px;font-size:14px}
main{padding:22px 0 40px}
h1{font-size:30px;line-height:1.2;margin:6px 0 6px}
h2{font-size:20px;margin:34px 0 10px}
.updated{color:var(--muted);font-size:14px;margin:0 0 16px}
.lead{font-size:18px;background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:10px;padding:14px 16px}
table{width:100%;border-collapse:collapse;font-size:15px}
th,td{text-align:left;padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600;font-size:13px;text-transform:uppercase;letter-spacing:.04em}
td.num,th.num{text-align:right;white-space:nowrap}
.scroll{overflow-x:auto}
.r{font-weight:700;white-space:nowrap}.win{color:var(--win)}.loss{color:var(--loss)}.push,.open{color:var(--muted)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
.tile{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.tile b{display:block;font-size:22px}
.tile span{color:var(--muted);font-size:14px}
ul.plain{padding-left:18px}
ul.days{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:6px 16px}
dl dt{font-weight:700;margin-top:14px}dl dd{margin:4px 0 0}
.cta{margin-top:34px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px}
.cta p{margin:0 0 12px}
footer.bottom{border-top:1px solid var(--line);color:var(--muted);font-size:13px;padding:18px 0 30px}
footer.bottom a{color:var(--muted)}
.crumbs{font-size:14px;color:var(--muted)}.crumbs a{color:var(--muted)}
nav.sports a{white-space:nowrap}
@media(max-width:760px){header.top .btn{margin-left:auto}nav.sports{order:3;flex-basis:100%;flex-wrap:nowrap;overflow-x:auto;gap:16px;padding-bottom:2px}}
@media(max-width:560px){h1{font-size:24px}.lead{font-size:16px}th,td{padding:8px 5px;font-size:14px}}
`.replace(/\n/g, '');

const FIN = '<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" rx="22" fill="#F5B82E"/><path d="M19 78 C25 51 43 28.3 79 24 C61 32.6 56.2 59.6 69.4 78 Z" fill="#0A0E27"/></svg>';

// Old address: send people to the same page on sharpflowhq.com, as the
// app's index.html does. ?nomove=1 stays put.
const MOVE_SCRIPT = `<script>(function(){var h=${JSON.stringify(Object.fromEntries(OLD_HOSTS.map((x) => [x, 1])))};var l=location;if(h[l.hostname]&&!/(^|[?&])nomove=1(&|$)/.test(l.search)){l.replace(${JSON.stringify(SITE_ORIGIN)}+l.pathname+l.search+l.hash)}})();</script>`;

// Same GA4 property as the app. content_group separates these pages in
// reports; open_live_board records which page sent someone to the board.
const GA_SCRIPT = GA_MEASUREMENT_ID
  ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(GA_MEASUREMENT_ID)},{content_group:'Public pages'});document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href*="?ref=seo"]');if(a){gtag('event','open_live_board',{source_page:location.pathname,link_ref:new URL(a.href).searchParams.get('ref')})}});</script>`
  : '';

function orgLd() {
  return {
    '@type': 'Organization',
    '@id': `${SITE_ORIGIN}/#org`,
    name: BRAND,
    alternateName: ['SharpFlowHQ', 'Sharp Flow HQ', 'NHL Savant'],
    url: `${SITE_ORIGIN}/`,
    logo: `${SITE_ORIGIN}/icons/icon-512.png`,
    sameAs: [X_URL],
  };
}

function breadcrumbLd(crumbs) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${SITE_ORIGIN}${c.path}` })),
  };
}

function faqLd(faq) {
  return {
    '@type': 'FAQPage',
    mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  };
}

function eventsLd(plays) {
  const seen = new Set();
  const out = [];
  for (const p of plays) {
    if (!Number.isFinite(p.commenceMs) || !p.away || !p.home) continue;
    const key = `${p.sport}|${p.away}|${p.home}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const m = sportMeta(p.sport);
    out.push({
      '@type': 'SportsEvent',
      name: matchup(p),
      startDate: new Date(p.commenceMs).toISOString(),
      sport: m?.long,
      awayTeam: { '@type': 'SportsTeam', name: p.away },
      homeTeam: { '@type': 'SportsTeam', name: p.home },
    });
  }
  return out;
}

function layout({ path, title, description, h1, body, crumbs = [], ld = [], ogType = 'website' }) {
  const url = `${SITE_ORIGIN}${path}`;
  const graph = [
    orgLd(),
    {
      '@type': 'WebPage',
      '@id': url,
      url,
      name: title,
      description,
      inLanguage: 'en-US',
      dateModified: UPDATED_ISO,
      isPartOf: { '@type': 'WebSite', '@id': `${SITE_ORIGIN}/#site`, name: BRAND, url: `${SITE_ORIGIN}/` },
      publisher: { '@id': `${SITE_ORIGIN}/#org` },
    },
    ...(crumbs.length ? [breadcrumbLd(crumbs)] : []),
    ...ld,
  ];
  const navLinks = NAV_SPORTS.map((c) => `<a href="${sportPath(c)}">${esc(sportMeta(c).name)}</a>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large">
<meta name="sf-content-hash" content="${CONTENT_HASH}">
<meta name="sf-updated" content="${UPDATED_ISO}">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${SITE_ORIGIN}/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@${X_HANDLE}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="/icons/icon-192.png" sizes="192x192" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#0A0E27">
${MOVE_SCRIPT}
${GA_SCRIPT}
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>
<style>${CSS}</style>
</head>
<body>
<header class="top"><div class="wrap">
<a class="brand" href="/picks/">${FIN}<span>${BRAND}</span></a>
<nav class="sports" aria-label="Sports"><a href="/picks/">Today</a>${navLinks}<a href="/record/">Record</a></nav>
<a class="btn" href="${boardUrl(`seo_nav${path.replace(/\//g, '_')}`)}">Live board</a>
</div></header>
<main><div class="wrap">
${crumbs.length > 1 ? `<div class="crumbs">${crumbs.map((c, i) => (i < crumbs.length - 1 ? `<a href="${c.path}">${esc(c.name)}</a>` : esc(c.name))).join(' / ')}</div>` : ''}
<h1>${esc(h1)}</h1>
<p class="updated">Updated <time datetime="${UPDATED_ISO}">${UPDATED_HUMAN}</time></p>
${body}
</div></main>
<footer class="bottom"><div class="wrap">
<p>${HOW_IT_PUBLISHES} ${BRAND} is not a sportsbook and does not take bets. For information and entertainment only; this is not betting advice.</p>
<p>21+. If you or someone you know has a gambling problem, call 1-800-GAMBLER.</p>
<p><a href="/picks/">Today's picks</a> · <a href="/record/">Record</a> · <a href="/about/">About</a> · <a href="${X_URL}">@${X_HANDLE} on X</a> · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a></p>
</div></footer>
</body>
</html>
`;
}

// ─── Blocks ──────────────────────────────────────────────────────────────

function playsTable(plays, { showSport = false, showTime = true } = {}) {
  const rows = plays.map((p) => `<tr>
${showTime ? `<td>${Number.isFinite(p.commenceMs) ? esc(timeET(p.commenceMs)) : ''}</td>` : ''}${showSport ? `<td>${esc(sportMeta(p.sport).name)}</td>` : ''}<td>${esc(matchup(p))}</td><td><b>${esc(selection(p))}</b></td><td class="num">${esc(odds(p.odds))}</td><td class="num">${esc(trim(p.units))}u</td><td class="num">${resultCell(p)}</td>
</tr>`).join('\n');
  return `<div class="scroll"><table>
<thead><tr>${showTime ? '<th>Start</th>' : ''}${showSport ? '<th>Sport</th>' : ''}<th>Game</th><th>Play</th><th class="num">Price</th><th class="num">Units</th><th class="num">Result</th></tr></thead>
<tbody>
${rows}
</tbody></table></div>`;
}

const hiddenSides = (board) => board.filter((g) => !g.read).length;

function boardList(board) {
  return `<ul class="plain">${board.map(boardGameLine).join('')}</ul>`;
}

/** Lead sentences for one sport on one day: free read, board, started plays. */
function sportDayLead(m, dateLong, plays, board) {
  const parts = [];
  const reads = board.filter((g) => g.read);
  const others = board.filter((g) => !g.read);
  for (const g of reads) parts.push(`Free ${m.long} read for ${dateLong}: ${freeReadSentence(g)}`);
  if (others.length) {
    parts.push(`${others.length}${reads.length ? ' more' : ''} ${m.long} game${others.length === 1 ? ' has' : 's have'} sharp money on the board; members see ${others.length === 1 ? 'the side' : 'every side'} on the live board, and each play locks ${FREEZE_MINUTES} minutes before ${m.start}.`);
  }
  if (plays.length) {
    parts.push(`${plays.length} ${m.long} play${plays.length === 1 ? ' has' : 's have'} started: ${playsSummary(plays)}.`);
  }
  if (!parts.length) parts.push(`${BRAND} has no ${m.long} plays on the board for ${dateLong}.`);
  return parts.join(' ');
}

function recordTiles(r) {
  const tile = (label, t) => (t && t.n ? `<div class="tile"><span>${esc(label)}</span><b>${esc(t.record)}</b><span>${esc(signedUnits(t.profit))} · ROI ${esc(pct(t.roi))}</span></div>` : '');
  return `<div class="tiles">${tile(`Since ${monthDay(RECORD_START)}`, r.all)}${tile('Last 30 days', r.l30)}${tile('Last 7 days', r.l7)}</div>`;
}

function marketTable(byMarket) {
  const rows = Object.entries(byMarket || {}).map(([mt, t]) => `<tr><td>${esc(MARKET_LABEL[mt] || mt)}</td><td>${esc(t.record)}</td><td class="num">${esc(signedUnits(t.profit))}</td><td class="num">${esc(pct(t.roi))}</td></tr>`).join('');
  if (!rows) return '';
  return `<div class="scroll"><table><thead><tr><th>Market</th><th>Record</th><th class="num">Profit</th><th class="num">ROI</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function cta(ref, line) {
  return `<section class="cta"><p>${esc(line)} Members see the live board before lock, get an alert when a play locks, and can open the betting history behind every play. The first week is free.</p><a class="btn" href="${boardUrl(ref)}">Open the live board</a></section>`;
}

/** This week's Beat the Sharps: the line, the leader, how many are ahead. */
export function contestBlock(c) {
  if (!c || !c.week || !c.line) return '';
  const lead = (c.entries || []).find((r) => r.rank === 1);
  const parts = [`Members race ${BRAND}'s own plays every week, Monday to Sunday. The line this week (${c.week.label}) is ${BRAND} at ${signedUnits(c.line.units)}${c.line.record ? ` (${c.line.record})` : ''}.`];
  if (lead) parts.push(`${lead.h} leads at ${signedUnits(lead.u)} (${lead.rec}).`);
  if (c.qualified) parts.push(`${c.beating} of ${c.qualified} ranked member${c.qualified === 1 ? ' is' : 's are'} ahead of the line.`);
  return `<h2>Beat the Sharps \u00b7 week ${esc(String(c.week.number))}</h2><p>${esc(parts.join(' '))}</p>`;
}

function faqBlock(faq) {
  return `<h2>Questions</h2><dl>${faq.map((f) => `<dt>${esc(f.q)}</dt><dd>${esc(f.a)}</dd>`).join('')}</dl>`;
}

function listJoin(items, sep = ';') {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(`${sep} `)}${sep} and ${items[items.length - 1]}`;
}

function playsSummary(plays, max = 6) {
  const parts = plays.slice(0, max).map(playSentence);
  const more = plays.length - parts.length;
  if (more > 0) parts.push(`${more} more`);
  return listJoin(parts);
}

function dayResultSentence(plays) {
  const graded = plays.filter((p) => p.outcome);
  if (!graded.length) return null;
  let w = 0, l = 0, pu = 0, profit = 0;
  for (const p of graded) {
    if (p.outcome === 'WIN') w++; else if (p.outcome === 'LOSS') l++; else pu++;
    profit += p.profit;
  }
  return { record: `${w}-${l}${pu ? `-${pu}` : ''}`, profit: Math.round(profit * 100) / 100, graded: graded.length, total: plays.length };
}

// ─── Pages ───────────────────────────────────────────────────────────────

/**
 * Sport page (/nba/). Today's free read and board, started plays,
 * yesterday's results, the record and links to recent days.
 */
export function sportHubPage({ code, today, yesterday, todayPlays, board, yesterdayPlays, record, recentDays, nextBoard }) {
  const m = sportMeta(code);
  const path = sportPath(code);
  const rec = record || { all: { n: 0 }, l7: { n: 0 }, l30: { n: 0 }, byMarket: {} };
  const dateLong = longDate(today);

  const leadParts = [sportDayLead(m, dateLong, todayPlays, board)];
  if (!todayPlays.length && !board.length && nextBoard) {
    leadParts.push(`The next ${m.name} play on the board locks ${shortDate(nextBoard.date)} at ${timeET(nextBoard.lockMs)}.`);
  }
  const r30 = recordSentence(rec.l30);
  const r7 = recordSentence(rec.l7);
  if (r30 || r7) {
    leadParts.push(`${m.name} record: ${[r7 && `last 7 days ${r7}`, r30 && `last 30 days ${r30}`].filter(Boolean).join('; ')}.`);
  }
  const lead = leadParts.join(' ');

  const yRes = dayResultSentence(yesterdayPlays);
  const description = `${m.name} picks for ${shortDate(today)} from ${BRAND}: a free sharp money read, how many proven bettors are on every game, and each play with price and units once it starts. Graded results and the ${m.name} record, losses included.`;

  const recentList = recentDays.length
    ? `<h2>Recent ${esc(m.name)} days</h2><ul class="days">${recentDays.map((d) => `<li><a href="${dayPath(code, d.date)}">${esc(shortDate(d.date))}</a>: ${esc(d.summary)}</li>`).join('')}</ul>`
    : '';

  const recordLine = rec.all.n
    ? `${BRAND}'s ${m.name} plays are ${rec.all.record}, ${signedUnits(rec.all.profit)} since ${monthDay(RECORD_START)}${rec.all.roi != null ? ` (${rec.all.roi}% ROI)` : ''}${rec.l7.n ? `. Over the last 7 days they are ${rec.l7.record}, ${signedUnits(rec.l7.profit)}` : ''}.`
    : `${BRAND} has no graded ${m.name} plays since ${monthDay(RECORD_START)} yet.`;

  const faq = [
    { q: `What are ${BRAND}'s ${m.name} picks today?`, a: lead },
    { q: `When do ${BRAND} ${m.name} plays lock?`, a: `${FREEZE_MINUTES} minutes before ${m.start}. Until then a side can still change as sharp money moves. Members see every side on the live board before lock and get an alert when it locks. This page shows one free read a day, the proven-bettor counts on every game, and each play with its price and units once the game starts.` },
    { q: `What is ${BRAND}'s ${m.name} record?`, a: recordLine },
  ];

  const body = `
<p class="lead">${esc(lead)}</p>
${board.length ? `<h2>On the board today</h2><p>Games with proven money on them. The free read shows its side; members see every side, price and units before lock.</p>${boardList(board)}` : ''}
${todayPlays.length ? `<h2>${esc(m.name)} plays that have started</h2>${playsTable(todayPlays)}` : ''}
${todayPlays.length || board.length ? `<p><a href="${dayPath(code, today)}">${esc(m.name)} picks for ${esc(monthDay(today))}</a></p>` : ''}
${yesterdayPlays.length ? `<h2>Yesterday: ${esc(shortDate(yesterday))}${yRes ? `, ${esc(yRes.record)}, ${esc(signedUnits(yRes.profit))}` : ''}</h2>${playsTable(yesterdayPlays)}<p><a href="${dayPath(code, yesterday)}">All ${esc(m.name)} results for ${esc(monthDay(yesterday))}</a></p>` : ''}
<h2>${esc(m.name)} record</h2>
<p>${esc(recordLine)} Every staked play counts, graded after the final. Plays that were cancelled before lock do not.</p>
${recordTiles(rec)}
${marketTable(rec.byMarket)}
<p><a href="/record/">Full record across every sport</a></p>
${recentList}
<h2>How ${esc(BRAND)} picks ${esc(m.long)} games</h2>
<p>${esc(BRAND)} does not handicap games. It tracks a group of bettors with long, verified winning records in ${esc(m.long)} and follows where their money goes. When enough proven money lands on one side, and the bettors on the other side are weaker, the play goes on the board. The play locks ${FREEZE_MINUTES} minutes before ${esc(m.start)}.</p>
${faqBlock(faq)}
${cta(`seo_${m.slug}`, hiddenSides(board) ? `${hiddenSides(board)} more ${m.name} side${hiddenSides(board) === 1 ? ' is' : 's are'} on the live board right now.` : `Every ${m.name} side is on the live board before it locks.`)}
`;

  const title = `${m.name} Picks Today (${shortDate(today)}): Sharp Money Plays & Record | ${BRAND}`;
  return {
    path,
    html: layout({
      path, title, description, h1: `${m.name} picks for ${dateLong}`, body,
      crumbs: [{ name: 'Today', path: '/picks/' }, { name: m.name, path }],
      ld: [faqLd(faq), ...eventsLd([...board, ...todayPlays])],
    }),
  };
}

/** One sport, one date (/nba/2026-12-09/). Permanent. */
export function sportDayPage({ code, date, today, plays, board = [], prevDate, nextDate }) {
  const m = sportMeta(code);
  const path = dayPath(code, date);
  const dateLong = longDate(date);
  const isToday = date === today;
  const res = dayResultSentence(plays);

  let lead;
  if (isToday) {
    lead = sportDayLead(m, dateLong, plays, board);
  } else {
    lead = `${BRAND} published ${plays.length} ${m.name} play${plays.length === 1 ? '' : 's'} for ${dateLong}`;
    lead += res ? ` and went ${res.record}, ${signedUnits(res.profit)}${res.graded < res.total ? ` with ${res.total - res.graded} still to be graded` : ''}.` : '.';
    lead += ` The plays were ${playsSummary(plays, 8)}.`;
  }

  const title = isToday
    ? `${m.name} Picks for ${monthDay(date)} | ${BRAND}`
    : `${m.name} Picks ${monthDay(date)}: Results${res ? ` ${res.record}, ${signedShort(res.profit)}` : ''} | ${BRAND}`;
  const description = isToday
    ? `${m.name} picks for ${dateLong}: a free sharp money read, proven-bettor counts on every game, and each play with price and units once it starts.`
    : `Every ${m.name} play ${BRAND} published for ${dateLong}, with price, units and result${res ? `: ${res.record}, ${signedUnits(res.profit)}` : ''}.`;

  const nav = [
    prevDate ? `<a href="${dayPath(code, prevDate)}">← ${esc(shortDate(prevDate))}</a>` : '',
    `<a href="${sportPath(code)}">${esc(m.name)} picks today</a>`,
    nextDate ? `<a href="${dayPath(code, nextDate)}">${esc(shortDate(nextDate))} →</a>` : '',
  ].filter(Boolean).join(' · ');

  const body = `
<p class="lead">${esc(lead)}</p>
${board.length ? `<h2>On the board</h2>${boardList(board)}` : ''}
${plays.length ? `<h2>${isToday ? 'Plays that have started' : 'Plays and results'}</h2>${playsTable(plays)}` : ''}
<p>Prices are the price at lock. Units are the stake ${esc(BRAND)} published; a win pays the profit shown, a loss costs the units.</p>
<p>${nav}</p>
${cta(`seo_${m.slug}_day`, `Every ${m.name} play is posted on the live board before it locks.`)}
`;
  return {
    path,
    html: layout({
      path, title, description, h1: `${m.name} picks for ${dateLong}${isToday ? '' : ': results'}`, body,
      crumbs: [{ name: 'Today', path: '/picks/' }, { name: m.name, path: sportPath(code) }, { name: monthDay(date), path }],
      ld: eventsLd([...board, ...plays]),
      ogType: 'article',
    }),
  };
}

/** All sports today (/picks/). */
export function picksHubPage({ today, yesterday, playsBySport, boardBySport, yesterdayBySport, record, sportsWithPages, contest = null }) {
  const path = '/picks/';
  const dateLong = longDate(today);
  const codes = SPORT_ORDER.filter((c) => sportsWithPages.includes(c));
  const lockedTotal = codes.reduce((s, c) => s + (playsBySport[c]?.length || 0), 0);
  const boardTotal = codes.reduce((s, c) => s + (boardBySport[c]?.length || 0), 0);
  const activeNames = codes.filter((c) => playsBySport[c]?.length || boardBySport[c]?.length).map((c) => sportMeta(c).long);

  const reads = codes.flatMap((c) => (boardBySport[c] || []).filter((g) => g.read));
  const parts = [];
  if (boardTotal) {
    parts.push(`${boardTotal} game${boardTotal === 1 ? ' has' : 's have'} sharp money on the ${BRAND} board for ${dateLong}${activeNames.length ? ` across ${listJoin(activeNames, ',')}` : ''}.`);
  }
  if (reads.length) {
    parts.push(`Today's free reads: ${listJoin(reads.map((g) => `${selection(g.read)} (${sportMeta(g.sport).name}, ${matchup(g)}${Number.isFinite(g.provenFor) ? `, ${g.provenFor} proven for, ${g.provenAgainst ?? 0} against` : ''})`))}, updated ${UPDATED_TIME}. Each is a lean until it locks ${FREEZE_MINUTES} minutes before the start.`);
  }
  if (lockedTotal) parts.push(`${lockedTotal} play${lockedTotal === 1 ? ' has' : 's have'} started and ${lockedTotal === 1 ? 'is' : 'are'} listed with price and units.`);
  if (!parts.length) parts.push(`Nothing is on the ${BRAND} board yet for ${dateLong}.`);
  const r = recordSentence(record.l30);
  if (r) parts.push(`Across every sport, ${BRAND} is ${r} over the last 30 days and ${record.all.record}, ${signedUnits(record.all.profit)} since ${monthDay(RECORD_START)}.`);
  const lead = parts.join(' ');

  const sections = codes.map((c) => {
    const m = sportMeta(c);
    const plays = playsBySport[c] || [];
    const board = boardBySport[c] || [];
    if (!plays.length && !board.length) return '';
    return `<h2><a href="${sportPath(c)}">${esc(m.name)}</a></h2>
${board.length ? boardList(board) : ''}
${plays.length ? playsTable(plays) : ''}`;
  }).join('\n');

  const yRows = codes.map((c) => {
    const res = dayResultSentence(yesterdayBySport[c] || []);
    return res ? `<tr><td><a href="${dayPath(c, yesterday)}">${esc(sportMeta(c).name)}</a></td><td>${esc(res.record)}</td><td class="num">${esc(signedUnits(res.profit))}</td></tr>` : '';
  }).join('');

  const sportLinks = codes.map((c) => {
    const t = record.sports[c]?.l30;
    return `<li><a href="${sportPath(c)}">${esc(sportMeta(c).name)} picks</a>${t?.n ? `: last 30 days ${esc(t.record)}, ${esc(signedUnits(t.profit))}` : ''}</li>`;
  }).join('');

  const body = `
<p class="lead">${esc(lead)}</p>
${sections || '<p>Nothing is on the board yet today. Plays usually appear through the afternoon and lock before each game.</p>'}
${yRows ? `<h2>Yesterday's results (${esc(shortDate(yesterday))})</h2><div class="scroll"><table><thead><tr><th>Sport</th><th>Record</th><th class="num">Profit</th></tr></thead><tbody>${yRows}</tbody></table></div>` : ''}
<h2>Record</h2>
${recordTiles(record)}
<p><a href="/record/">Full record by sport, market and month</a></p>
${contestBlock(contest)}
<h2>Picks by sport</h2>
<ul class="plain">${sportLinks}</ul>
${cta('seo_picks', boardTotal > reads.length ? `${boardTotal - reads.length} more side${boardTotal - reads.length === 1 ? ' is' : 's are'} on the live board right now.` : 'Every side is on the live board before it locks.')}
`;
  return {
    path,
    html: layout({
      path,
      title: `Sharp Money Picks Today (${shortDate(today)}): Free Reads & Record | ${BRAND}`,
      description: `${BRAND} picks for ${shortDate(today)}: a free sharp money read per sport, proven-bettor counts on every game, plays with price and units once they start, and the full record.`,
      h1: `Sharp money picks for ${dateLong}`,
      body,
      crumbs: [{ name: 'Today', path }],
      ld: eventsLd(codes.flatMap((c) => [...(boardBySport[c] || []), ...(playsBySport[c] || [])])),
    }),
  };
}

/** /record/ */
export function recordPage({ record, sportsWithPages, contest = null }) {
  const path = '/record/';
  const a = record.all;
  const lead = a.n
    ? `Since ${monthDay(RECORD_START)}, ${BRAND}'s staked plays are ${a.record}${a.winPct != null ? ` (${a.winPct}% wins)` : ''}, ${signedUnits(a.profit)} on ${trim(a.units)} units risked${a.roi != null ? `, a ${a.roi}% return` : ''}. Over the last 30 days they are ${recordSentence(record.l30) || 'not yet graded'}, and over the last 7 days ${recordSentence(record.l7) || 'not yet graded'}.`
    : `No graded plays since ${monthDay(RECORD_START)} yet.`;

  const codes = SPORT_ORDER.filter((c) => record.sports[c]);
  const sportRows = codes.map((c) => {
    const s = record.sports[c];
    const link = sportsWithPages.includes(c) ? `<a href="${sportPath(c)}">${esc(sportMeta(c).name)}</a>` : esc(sportMeta(c).name);
    return `<tr><td>${link}</td><td>${esc(s.all.record)}</td><td class="num">${esc(signedUnits(s.all.profit))}</td><td class="num">${esc(pct(s.all.roi))}</td><td>${s.l30.n ? esc(s.l30.record) : '—'}</td><td class="num">${s.l30.n ? esc(signedUnits(s.l30.profit)) : '—'}</td></tr>`;
  }).join('');

  const monthRows = record.months.map((mo) => `<tr><td>${esc(monthName(mo.month))}</td><td>${esc(mo.record)}</td><td class="num">${esc(signedUnits(mo.profit))}</td><td class="num">${esc(pct(mo.roi))}</td></tr>`).join('');

  const body = `
<p class="lead">${esc(lead)}</p>
${recordTiles(record)}
<h2>By sport</h2>
<div class="scroll"><table><thead><tr><th>Sport</th><th>Since ${esc(monthDay(RECORD_START))}</th><th class="num">Profit</th><th class="num">ROI</th><th>Last 30 days</th><th class="num">Profit</th></tr></thead><tbody>${sportRows}</tbody></table></div>
<h2>By market</h2>
${marketTable(record.byMarket)}
<h2>By month</h2>
<div class="scroll"><table><thead><tr><th>Month</th><th>Record</th><th class="num">Profit</th><th class="num">ROI</th></tr></thead><tbody>${monthRows}</tbody></table></div>
<h2>What counts</h2>
<ul class="plain">
<li>Every play ${esc(BRAND)} staked since ${esc(monthDay(RECORD_START))}, when the current model went live, graded after the final.</li>
<li>Losses count in full. A win counts the profit at the price at lock.</li>
<li>Plays cancelled before lock, and sides tracked without a stake, are left out.</li>
<li>Each sport page links to every day's plays and results, so any day can be checked play by play.</li>
</ul>
${contestBlock(contest)}
${cta('seo_record', 'The record updates as games are graded.')}
`;
  return {
    path,
    html: layout({
      path,
      title: `${BRAND} Betting Record: ${a.n ? `${a.record}, ${signedShort(a.profit)} since ${shortDate(RECORD_START)}` : 'every play graded'} | ${BRAND}`,
      description: `${BRAND}'s full betting record since ${monthDay(RECORD_START)}, by sport, market and month. Every staked play is graded after the final, losses included.`,
      h1: `${BRAND} betting record`,
      body,
      crumbs: [{ name: 'Today', path: '/picks/' }, { name: 'Record', path }],
    }),
  };
}

/** /about/ */
export function aboutPage({ record }) {
  const path = '/about/';
  const a = record.all;
  const recLine = a.n ? ` Since ${monthDay(RECORD_START)} its staked plays are ${a.record}, ${signedUnits(a.profit)}.` : '';
  const lead = `${BRAND} (sharpflowhq.com) tracks bettors who have beaten the market for a long time and shows where their money goes before games start. Every play is graded after the final, losses included.${recLine}`;
  const faq = [
    { q: `What is ${BRAND}?`, a: lead },
    { q: `Who runs ${BRAND}?`, a: `${BRAND} is run by Dale, who posts as @${X_HANDLE} on X. It started in November 2025 as NHL Savant, a hockey model, and became ${BRAND} in December 2026 as it grew to cover more sports.` },
    { q: `Is ${BRAND} a sportsbook?`, a: `No. ${BRAND} does not take bets. It publishes information about where proven bettors are putting their money.` },
    { q: `Is ${BRAND} the same as "Sharp Flow Analytics"?`, a: `No. ${BRAND} is sharpflowhq.com and @${X_HANDLE} on X. Other tipster profiles with similar names are not connected to it.` },
  ];
  const body = `
<p class="lead">${esc(lead)}</p>
<h2>How it works</h2>
<p>${esc(BRAND)} does not handicap games or build power ratings. It watches the bets of a group of accounts with long, verified winning records, sport by sport and market by market. When enough of that proven money agrees on one side, and the money on the other side comes from weaker bettors, the side goes on the board.</p>
<p>Sharp money moves through the day, so the board can change until ${FREEZE_MINUTES} minutes before the start, when the play locks. After the game it is graded and added to the record.</p>
<h2>What is public</h2>
<ul class="plain">
<li><a href="/picks/">One free read per sport each day</a>, and how many proven bettors are on every other game on the board.</li>
<li>Every play with its price and units once the game starts.</li>
<li>Every past day's plays and results, on each sport page.</li>
<li><a href="/record/">The full record</a> by sport, market and month.</li>
</ul>
<p>Members see every side on the live board before lock with its price and units, get an alert when a play locks, and can open the betting history of the accounts behind each play.</p>
${faqBlock(faq)}
${cta('seo_about', 'Start with today\'s board.')}
`;
  return {
    path,
    html: layout({
      path,
      title: `About ${BRAND}: Follow Winning Bettors' Money | ${BRAND}`,
      description: `What ${BRAND} is, how it picks plays by following bettors with long winning records, and what is published for free.`,
      h1: `About ${BRAND}`,
      body,
      crumbs: [{ name: 'Today', path: '/picks/' }, { name: 'About', path }],
      ld: [faqLd(faq)],
      ogType: 'website',
    }),
  };
}
