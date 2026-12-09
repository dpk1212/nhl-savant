/**
 * Machine-readable companions to the public pages: sitemap.xml, llms.txt
 * and api/llm-context.json. Same numbers as the HTML, from the same data.
 */
import { BRAND, FREEZE_MINUTES, RECORD_START, SITE_ORIGIN, SPORT_ORDER, X_URL, sportMeta } from './config.mjs';
import { longDate, monthDay, playSentence, matchup, signedUnits, sportPath } from './render.mjs';

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** entries: [{ path, lastmod (ISO), priority }] */
export function sitemapXml(entries) {
  const urls = entries.map((e) => `  <url><loc>${xmlEsc(`${SITE_ORIGIN}${e.path}`)}</loc><lastmod>${xmlEsc(e.lastmod)}</lastmod>${e.priority ? `<priority>${e.priority}</priority>` : ''}</url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function llmsTxt({ today, record, playsBySport, sportsWithPages, updatedHuman }) {
  const codes = SPORT_ORDER.filter((c) => sportsWithPages.includes(c));
  const a = record.all;
  const lines = [
    `# ${BRAND}`,
    '',
    `> ${BRAND} (sharpflowhq.com, formerly NHL Savant) follows the money of bettors with long winning records and publishes each play after it locks, ${FREEZE_MINUTES} minutes before the start. Every play is graded after the final, losses included.`,
    '',
    `Updated ${updatedHuman}.`,
    '',
    a.n ? `Record since ${monthDay(RECORD_START)}: ${a.record}, ${signedUnits(a.profit)}${a.roi != null ? ` (${a.roi}% ROI)` : ''}. Last 30 days: ${record.l30.n ? `${record.l30.record}, ${signedUnits(record.l30.profit)}` : 'none graded'}. Last 7 days: ${record.l7.n ? `${record.l7.record}, ${signedUnits(record.l7.profit)}` : 'none graded'}.` : '',
    '',
    `## Today (${longDate(today)})`,
    '',
    `- [All sports: locked plays today](${SITE_ORIGIN}/picks/)`,
  ];
  for (const c of codes) {
    const plays = playsBySport[c] || [];
    const m = sportMeta(c);
    lines.push(`- [${m.name} picks today](${SITE_ORIGIN}${sportPath(c)})${plays.length ? `: ${plays.map((p) => `${playSentence(p)}, ${matchup(p)}`).join('; ')}` : ''}`);
  }
  lines.push(
    '',
    '## Record and background',
    '',
    `- [Full record by sport, market and month](${SITE_ORIGIN}/record/)`,
    `- [About ${BRAND} and how it works](${SITE_ORIGIN}/about/)`,
    `- [Live board](${SITE_ORIGIN}/): members see plays before lock`,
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
    what_it_is: `Follows the money of bettors with long winning records and publishes each play after it locks, ${FREEZE_MINUTES} minutes before the start. Every play is graded after the final, losses included. Not a sportsbook.`,
    updated: updatedIso,
    date: today,
    record: {
      since: RECORD_START,
      all: t(record.all),
      last_30_days: t(record.l30),
      last_7_days: t(record.l7),
      page: `${SITE_ORIGIN}/record/`,
    },
    sports: codes.map((c) => ({
      sport: sportMeta(c).name,
      page: `${SITE_ORIGIN}${sportPath(c)}`,
      locked_today: (playsBySport[c] || []).map((p) => ({
        game: matchup(p),
        play: playSentence(p),
        result: p.outcome || 'pending',
      })),
      games_still_to_lock: (boardBySport[c] || []).length,
      record_last_30_days: t(record.sports[c]?.l30),
    })),
  }, null, 2);
}
