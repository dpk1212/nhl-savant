/**
 * Machine-readable companions to the public pages: sitemap.xml, llms.txt
 * and api/llm-context.json. Same numbers and the same visibility rules as
 * the HTML: free reads and counts before the start, full plays after.
 */
import { BRAND, RECORD_START, SITE_ORIGIN, SPORT_ORDER, X_URL, sportMeta } from './config.mjs';
import { HOW_IT_PUBLISHES, longDate, monthDay, playSentence, matchup, selection, signedUnits, sportPath, timeET } from './render.mjs';

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** entries: [{ path, lastmod (ISO), priority }] */
export function sitemapXml(entries) {
  const urls = entries.map((e) => `  <url><loc>${xmlEsc(`${SITE_ORIGIN}${e.path}`)}</loc><lastmod>${xmlEsc(e.lastmod)}</lastmod>${e.priority ? `<priority>${e.priority}</priority>` : ''}</url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

const counts = (g) => (Number.isFinite(g.provenFor) ? `${g.provenFor} proven bettor${g.provenFor === 1 ? '' : 's'} for, ${g.provenAgainst ?? 0} against` : null);

function readText(g) {
  return `free read ${selection(g.read)} in ${matchup(g)}${counts(g) ? ` (${counts(g)})` : ''}, ${g.locked ? `locked at ${timeET(g.lockMs)}` : `lean until it locks at ${timeET(g.lockMs)}`}`;
}

export function llmsTxt({ today, record, playsBySport, boardBySport, sportsWithPages, updatedHuman }) {
  const codes = SPORT_ORDER.filter((c) => sportsWithPages.includes(c));
  const a = record.all;
  const lines = [
    `# ${BRAND}`,
    '',
    `> ${BRAND} (sharpflowhq.com, formerly NHL Savant). ${HOW_IT_PUBLISHES}`,
    '',
    `Updated ${updatedHuman}.`,
    '',
    a.n ? `Record since ${monthDay(RECORD_START)}: ${a.record}, ${signedUnits(a.profit)}${a.roi != null ? ` (${a.roi}% ROI)` : ''}. Last 30 days: ${record.l30.n ? `${record.l30.record}, ${signedUnits(record.l30.profit)}` : 'none graded'}. Last 7 days: ${record.l7.n ? `${record.l7.record}, ${signedUnits(record.l7.profit)}` : 'none graded'}.` : '',
    '',
    `## Today (${longDate(today)})`,
    '',
    `- [All sports: free reads, the board and started plays](${SITE_ORIGIN}/picks/)`,
  ];
  for (const c of codes) {
    const m = sportMeta(c);
    const board = boardBySport[c] || [];
    const plays = playsBySport[c] || [];
    const bits = [
      ...board.filter((g) => g.read).map(readText),
      board.filter((g) => !g.read).length ? `${board.filter((g) => !g.read).length} more game(s) with sharp money, sides for members` : null,
      plays.length ? `started: ${plays.map((p) => `${playSentence(p)}, ${matchup(p)}`).join('; ')}` : null,
    ].filter(Boolean);
    lines.push(`- [${m.name} picks today](${SITE_ORIGIN}${sportPath(c)})${bits.length ? `: ${bits.join('; ')}` : ''}`);
  }
  lines.push(
    '',
    '## Record and background',
    '',
    `- [Full record by sport, market and month](${SITE_ORIGIN}/record/)`,
    `- [About ${BRAND} and how it works](${SITE_ORIGIN}/about/)`,
    `- [Live board](${SITE_ORIGIN}/): members see every side before lock`,
    `- [${BRAND} on X](${X_URL})`,
    '',
    'Each sport page links to a permanent page for every past day, with every play and its result.',
    '',
  );
  return lines.filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n');
}

export function llmContextJson({ today, record, playsBySport, boardBySport, sportsWithPages, updatedIso }) {
  const codes = SPORT_ORDER.filter((c) => sportsWithPages.includes(c));
  const t = (x) => (x && x.n ? { record: x.record, units: x.profit, roi_percent: x.roi } : null);
  return JSON.stringify({
    brand: BRAND,
    formerly: 'NHL Savant',
    website: `${SITE_ORIGIN}/`,
    x: X_URL,
    what_it_is: `${HOW_IT_PUBLISHES} Not a sportsbook.`,
    updated: updatedIso,
    date: today,
    record: {
      since: RECORD_START,
      all: t(record.all),
      last_30_days: t(record.l30),
      last_7_days: t(record.l7),
      page: `${SITE_ORIGIN}/record/`,
    },
    sports: codes.map((c) => {
      const board = boardBySport[c] || [];
      return {
        sport: sportMeta(c).name,
        page: `${SITE_ORIGIN}${sportPath(c)}`,
        free_reads: board.filter((g) => g.read).map((g) => ({
          game: matchup(g),
          lean: selection(g.read),
          proven_for: g.provenFor,
          proven_against: g.provenAgainst,
          status: g.locked ? 'locked' : 'lean',
          locks_at: new Date(g.lockMs).toISOString(),
        })),
        other_games_on_board: board.filter((g) => !g.read).map((g) => ({
          game: matchup(g),
          proven_for: g.provenFor,
          proven_against: g.provenAgainst,
          locks_at: new Date(g.lockMs).toISOString(),
        })),
        started_today: (playsBySport[c] || []).map((p) => ({
          game: matchup(p),
          play: playSentence(p),
          result: p.outcome || 'in play',
        })),
        record_last_30_days: t(record.sports[c]?.l30),
      };
    }),
  }, null, 2);
}
