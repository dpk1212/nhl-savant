import { logoForTeam } from './teamLogoIndex.js';
import { isCollegeSport, collegeSchool, collegeCode } from './collegeSchool.js';

/**
 * teamIdentity — crest abbreviation + brand colors for NHL / NBA / MLB.
 *
 * Powers the premium pick-card crest (the colored monogram tile). Keyed by
 * full team name; resolver tolerates partial / last-word matches and falls
 * back to a league-tinted crest with a derived monogram so an unknown team
 * (or a totals pick with no side) never breaks the card.
 */

// { c1: primary, c2: secondary, abbr }
const TEAMS = {
  // ── NHL ──
  'Anaheim Ducks':        { abbr: 'ANA', c1: '#F47A38', c2: '#B09862' },
  'Boston Bruins':        { abbr: 'BOS', c1: '#FFB81C', c2: '#111111' },
  'Buffalo Sabres':       { abbr: 'BUF', c1: '#003087', c2: '#FFB81C' },
  'Calgary Flames':       { abbr: 'CGY', c1: '#D2001C', c2: '#FAAF19' },
  'Carolina Hurricanes':  { abbr: 'CAR', c1: '#CC0000', c2: '#111111' },
  'Chicago Blackhawks':   { abbr: 'CHI', c1: '#CF0A2C', c2: '#111111' },
  'Colorado Avalanche':   { abbr: 'COL', c1: '#6F263D', c2: '#236192' },
  'Columbus Blue Jackets':{ abbr: 'CBJ', c1: '#002654', c2: '#CE1126' },
  'Dallas Stars':         { abbr: 'DAL', c1: '#006847', c2: '#111111' },
  'Detroit Red Wings':    { abbr: 'DET', c1: '#CE1126', c2: '#FFFFFF' },
  'Edmonton Oilers':      { abbr: 'EDM', c1: '#FF4C00', c2: '#041E42' },
  'Florida Panthers':     { abbr: 'FLA', c1: '#C8102E', c2: '#041E42' },
  'Los Angeles Kings':    { abbr: 'LAK', c1: '#111111', c2: '#A2AAAD' },
  'Minnesota Wild':       { abbr: 'MIN', c1: '#154734', c2: '#A6192E' },
  'Montreal Canadiens':   { abbr: 'MTL', c1: '#AF1E2D', c2: '#192168' },
  'Nashville Predators':  { abbr: 'NSH', c1: '#FFB81C', c2: '#041E42' },
  'New Jersey Devils':    { abbr: 'NJD', c1: '#CE1126', c2: '#111111' },
  'New York Islanders':   { abbr: 'NYI', c1: '#00539B', c2: '#F47D30' },
  'New York Rangers':     { abbr: 'NYR', c1: '#0038A8', c2: '#CE1126' },
  'Ottawa Senators':      { abbr: 'OTT', c1: '#C8102E', c2: '#C2912C' },
  'Philadelphia Flyers':  { abbr: 'PHI', c1: '#F74902', c2: '#111111' },
  'Pittsburgh Penguins':  { abbr: 'PIT', c1: '#FCB514', c2: '#111111' },
  'San Jose Sharks':      { abbr: 'SJS', c1: '#006D75', c2: '#EA7200' },
  'Seattle Kraken':       { abbr: 'SEA', c1: '#001628', c2: '#99D9D9' },
  'St. Louis Blues':      { abbr: 'STL', c1: '#002F87', c2: '#FCB514' },
  'Tampa Bay Lightning':  { abbr: 'TBL', c1: '#002868', c2: '#FFFFFF' },
  'Toronto Maple Leafs':  { abbr: 'TOR', c1: '#00205B', c2: '#FFFFFF' },
  'Utah Hockey Club':     { abbr: 'UTA', c1: '#69BE28', c2: '#010101' },
  'Utah Mammoth':         { abbr: 'UTA', c1: '#69BE28', c2: '#010101' },
  'Vancouver Canucks':    { abbr: 'VAN', c1: '#00205B', c2: '#00843D' },
  'Vegas Golden Knights': { abbr: 'VGK', c1: '#B4975A', c2: '#333F42' },
  'Washington Capitals':  { abbr: 'WSH', c1: '#041E42', c2: '#C8102E' },
  'Winnipeg Jets':        { abbr: 'WPG', c1: '#041E42', c2: '#004C97' },

  // ── NBA ──
  'Atlanta Hawks':            { abbr: 'ATL', c1: '#E03A3E', c2: '#26282A' },
  'Boston Celtics':           { abbr: 'BOS', c1: '#007A33', c2: '#BA9653' },
  'Brooklyn Nets':            { abbr: 'BKN', c1: '#111111', c2: '#FFFFFF' },
  'Charlotte Hornets':        { abbr: 'CHA', c1: '#1D1160', c2: '#00788C' },
  'Chicago Bulls':            { abbr: 'CHI', c1: '#CE1141', c2: '#111111' },
  'Cleveland Cavaliers':      { abbr: 'CLE', c1: '#860038', c2: '#FDBB30' },
  'Dallas Mavericks':         { abbr: 'DAL', c1: '#00538C', c2: '#002B5E' },
  'Denver Nuggets':           { abbr: 'DEN', c1: '#0E2240', c2: '#FEC524' },
  'Detroit Pistons':          { abbr: 'DET', c1: '#C8102E', c2: '#1D42BA' },
  'Golden State Warriors':    { abbr: 'GSW', c1: '#1D428A', c2: '#FFC72C' },
  'Houston Rockets':          { abbr: 'HOU', c1: '#CE1141', c2: '#111111' },
  'Indiana Pacers':           { abbr: 'IND', c1: '#002D62', c2: '#FDBB30' },
  'LA Clippers':              { abbr: 'LAC', c1: '#C8102E', c2: '#1D428A' },
  'Los Angeles Clippers':     { abbr: 'LAC', c1: '#C8102E', c2: '#1D428A' },
  'Los Angeles Lakers':       { abbr: 'LAL', c1: '#552583', c2: '#FDB927' },
  'Memphis Grizzlies':        { abbr: 'MEM', c1: '#5D76A9', c2: '#12173F' },
  'Miami Heat':               { abbr: 'MIA', c1: '#98002E', c2: '#F9A01B' },
  'Milwaukee Bucks':          { abbr: 'MIL', c1: '#00471B', c2: '#EEE1C6' },
  'Minnesota Timberwolves':   { abbr: 'MIN', c1: '#0C2340', c2: '#236192' },
  'New Orleans Pelicans':     { abbr: 'NOP', c1: '#0C2340', c2: '#C8102E' },
  'New York Knicks':          { abbr: 'NYK', c1: '#006BB6', c2: '#F58426' },
  'Oklahoma City Thunder':    { abbr: 'OKC', c1: '#007AC1', c2: '#EF3B24' },
  'Orlando Magic':            { abbr: 'ORL', c1: '#0077C0', c2: '#111111' },
  'Philadelphia 76ers':       { abbr: 'PHI', c1: '#006BB6', c2: '#ED174C' },
  'Phoenix Suns':             { abbr: 'PHX', c1: '#1D1160', c2: '#E56020' },
  'Portland Trail Blazers':   { abbr: 'POR', c1: '#E03A3E', c2: '#111111' },
  'Sacramento Kings':         { abbr: 'SAC', c1: '#5A2D81', c2: '#63727A' },
  'San Antonio Spurs':        { abbr: 'SAS', c1: '#111111', c2: '#C4CED4' },
  'Toronto Raptors':          { abbr: 'TOR', c1: '#CE1141', c2: '#111111' },
  'Utah Jazz':                { abbr: 'UTA', c1: '#002B5C', c2: '#F9A01B' },
  'Washington Wizards':       { abbr: 'WAS', c1: '#002B5C', c2: '#E31837' },

  // ── MLB ──
  'Arizona Diamondbacks':     { abbr: 'AZ',  c1: '#A71930', c2: '#E3D4AD' },
  'Atlanta Braves':           { abbr: 'ATL', c1: '#CE1141', c2: '#13274F' },
  'Baltimore Orioles':        { abbr: 'BAL', c1: '#DF4601', c2: '#111111' },
  'Boston Red Sox':           { abbr: 'BOS', c1: '#BD3039', c2: '#0C2340' },
  'Chicago Cubs':             { abbr: 'CHC', c1: '#0E3386', c2: '#CC3433' },
  'Chicago White Sox':        { abbr: 'CWS', c1: '#27251F', c2: '#C4CED4' },
  'Cincinnati Reds':          { abbr: 'CIN', c1: '#C6011F', c2: '#111111' },
  'Cleveland Guardians':      { abbr: 'CLE', c1: '#00385D', c2: '#E50022' },
  'Colorado Rockies':         { abbr: 'COL', c1: '#33006F', c2: '#C4CED4' },
  'Detroit Tigers':           { abbr: 'DET', c1: '#0C2340', c2: '#FA4616' },
  'Houston Astros':           { abbr: 'HOU', c1: '#002D62', c2: '#EB6E1F' },
  'Kansas City Royals':       { abbr: 'KC',  c1: '#004687', c2: '#BD9B60' },
  'Los Angeles Angels':       { abbr: 'LAA', c1: '#003263', c2: '#BA0021' },
  'Los Angeles Dodgers':      { abbr: 'LAD', c1: '#005A9C', c2: '#EF3E42' },
  'Miami Marlins':            { abbr: 'MIA', c1: '#00A3E0', c2: '#111111' },
  'Milwaukee Brewers':        { abbr: 'MIL', c1: '#12284B', c2: '#FFC52F' },
  'Minnesota Twins':          { abbr: 'MIN', c1: '#002B5C', c2: '#D31145' },
  'New York Mets':            { abbr: 'NYM', c1: '#002D72', c2: '#FF5910' },
  'New York Yankees':         { abbr: 'NYY', c1: '#0C2340', c2: '#FFFFFF' },
  'Athletics':                { abbr: 'ATH', c1: '#003831', c2: '#EFB21E' },
  'Oakland Athletics':        { abbr: 'OAK', c1: '#003831', c2: '#EFB21E' },
  'Philadelphia Phillies':    { abbr: 'PHI', c1: '#E81828', c2: '#002D72' },
  'Pittsburgh Pirates':       { abbr: 'PIT', c1: '#27251F', c2: '#FDB827' },
  'San Diego Padres':         { abbr: 'SD',  c1: '#2F241D', c2: '#FFC425' },
  'San Francisco Giants':     { abbr: 'SF',  c1: '#FD5A1E', c2: '#27251F' },
  'Seattle Mariners':         { abbr: 'SEA', c1: '#0C2C56', c2: '#005C5C' },
  'St. Louis Cardinals':      { abbr: 'STL', c1: '#C41E3A', c2: '#0C2340' },
  'Tampa Bay Rays':           { abbr: 'TB',  c1: '#092C5C', c2: '#8FBCE6' },
  'Texas Rangers':            { abbr: 'TEX', c1: '#003278', c2: '#C0111F' },
  'Toronto Blue Jays':        { abbr: 'TOR', c1: '#134A8E', c2: '#1D2D5C' },
  'Washington Nationals':     { abbr: 'WSH', c1: '#AB0003', c2: '#14225A' },
};

