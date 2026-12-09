/**
 * Settings for the public pages (sharpflowhq.com/picks/, /nba/, /record/ …).
 *
 * These pages are plain HTML written by buildPublicPages.mjs so search
 * engines and AI assistants can read the day's plays and the record
 * without running the app. Everything here is public: people and crawlers
 * get the same file.
 */

export const SITE_ORIGIN = 'https://sharpflowhq.com';
export const OLD_HOSTS = ['nhlsavant.com', 'www.nhlsavant.com'];
export const BRAND = 'Sharp Flow';
export const X_HANDLE = 'Real_NHL_Savant';
export const X_URL = `https://x.com/${X_HANDLE}`;

// GA4 web stream of the Firebase project the app reports to. The app gets
// it at runtime from Firebase (VITE_FIREBASE_MEASUREMENT_ID is not set in
// the loop build); these pages have no Firebase, so it is written here.
export const GA_MEASUREMENT_ID = 'G-CD4CG06J6B';

// Plays lock FREEZE_MINUTES before the start (syncPickStateAuthoritative).
export const FREEZE_MINUTES = 15;

// What the public pages show, and when. The members' board stays ahead:
//   - Every game with a staked side: matchup, lock time, and how many
//     proven bettors are on each side. The side itself is members-only.
//   - In FREE_READ_SPORTS, on a date with at least FREE_READ_MIN_GAMES
//     staked games, the FREE_READS_PER_SPORT earliest-starting games of
//     the day also show the side, labelled as a lean until it locks. The
//     pick is fixed for the day: once those games start, no other game
//     takes their place. No price or units before the start.
//   - Side, price and units for every play once the game has started,
//     which is too late to bet but keeps the record and day pages complete.
export const FREE_READS_PER_SPORT = 1;
export const FREE_READ_SPORTS = ['NBA', 'NHL', 'NFL', 'CBB', 'CFB'];
export const FREE_READ_MIN_GAMES = 3;
export const PUBLISH_PLAYS_AT_START = true;

// First day of the current model. The public record counts from here,
// the same population as the dashboard hero (SharpFlow.jsx V12_LAUNCH).
export const RECORD_START = '2026-06-01';

// Days of archive links shown on a sport page.
export const RECENT_DAYS_LINKED = 14;

/**
 * Sport codes as stored on picks → URL slug and wording.
 * `start` is the word used for "locks 15 minutes before ___".
 */
export const SPORTS = {
  NBA: { slug: 'nba', name: 'NBA', long: 'NBA', start: 'tip-off', sep: '@' },
  NHL: { slug: 'nhl', name: 'NHL', long: 'NHL', start: 'puck drop', sep: '@' },
  NFL: { slug: 'nfl', name: 'NFL', long: 'NFL', start: 'kickoff', sep: '@' },
  MLB: { slug: 'mlb', name: 'MLB', long: 'MLB', start: 'first pitch', sep: '@' },
  CBB: { slug: 'college-basketball', name: 'College basketball', long: 'college basketball', start: 'tip-off', sep: '@' },
  CFB: { slug: 'college-football', name: 'College football', long: 'college football', start: 'kickoff', sep: '@' },
  WNBA: { slug: 'wnba', name: 'WNBA', long: 'WNBA', start: 'tip-off', sep: '@' },
  SOC: { slug: 'soccer', name: 'Soccer', long: 'soccer', start: 'kickoff', sep: 'vs' },
  ATP: { slug: 'tennis', name: 'Tennis (ATP)', long: 'ATP tennis', start: 'the first serve', sep: 'vs' },
  UFC: { slug: 'ufc', name: 'UFC', long: 'UFC', start: 'the fight', sep: 'vs' },
  CS2: { slug: 'cs2', name: 'Counter-Strike 2', long: 'Counter-Strike 2', start: 'the match', sep: 'vs' },
  LOL: { slug: 'league-of-legends', name: 'League of Legends', long: 'League of Legends', start: 'the match', sep: 'vs' },
};

// Display order on the all-sports pages.
export const SPORT_ORDER = ['NBA', 'NHL', 'NFL', 'CBB', 'CFB', 'MLB', 'WNBA', 'SOC', 'ATP', 'UFC', 'CS2', 'LOL'];

// Top-level paths this generator owns. Anything it writes lives under one
// of these, so copying its output over the app build can never replace an
// app file. tests/testPublicPages.mjs checks this.
export const OWNED_TOP_LEVEL = new Set([
  'picks', 'record', 'about',
  ...Object.values(SPORTS).map((s) => s.slug),
  'sitemap.xml', 'llms.txt', 'api',
]);

/** Known sports only. A sport missing from SPORTS gets no public page. */
export function sportMeta(code) {
  return SPORTS[code] ? { code, ...SPORTS[code] } : null;
}

export const MARKET_LABEL = { ml: 'Moneyline', spread: 'Spread', total: 'Total' };
