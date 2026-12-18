import { LOGO_INDEX } from './teamLogoIndex.js';

/**
 * College teams are known by their school, not their mascot: sixteen schools
 * are the Eagles, and a football name like "Kansas State" has no mascot at
 * all. This turns a college team name into the school ("Boston College
 * Eagles" -> "Boston College").
 *
 * Display only. It never decides which side a pick is on.
 */

const COLLEGE = new Set(['CBB', 'CFB', 'NCAAB', 'NCAAF', 'WCBB']);
// Both tables hold the same schools under slightly different spellings.
const TABLES = ['CBB', 'CFB'];
// Words that belong to a mascot and can be left behind when it is removed
// ("Delaware Fightin' Blue Hens", "Florida International Golden Panthers").
const MASCOT_WORDS = new Set([
  'fightin', 'fighting', 'runnin', 'running', 'ragin', 'screaming', 'golden',
  'rainbow', 'lady', 'purple', 'mean', 'scarlet', 'flying', 'thundering', 'great', 'delta',
]);

export function isCollegeSport(sport) {
  return COLLEGE.has(String(sport || '').toUpperCase());
}

function norm(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** The index's own spelling: an apostrophe becomes a space ("st john s"). */
function normIndex(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

// Mascots the index spells another way.
const EXTRA_MASCOTS = ['antelopes', 'lopes', 'royals'];

// Schools whose name without the mascot reads as another place.
const SCHOOL_AS_WRITTEN = { 'boston terriers': 'Boston University' };

// Scoreboard letters for schools the logo list spells another way.
const CODES_AS_WRITTEN = {
  'massachusetts lowell': 'UML',
  'southeastern louisiana': 'SELA',
  delaware: 'DEL',
  'grand canyon': 'GCU',
  'florida international': 'FIU',
  connecticut: 'CONN',
  'louisiana monroe': 'ULM',
  'louisiana lafayette': 'ULL',
  'north carolina state': 'NCST',
  'texas rio grande valley': 'UTRGV',
  albany: 'ALB',
  'appalachian state': 'APP',
  'grambling state': 'GRAM',
  hawaii: 'HAW',
  seattle: 'SEA',
  'southern indiana': 'USI',
  detroit: 'DET',
  bakersfield: 'CSUB',
  'boston university': 'BU',
  'mcneese state': 'MCN',
  'new orleans': 'UNO',
  lindenwood: 'LIN',
  'central connecticut state': 'CCSU',
  'miami fl': 'MIA',
  'miami oh': 'M-OH',
  'texas a m': 'TA&M',
  'william mary': 'W&M',
  'loyola maryland': 'L-MD',
  'loyola md': 'L-MD',
  wyoming: 'WYO',
};

let built = null;
function build() {
  if (built) return built;
  // full team name -> how many of its words are the mascot
  const mascotWords = new Map();
  // names that are already a school ("montana state")
  const schools = new Set();
  // every mascot we know, for names the index does not hold
  const mascots = new Set();
  // any name the index holds -> the school's scoreboard letters ("ccsu")
  const codes = new Map();
  for (const sport of TABLES) {
    const byLogo = new Map();
    for (const [key, url] of Object.entries(LOGO_INDEX[sport] || {})) {
      byLogo.set(url, [...(byLogo.get(url) || []), key]);
    }
    for (const keys of byLogo.values()) {
      // The longest name is the full one ("wake forest demon deacons"); the
      // longest other name it starts with is the school ("wake forest").
      const full = keys.slice().sort((a, b) => b.length - a.length)[0];
      const school = keys
        .filter((k) => k !== full && full.startsWith(`${k} `))
        .sort((a, b) => b.length - a.length)[0];
      for (const k of keys) if (k !== full && full.startsWith(`${k} `)) schools.add(k);
      const mascotOf = school ? full.slice(school.length + 1) : null;
      // The scoreboard letters are a single short word that is not the
      // mascot. A true abbreviation ("ksu") beats a short school ("rice").
      const short = keys.filter((k) => /^[a-z0-9]{2,5}$/.test(k) && k !== mascotOf && !full.endsWith(` ${k}`));
      const code = short.filter((k) => !full.startsWith(`${k} `)).sort((a, b) => a.length - b.length)[0]
        || short.sort((a, b) => a.length - b.length)[0];
      if (code) for (const k of keys) codes.set(k, code.toUpperCase());
      if (!school) continue;
      const mascot = mascotOf;
      mascotWords.set(full, mascot.split(' ').length);
      mascots.add(mascot);
    }
  }
  for (const m of EXTRA_MASCOTS) mascots.add(m);
  built = { mascotWords, schools, mascots, codes };
  return built;
}

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);
const wordKey = (w) => norm(w);

function dropLast(name, n) {
  const parts = words(name);
  if (n <= 0 || n >= parts.length) return null;
  return parts.slice(0, parts.length - n).join(' ');
}

/**
 * The school for a college team name. Any name it cannot read comes back
 * unchanged, so the worst case is a longer label, never a wrong one.
 */
export function collegeSchool(name, sport) {
  const raw = String(name || '').trim();
  if (!raw || !isCollegeSport(sport)) return raw;
  if (/^(over|under|draw)$/i.test(raw)) return raw;
  const key = normIndex(raw);
  if (SCHOOL_AS_WRITTEN[key]) return SCHOOL_AS_WRITTEN[key];
  const { mascotWords, schools, mascots } = build();
  // Already a school: football names arrive this way.
  if (schools.has(key) && !mascotWords.has(key)) return raw;
  const known = mascotWords.get(key);
  if (known) {
    // Count the mascot's words on the name as written ("A&M" is one word
    // there and two in the index), from the end.
    const parts = words(raw);
    let need = known;
    let cut = parts.length;
    while (cut > 1 && need > 0) {
      cut -= 1;
      need -= Math.max(1, normIndex(parts[cut]).split(' ').filter(Boolean).length);
    }
    const school = parts.slice(0, cut).join(' ');
    if (school) return school;
  }
  // Not in the index: take off the longest mascot we know from the end.
  const parts = words(raw);
  for (let n = Math.min(3, parts.length - 1); n >= 1; n -= 1) {
    const tail = parts.slice(-n).map(wordKey).join(' ');
    if (!mascots.has(tail)) continue;
    let school = dropLast(raw, n);
    while (school && words(school).length > 1 && MASCOT_WORDS.has(wordKey(words(school).pop()))) {
      school = dropLast(school, 1);
    }
    if (school) return school;
  }
  return raw;
}

/**
 * A school's scoreboard letters ("Central Connecticut Blue Devils" -> "CCSU"),
 * for the few places with no room for its name. From the logo list when the
 * team is on it; otherwise the school's initials.
 */
export function collegeCode(name, sport) {
  const raw = String(name || '').trim();
  if (!raw || !isCollegeSport(sport) || /^(over|under|draw)$/i.test(raw)) return null;
  const hit = build().codes.get(normIndex(raw));
  if (hit) return hit;
  const school = collegeSchool(raw, sport);
  const written = CODES_AS_WRITTEN[normIndex(school)];
  if (written) return written;
  // A school that is already five letters or fewer is its own letters
  // ("UNLV", "Penn"). Anything else has none: letters are never made up.
  return /^[A-Za-z]{2,5}$/.test(school) ? school.toUpperCase() : null;
}

/**
 * Each side of a college side bet, by school and by letters:
 * { ours: { name, code }, against: { name, code } }. Null for totals, for
 * other sports, and when the letters could not tell the two ends apart.
 */
export function collegeSideCodes(f) {
  if (!f || !f.collegeNamed || !f.pickSchool || !f.awayCode || !f.homeCode) return null;
  const home = { name: f.homeSchool, code: f.homeCode };
  const away = { name: f.awaySchool, code: f.awayCode };
  return f.side === 'home' ? { ours: home, against: away } : { ours: away, against: home };
}

const isTotalWord = (s) => /^(over|under)$/i.test(String(s || '').trim());

/**
 * The card's data with college teams named by school, for showing only.
 *
 * The data itself (which side the pick is on, the stake, the price, the
 * grade) is worked out before this and is never changed by it. Any other
 * sport, and any play it cannot read, comes back exactly as it was.
 */
export function collegeFace(f) {
  if (!f || f.collegeNamed || !isCollegeSport(f.sport) || !f.away || !f.home) return f;
  const away = collegeSchool(f.away, f.sport);
  const home = collegeSchool(f.home, f.sport);
  // On a total the two short names are "Under" and "Over", and stay so.
  const total = isTotalWord(f.awayShort) || isTotalWord(f.homeShort);
  // The names a team goes by in a label: the short name on the card, and
  // the bare last word of its name ("Eagles"), which some labels use.
  const lastWord = (name) => words(name).pop() || '';
  const goesBy = (short, full, school) => [short, lastWord(full)]
    .filter((w, i, all) => typeof w === 'string' && w && w !== school && all.indexOf(w) === i)
    // The longer name is tried first, so "State" never claims a label that
    // starts "State Tech".
    .sort((x, y) => y.length - x.length)
    .map((was) => [was, school]);
  const awayNames = total ? [] : goesBy(f.awayShort, f.away, away);
  const homeNames = total ? [] : goesBy(f.homeShort, f.home, home);
  // A label is about our side or the other side, and that settles which
  // school a shared mascot means: sixteen schools are the Eagles. A name
  // both teams go by is only ever read as the side the label is about.
  const shared = new Set(awayNames.map(([w]) => w).filter((w) => homeNames.some(([h]) => h === w)));
  const unshared = (list) => list.filter(([w]) => !shared.has(w));
  const sided = f.side === 'home' || f.side === 'away';
  const mine = f.side === 'home' ? homeNames : awayNames;
  const theirs = f.side === 'home' ? awayNames : homeNames;
  const forOurs = sided ? [...mine, ...unshared(theirs)] : [...unshared(awayNames), ...unshared(homeNames)];
  const forTheirs = sided ? [...theirs, ...unshared(mine)] : forOurs;
  // The name leads the label, sometimes after a small word or two:
  // "Eagles ML", "Alt Eagles +3.5", "now Eagles +4", "entered Eagles +3.5",
  // "flagged at Eagles +3.5".
  const rename = (text, names) => {
    if (typeof text !== 'string' || !text) return text;
    const lead = text.match(/^(?:(?:Alt|now|entered|flagged at)\s+)+/)?.[0] || '';
    const rest = text.slice(lead.length);
    for (const [was, now] of names) {
      if (rest === was) return `${lead}${now}`;
      if (rest.startsWith(`${was} `)) return `${lead}${now}${rest.slice(was.length)}`;
    }
    return text;
  };
  // The school the pick is on, for a side bet; a total or a draw has none.
  const pickSchool = total ? null : f.side === 'home' ? home : f.side === 'away' ? away : null;
  // Scoreboard letters for the places too small for a school's name. Never
  // the same letters for both ends.
  const awayCode = collegeCode(f.away, f.sport);
  const homeCode = collegeCode(f.home, f.sport);
  const coded = awayCode && homeCode && awayCode !== homeCode;
  const out = {
    ...f,
    collegeNamed: true,
    awaySchool: away,
    homeSchool: home,
    pickSchool,
    awayCode: coded ? awayCode : null,
    homeCode: coded ? homeCode : null,
  };
  if (total) return out;
  if (typeof f.awayShort === 'string' && f.awayShort) out.awayShort = away;
  if (typeof f.homeShort === 'string' && f.homeShort) out.homeShort = home;
  for (const k of Object.keys(f)) {
    if (/Label$/.test(k)) out[k] = rename(f[k], k === 'oppMarketLabel' ? forTheirs : forOurs);
  }
  if (f.against && typeof f.against === 'object' && typeof f.against.abbr === 'string') {
    out.against = { ...f.against, abbr: rename(f.against.abbr, forTheirs) };
  }
  return out;
}

/**
 * Splits a college pick into the school and the bet, so a long school can be
 * shortened on a narrow screen while the bet is always shown whole:
 * "Central Connecticut State +12.5" -> ["Central Connecticut State", " +12.5"].
 * Null when the pick does not lead with the school (totals, draws).
 */
export function splitCollegePick(f) {
  const label = f && typeof f.pickLabel === 'string' ? f.pickLabel : '';
  const school = f && f.collegeNamed ? f.pickSchool : null;
  if (!label || !school) return null;
  const lead = label.match(/^Alt\s+/)?.[0] || '';
  if (!label.startsWith(`${lead}${school} `)) return null;
  const cut = lead.length + school.length;
  return [label.slice(0, cut), label.slice(cut)];
}

// The big pick on a college card is fitted to the room beside the stake.
const ONE_LINE_MIN = 0.8; // the smallest one line may get
export const COLLEGE_PICK_SCHOOL_MIN = 0.6; // the smallest the school may get on its own line

/**
 * How to draw a college pick. Widths are at full size:
 *   school  the school's letters
 *   bet     the bet's letters
 *   gap     the space between them on one line
 *   room    from the pick's left edge to the stake, on the first line
 *   under   the same on the second line, where the stake's strength row
 *           sits (left out when it is not known)
 *
 * In order: one line at full size; one line a little smaller; the school
 * on its own line with the bet under it; and only then the school cut
 * short. The bet is never cut. It drops under the school only when it
 * clears the strength row; when it cannot, the one line shrinks further.
 */
export function fitCollegePick({ school, bet = 0, gap = 0, room, under = null } = {}) {
  const plain = { lines: 1, scale: 1, cut: false };
  if (!(school > 0) || !(room > 0)) return plain;
  const down = (x) => Math.floor(x * 1000) / 1000;
  const b = Math.max(0, bet || 0);
  const one = room / (school + (b > 0 ? Math.max(0, gap || 0) + b : 0));
  if (one >= 1) return plain;
  if (one >= ONE_LINE_MIN) return { lines: 1, scale: down(one), cut: false };
  if (b > 0 && (under == null || b <= under)) {
    const own = room / school;
    if (own >= 1) return { lines: 2, scale: 1, cut: false };
    if (own >= COLLEGE_PICK_SCHOOL_MIN) return { lines: 2, scale: down(own), cut: false };
    return { lines: 2, scale: COLLEGE_PICK_SCHOOL_MIN, cut: true };
  }
  if (one >= COLLEGE_PICK_SCHOOL_MIN) return { lines: 1, scale: down(one), cut: false };
  return { lines: 1, scale: COLLEGE_PICK_SCHOOL_MIN, cut: true };
}