const LEAGUE_FALLBACK = {
  NHL: { c1: '#1f3a5f', c2: '#0b1f33' },
  NBA: { c1: '#c8553d', c2: '#3a1f1a' },
  WNBA: { c1: '#F472B6', c2: '#3b1028' },
  NFL: { c1: '#4CAF50', c2: '#0d2818' },
  CFB: { c1: '#BF5700', c2: '#2a1206' },
  MLB: { c1: '#1d3557', c2: '#0d1b2a' },
  CBB: { c1: '#FF6B35', c2: '#2a1206' },
  SOC: { c1: '#2ECC71', c2: '#0d3320' },
  UFC: { c1: '#C0392B', c2: '#2a0f0c' },
  ATP: { c1: '#C8F542', c2: '#1a2408' },
  CS2: { c1: '#FF6B1A', c2: '#2a1208' },
  LOL: { c1: '#C8AA6E', c2: '#1c180e' },
};

/** Trailing/leading club tokens that are never a unique nick (Chelsea FC vs Fulham FC, UNiTY esports vs Betclic Apogee Esports). */
const GENERIC_CLUB_TOKENS = new Set([
  'fc', 'cf', 'afc', 'sc', 'ac', 'club',
  'esports', 'esport', 'gaming',
]);

function clubTokenKey(word) {
  return String(word || '').toLowerCase().replace(/[.\-]/g, '');
}

function teamTokens(name) {
  const raw = String(name || '').trim().split(/\s+/).filter(Boolean);
  const parts = raw.slice();
  while (parts.length > 1 && GENERIC_CLUB_TOKENS.has(clubTokenKey(parts[0]))) parts.shift();
  while (parts.length > 1 && GENERIC_CLUB_TOKENS.has(clubTokenKey(parts[parts.length - 1]))) parts.pop();
  return parts.length ? parts : raw;
}

function nickLast(name) {
  const parts = teamTokens(name);
  return parts[parts.length - 1] || String(name || '').trim() || '—';
}

function nickTwo(name) {
  const parts = teamTokens(name);
  if (parts.length >= 2) return `${parts[parts.length - 2]} ${parts[parts.length - 1]}`;
  return parts[0] || String(name || '').trim() || '—';
}

/**
 * Display nick for a team. Strips generic club suffixes (FC/CF/AFC) so
 * Chelsea FC vs Fulham FC never both become "FC". When `other` shares the
 * same remaining last word (White Sox / Red Sox, Man City / Hull City),
 * use two-word form.
 */
export function shortTeamNick(name, other = null) {
  if (!name) return '—';
  const last = nickLast(name);
  if (other && clubTokenKey(nickLast(other)) === clubTokenKey(last)) return nickTwo(name);
  return last;
}

function deriveAbbr(name) {
  if (!name) return '?';
  const nick = shortTeamNick(String(name).replace(/\b(Over|Under)\b.*/i, '').trim());
  if (!nick || nick === '—') return '?';
  const words = nick.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return nick.slice(0, 3).toUpperCase();
}

/** Letters for a college badge: "Central Connecticut State" -> "CCS", "Niagara" -> "NIA", "UNLV" -> "UNLV". */
function collegeAbbr(name, sport) {
  // The school's scoreboard letters when we know them and the badge has
  // room; otherwise its initials.
  const code = collegeCode(name, sport);
  if (code && code.length <= 4) return code;
  const school = collegeSchool(name, sport);
  const parts = String(school || '').replace(/[().']/g, '').split(/[\s-]+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) {
    const w = parts[0];
    return (w === w.toUpperCase() ? w.slice(0, 4) : w.slice(0, 3)).toUpperCase();
  }
  return parts.slice(0, 4).map((w) => w[0]).join('').toUpperCase();
}

/**
 * Resolve a crest identity for a team name within a sport/league.
 * @returns {{ abbr: string, c1: string, c2: string }}
 */
export function getTeamIdentity(name, sport) {
  const league = (sport || '').toUpperCase();
  // A college team never borrows a pro club's badge: the Blue Devils are not
  // the New Jersey Devils. With no logo on file it gets its school's letters.
  if (isCollegeSport(league) && name && !/^(over|under)\b/i.test(String(name).trim())) {
    const fb = LEAGUE_FALLBACK[league] || { c1: '#334155', c2: '#1e293b' };
    return { abbr: collegeAbbr(name, league), c1: fb.c1, c2: fb.c2 };
  }
  if (name && TEAMS[name]) return TEAMS[name];

  // Tolerant match: exact-insensitive, then last-word / inclusion.
  if (name) {
    const lower = name.toLowerCase();
    for (const key of Object.keys(TEAMS)) {
      const k = key.toLowerCase();
      if (k === lower || lower.includes(k) || k.includes(lower)) return TEAMS[key];
    }
    const lastWord = name.trim().split(/\s+/).pop()?.toLowerCase();
    if (lastWord && lastWord.length > 3) {
      for (const key of Object.keys(TEAMS)) {
        if (key.toLowerCase().endsWith(lastWord)) return TEAMS[key];
      }
    }
  }

  const fb = LEAGUE_FALLBACK[league] || { c1: '#334155', c2: '#1e293b' };
  return { abbr: name ? deriveAbbr(name) : league.slice(0, 3) || '—', c1: fb.c1, c2: fb.c2 };
}

const TEAM_LEAGUE = {};
{
  let league = 'NHL';
  for (const name of Object.keys(TEAMS)) {
    if (name === 'Atlanta Hawks') league = 'NBA';
    if (name === 'Arizona Diamondbacks') league = 'MLB';
    TEAM_LEAGUE[name] = league;
  }
}

const ESPN_LEAGUE = { MLB: 'mlb', NBA: 'nba', NHL: 'nhl', NFL: 'nfl', WNBA: 'wnba' };

/** Our crest abbr → ESPN file slug, only where they differ. */
const ESPN_SLUG = {
  MLB: { AZ: 'ari', CWS: 'chw', ATH: 'ath', OAK: 'oak' },
  NHL: { LAK: 'la', NJD: 'nj', SJS: 'sj', TBL: 'tb', UTA: 'utah' },
};

function pickInLeague(names, sport) {
  const league = (sport || '').toUpperCase();
  const scoped = names.filter((team) => TEAM_LEAGUE[team] === league);
  if (scoped.length === 1) return scoped[0];
  if (!scoped.length && names.length === 1) return names[0];
  return null;
}

function resolveNamedTeam(name, sport) {
  const raw = String(name || '').trim();
  if (!raw || /^(over|under)$/i.test(raw)) return null;
  if (TEAMS[raw]) return raw;
  const lower = raw.toLowerCase();
  const exact = Object.keys(TEAMS).find((key) => key.toLowerCase() === lower);
  if (exact) return exact;
  const lastWord = raw.split(/\s+/).pop()?.toLowerCase();
  if (lastWord && lastWord.length > 3 && raw.includes(' ')) {
    const hits = Object.keys(TEAMS).filter((key) => key.toLowerCase().split(/\s+/).pop() === lastWord);
    const pick = pickInLeague(hits, sport);
    if (pick) return pick;
  }
  if (lastWord && lastWord.length > 3 && !raw.includes(' ')) {
    const hits = Object.keys(TEAMS).filter((key) => key.toLowerCase().split(/\s+/).pop() === lastWord);
    const pick = pickInLeague(hits, sport);
    if (pick) return pick;
  }
  const token = raw.toUpperCase();
  if (!raw.includes(' ') && token.length >= 2 && token.length <= 4) {
    const hits = Object.entries(TEAMS).filter(([, id]) => id.abbr === token).map(([team]) => team);
    return pickInLeague(hits, sport);
  }
  return null;
}

const NFL_NICK = {
  cardinals: 'ari', falcons: 'atl', ravens: 'bal', bills: 'buf', panthers: 'car',
  bears: 'chi', bengals: 'cin', browns: 'cle', cowboys: 'dal', broncos: 'den',
  lions: 'det', packers: 'gb', texans: 'hou', colts: 'ind', jaguars: 'jax',
  chiefs: 'kc', raiders: 'lv', chargers: 'lac', rams: 'lar', dolphins: 'mia',
  vikings: 'min', patriots: 'ne', saints: 'no', giants: 'nyg', jets: 'nyj',
  eagles: 'phi', steelers: 'pit', '49ers': 'sf', niners: 'sf', seahawks: 'sea',
  buccaneers: 'tb', bucs: 'tb', titans: 'ten', commanders: 'wsh',
};

/** ESPN crest PNG for a pro team we can name. Null for totals words and unknown clubs. */
export function teamLogoUrl(name, sport) {
  const indexed = logoForTeam(name, sport);
  if (indexed) return indexed;
  const league = (sport || '').toUpperCase();
  const path = ESPN_LEAGUE[league];
  if (league === 'NFL' && path) {
    const nick = String(name || '').trim().toLowerCase().split(/\s+/).pop();
    if (NFL_NICK[nick]) return `https://a.espncdn.com/i/teamlogos/nfl/500/${NFL_NICK[nick]}.png`;
  }
  const named = resolveNamedTeam(name, sport);
  if (!path || !named) return null;
  const abbr = getTeamIdentity(named, sport).abbr;
  const slug = (ESPN_SLUG[league] && ESPN_SLUG[league][abbr]) || String(abbr || '').toLowerCase();
  if (!slug || slug === '?' || slug === '—') return null;
  return `https://a.espncdn.com/i/teamlogos/${path}/500/${slug}.png`;
}
