/**
 * College teams are shown by school, not mascot (src/utils/collegeSchool.js).
 *
 * The names in tests/fixtures/collegeSchools.json are every college team that
 * was on the board from Nov 28 to Dec 18, 2026, with the school each one is
 * shown as. Card data is built the way the live mapper builds it: the short
 * name is the last word of the team name, and the labels start with it.
 *
 * Usage: node tests/testCollegeSchool.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  isCollegeSport, collegeSchool, collegeFace, collegeCode, collegeSideCodes, splitCollegePick, fitCollegePick,
} from '../src/utils/collegeSchool.js';
import { unitMarketHit } from '../src/lib/unitMarketHit.js';
import { getTeamIdentity, shortTeamNick, teamLogoUrl } from '../src/utils/teamIdentity.js';
import { LOGO_INDEX } from '../src/utils/teamLogoIndex.js';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

const real = JSON.parse(fs.readFileSync(new URL('./fixtures/collegeSchools.json', import.meta.url), 'utf8'));

// ── Which sports ──
for (const s of ['CBB', 'CFB', 'cbb', 'NCAAB', 'NCAAF']) ok(isCollegeSport(s), `${s} is college`);
for (const s of ['NBA', 'NFL', 'NHL', 'MLB', 'WNBA', 'SOC', 'ATP', 'UFC', '', null, undefined]) ok(!isCollegeSport(s), `${s} is not college`);

// ── Every real name ──
for (const sport of ['CBB', 'CFB']) {
  const seen = new Map();
  for (const [name, school] of Object.entries(real[sport])) {
    eq(collegeSchool(name, sport), school, `${sport}: ${name}`);
    ok(school.length > 0 && school.length <= name.length + 12, `${name}: a sensible length`);
    // No two teams may be shown as the same school.
    ok(!seen.has(school), `${school} is used by both ${seen.get(school)} and ${name}`);
    seen.set(school, name);
    // Running it again on its own answer changes nothing.
    eq(collegeSchool(school, sport), school, `${school} is already a school`);
  }
}
ok(Object.keys(real.CBB).length === 345 && Object.keys(real.CFB).length === 103, 'the whole list was read');
// Basketball names carry a mascot and all of them lose it; football names do not and none change.
ok(Object.entries(real.CBB).every(([a, b]) => a !== b && a.startsWith(b.split(' ')[0])), 'every basketball name is shortened from the front');
ok(Object.entries(real.CFB).every(([a, b]) => a === b), 'football names are left as written');

// ── The ones that are easy to get wrong ──
const cases = [
  ['Niagara Purple Eagles', 'Niagara'],
  ['Binghamton Bearcats', 'Binghamton'],
  ['Boston College Eagles', 'Boston College'],
  ['Eastern Michigan Eagles', 'Eastern Michigan'],
  ['North Carolina Tar Heels', 'North Carolina'],
  ['St. John\'s Red Storm', 'St. John\'s'],
  ['St. John\u2019s Red Storm', 'St. John\u2019s'],
  ['Texas A&M Aggies', 'Texas A&M'],
  ['Prairie View A&M Panthers', 'Prairie View A&M'],
  ['Wake Forest Demon Deacons', 'Wake Forest'],
  ['Ball State Cardinals', 'Ball State'],
  ['Delaware Fightin\' Blue Hens', 'Delaware'],
  ['UNLV Runnin\' Rebels', 'UNLV'],
  ['Louisiana-Lafayette Ragin\' Cajuns', 'Louisiana-Lafayette'],
  ['Florida International Golden Panthers', 'Florida International'],
  ['Southern Indiana Screaming Eagles', 'Southern Indiana'],
  ['Hawaii Rainbow Warriors', 'Hawaii'],
  ['Albany Great Danes', 'Albany'],
  ['Grand Canyon Antelopes', 'Grand Canyon'],
  ['Queens (NC) Royals', 'Queens (NC)'],
  ['Miami (OH) RedHawks', 'Miami (OH)'],
  ['Boston Terriers', 'Boston University'],
  ['Central Connecticut State Blue Devils', 'Central Connecticut State'],
  ['Mississippi Valley State Delta Devils', 'Mississippi Valley State'],
];
for (const [name, school] of cases) eq(collegeSchool(name, 'CBB'), school, name);
// Football names with a last word that looks like something else.
for (const name of ['Wake Forest', 'Ball State', 'Prairie View A&M', 'Kansas State', 'Texas Tech', 'Miami (FL)', 'Army', 'Navy', 'Air Force', 'Boston College', 'Notre Dame', 'Ole Miss']) {
  eq(collegeSchool(name, 'CFB'), name, `${name} stays`);
}
// A name nobody knows comes back whole: longer, never wrong.
eq(collegeSchool('Zzyzx Tech Sandworms', 'CBB'), 'Zzyzx Tech Sandworms', 'unknown school and mascot');
eq(collegeSchool('Zzyzx Tech Eagles', 'CBB'), 'Zzyzx Tech', 'unknown school, known mascot');
eq(collegeSchool('Eagles', 'CBB'), 'Eagles', 'a lone word is never emptied');
for (const w of ['Over', 'Under', 'Draw', '', null, undefined]) eq(collegeSchool(w, 'CBB'), String(w || '').trim(), `"${w}" passes through`);
// Other sports are never touched.
for (const [name, sport] of [['Philadelphia Eagles', 'NFL'], ['Boston Bruins', 'NHL'], ['Toronto Maple Leafs', 'NHL'], ['Chicago White Sox', 'MLB'], ['Atlanta Hawks', 'NBA']]) {
  eq(collegeSchool(name, sport), name, `${name} (${sport}) is left alone`);
}

// ── Every full name the logo index holds resolves to something shorter ──
for (const sport of ['CBB', 'CFB']) {
  const byLogo = new Map();
  for (const [key, url] of Object.entries(LOGO_INDEX[sport])) byLogo.set(url, [...(byLogo.get(url) || []), key]);
  let shortened = 0;
  for (const keys of byLogo.values()) {
    const full = keys.slice().sort((a, b) => b.length - a.length)[0];
    const school = collegeSchool(full, sport);
    ok(school && full.startsWith(school.split(' ')[0]), `${full} keeps its first word`);
    if (school !== full) shortened += 1;
  }
  ok(shortened > byLogo.size * 0.9, `${sport}: nearly every indexed team has a school (${shortened} of ${byLogo.size})`);
}

// ── The card's data ──
/** A card the way the live mapper makes one. */
function face({ sport = 'CBB', away, home, side = 'home', bet = 'ML', extra = {} }) {
  const total = /^(Over|Under)/.test(bet);
  const awayShort = total ? 'Under' : shortTeamNick(away, home);
  const homeShort = total ? 'Over' : shortTeamNick(home, away);
  const ours = side === 'home' ? homeShort : awayShort;
  const theirs = side === 'home' ? awayShort : homeShort;
  const pickLabel = total ? bet : `${ours} ${bet}`;
  return {
    id: `2026-12-18_${sport}_x:${side}`, sport, away, home, side, awayShort, homeShort, pickLabel,
    ourMarketLabel: pickLabel,
    oppMarketLabel: total ? (bet.startsWith('Over') ? bet.replace('Over', 'Under') : bet.replace('Under', 'Over')) : `${theirs} ${bet === 'ML' ? 'ML' : '+3.5'}`,
    liveMarketLabel: total || bet === 'ML' ? null : `now ${ours} ${bet}`,
    entryLadderLabel: total || bet === 'ML' ? null : `entered ${ours} ${bet} \u00b7 +4`,
    gameTimeLabel: '7:00 PM',
    against: { abbr: theirs, usd: 1200 },
    units: 2, fullUnits: 2, lockOdds: -113, heroOdds: -113, bestOdds: -113, bestBook: 'Kalshi',
    marketType: total ? 'total' : bet === 'ML' ? 'ml' : 'spread',
    commenceMs: 1797638400000, sides: { away: { usd: 10 }, home: { usd: 20 } },
    ...extra,
  };
}

// The play in the report: "Eagles ML · Bearcats @ Eagles".
{
  const raw = face({ away: 'Binghamton Bearcats', home: 'Niagara Purple Eagles', side: 'home' });
  eq(raw.pickLabel, 'Eagles ML', 'the mapper says Eagles ML');
  const before = JSON.stringify(raw);
  const f = collegeFace(raw);
  eq(f.pickLabel, 'Niagara ML', 'pick');
  eq([f.awayShort, f.homeShort], ['Binghamton', 'Niagara'], 'both ends');
  eq([f.awaySchool, f.homeSchool], ['Binghamton', 'Niagara'], 'the game line');
  eq(f.ourMarketLabel, 'Niagara ML', 'our market');
  eq(f.oppMarketLabel, 'Binghamton ML', 'their market');
  eq(f.against, { abbr: 'Binghamton', usd: 1200 }, 'the other side');
  eq(f.gameTimeLabel, '7:00 PM', 'a label with no team in it');
  eq(JSON.stringify(raw), before, 'the card data handed in is not changed');
  // Nothing that decides the bet moves.
  for (const k of ['id', 'sport', 'away', 'home', 'side', 'units', 'fullUnits', 'lockOdds', 'heroOdds', 'bestOdds', 'bestBook', 'marketType', 'commenceMs', 'sides']) {
    eq(f[k], raw[k], `${k} is untouched`);
  }
  ok(f.sides === raw.sides, 'nested data is the same object');
  ok(collegeFace(f) === f, 'renaming twice does nothing');
}
// Football: "State −3.5 · State @ Tech".
{
  const raw = face({ sport: 'CFB', away: 'Kansas State', home: 'Texas Tech', side: 'away', bet: '\u22123.5' });
  eq([raw.pickLabel, raw.awayShort, raw.homeShort], ['State \u22123.5', 'State', 'Tech'], 'what the mapper says today');
  const f = collegeFace(raw);
  eq(f.pickLabel, 'Kansas State \u22123.5', 'pick');
  eq([f.awayShort, f.homeShort], ['Kansas State', 'Texas Tech'], 'both ends');
  eq(f.liveMarketLabel, 'now Kansas State \u22123.5', 'the "now" line');
  eq(f.entryLadderLabel, 'entered Kansas State \u22123.5 \u00b7 +4', 'the "entered" line');
  eq(f.oppMarketLabel, 'Texas Tech +3.5', 'their market');
}
// Two schools with the same mascot.
{
  const raw = face({ away: 'Boston College Eagles', home: 'Eastern Michigan Eagles', side: 'away' });
  eq([raw.awayShort, raw.homeShort], ['College Eagles', 'Michigan Eagles'], 'what the mapper says today');
  const f = collegeFace(raw);
  eq([f.pickLabel, f.awayShort, f.homeShort], ['Boston College ML', 'Boston College', 'Eastern Michigan'], 'each by school');
  eq(f.oppMarketLabel, 'Eastern Michigan ML', 'their market');
}
// An alternate line.
{
  const raw = face({ away: 'Texas A&M Aggies', home: 'Duke Blue Devils', side: 'away', bet: '+4.5', extra: { pickLabel: 'Alt Aggies +6.5' } });
  eq(collegeFace(raw).pickLabel, 'Alt Texas A&M +6.5', 'alt line');
}
// A total: Over and Under stay, and the game is still named by school.
{
  const raw = face({ away: 'Mississippi Valley State Delta Devils', home: 'Mississippi State Bulldogs', bet: 'Over 141.5' });
  const f = collegeFace(raw);
  eq([f.pickLabel, f.awayShort, f.homeShort], ['Over 141.5', 'Under', 'Over'], 'total labels are kept');
  eq(f.oppMarketLabel, 'Under 141.5', 'the other side of the total');
  eq([f.awaySchool, f.homeSchool], ['Mississippi Valley State', 'Mississippi State'], 'the game line');
  eq(f.against, raw.against, 'the other side is kept');
}
// A play with no short names on it (no-stake rows).
{
  const raw = face({ away: 'Florida Atlantic Owls', home: 'Florida International Golden Panthers', extra: { awayShort: null, homeShort: null } });
  const f = collegeFace(raw);
  eq([f.awayShort, f.homeShort], [null, null], 'missing short names stay missing');
  eq([f.awaySchool, f.homeSchool], ['Florida Atlantic', 'Florida International'], 'the game line');
  eq([raw.pickLabel, f.pickLabel], ['Panthers ML', 'Florida International ML'], 'the pick is still named, from the team\'s last word');
  eq(collegeFace({ ...raw, pickLabel: 'Home side ML' }).pickLabel, 'Home side ML', 'a label it cannot match is left alone');
}
// Both ends carrying the same short name: the pick is ours, so it is our school.
{
  const raw = face({ away: 'Auburn Tigers', home: 'LSU Tigers', extra: { awayShort: 'Tigers', homeShort: 'Tigers', pickLabel: 'Tigers ML', ourMarketLabel: 'Tigers ML', oppMarketLabel: 'Tigers ML', against: { abbr: 'Tigers', usd: 5 } } });
  const f = collegeFace(raw);
  eq([f.pickLabel, f.ourMarketLabel], ['LSU ML', 'LSU ML'], 'ours');
  eq([f.oppMarketLabel, f.against.abbr], ['Auburn ML', 'Auburn'], 'theirs');
  eq([f.awayShort, f.homeShort], ['Auburn', 'LSU'], 'ends named');
  const flip = collegeFace({ ...raw, side: 'away' });
  eq([flip.pickLabel, flip.oppMarketLabel, flip.against.abbr], ['Auburn ML', 'LSU ML', 'LSU'], 'the other way round');
  // With no side on the card a shared name cannot be placed, and is left.
  const lost = collegeFace({ ...raw, side: null });
  eq([lost.pickLabel, lost.oppMarketLabel, lost.pickSchool], ['Tigers ML', 'Tigers ML', null], 'no side, no guess');
}
// The live cards word some labels with the bare mascot even when the pick itself carries two words.
{
  const raw = face({
    away: 'Boston College Eagles', home: 'Eastern Michigan Eagles', side: 'away', bet: '+3.5',
    extra: {
      ourMarketLabel: 'Eagles +3.5', oppMarketLabel: 'Eagles \u22123.5', liveMarketLabel: 'now Eagles +4',
      mainNowLabel: 'flagged at College Eagles +3.5 \u00b7 \u2212110', flaggedAtLabel: 'flagged at \u2212110',
      chartLineLabel: 'Alt College Eagles +3.5',
    },
  });
  eq(raw.pickLabel, 'College Eagles +3.5', 'what the mapper says today');
  const f = collegeFace(raw);
  eq(f.pickLabel, 'Boston College +3.5', 'pick');
  eq(f.ourMarketLabel, 'Boston College +3.5', 'our market, bare mascot');
  eq(f.oppMarketLabel, 'Eastern Michigan \u22123.5', 'their market, bare mascot');
  eq(f.liveMarketLabel, 'now Boston College +4', 'the "now" line');
  eq(f.mainNowLabel, 'flagged at Boston College +3.5 \u00b7 \u2212110', 'the "flagged at" line');
  eq(f.flaggedAtLabel, 'flagged at \u2212110', 'a price with no team is left');
  eq(f.chartLineLabel, 'Alt Boston College +3.5', 'the chart line');
  eq(f.against.abbr, 'Eastern Michigan', 'the other side');
}
// A school whose own name ends in its short name is not renamed twice.
{
  const raw = face({ sport: 'CFB', away: 'Ohio State', home: 'Michigan State', side: 'home', bet: '\u22122.5' });
  const f = collegeFace(raw);
  eq([f.pickLabel, f.oppMarketLabel, f.against.abbr], ['Michigan State \u22122.5', 'Ohio State +3.5', 'Ohio State'], 'two States');
  ok(collegeFace(f) === f, 'and once only');
}
// One short name that starts the other: each label still goes to its own school.
{
  const raw = face({ sport: 'CFB', away: 'Kansas State', home: 'Texas Tech', side: 'home', bet: '+3.5', extra: { awayShort: 'State', homeShort: 'State Tech', pickLabel: 'State Tech +3.5', ourMarketLabel: 'State Tech +3.5', oppMarketLabel: 'State \u22123.5' } });
  const f = collegeFace(raw);
  eq([f.pickLabel, f.ourMarketLabel, f.oppMarketLabel], ['Texas Tech +3.5', 'Texas Tech +3.5', 'Kansas State \u22123.5'], 'longer short name first');
}
// Every other sport gets the very same object back, so nothing can change for it.
for (const [sport, away, home] of [['NBA', 'Miami Heat', 'Indiana Pacers'], ['NHL', 'Boston Bruins', 'Toronto Maple Leafs'], ['NFL', 'Green Bay Packers', 'Philadelphia Eagles'], ['MLB', 'Chicago White Sox', 'Boston Red Sox'], ['ATP', 'Liam Cooper', 'Nicolas Hollender'], ['SOC', 'Chelsea FC', 'Fulham FC']]) {
  const raw = face({ sport, away, home });
  ok(collegeFace(raw) === raw, `${sport} is handed back untouched`);
}
for (const bad of [null, undefined, {}, { sport: 'CBB' }, { sport: 'CBB', away: 'Yale Bulldogs' }]) {
  ok(collegeFace(bad) === bad, 'a play it cannot read is handed back untouched');
}
// Every real game from the list, both ways round, as a side bet.
{
  const names = Object.keys(real.CBB);
  for (let i = 0; i + 1 < names.length; i += 2) {
    for (const side of ['home', 'away']) {
      const raw = face({ away: names[i], home: names[i + 1], side });
      const f = collegeFace(raw);
      const school = real.CBB[side === 'home' ? names[i + 1] : names[i]];
      const other = real.CBB[side === 'home' ? names[i] : names[i + 1]];
      eq(f.pickLabel, `${school} ML`, `${names[i]} @ ${names[i + 1]} (${side})`);
      eq(f.oppMarketLabel, `${other} ML`, 'their market');
      eq(f.side, side, 'side is untouched');
    }
  }
}

// ── Scoreboard letters, for the places with no room for a name ──
{
  for (const [name, code] of [
    ['Niagara Purple Eagles', 'NIA'], ['Binghamton Bearcats', 'BING'], ['Boston College Eagles', 'BC'],
    ['Eastern Michigan Eagles', 'EMU'], ['North Carolina Tar Heels', 'UNC'], ['Duke Blue Devils', 'DUKE'],
    ['St. John\'s Red Storm', 'SJU'], ['Texas A&M Aggies', 'TA&M'], ['Miami (OH) RedHawks', 'M-OH'],
    ['Central Connecticut State Blue Devils', 'CCSU'], ['Massachusetts-Lowell River Hawks', 'UML'],
    ['UNLV Runnin\' Rebels', 'UNLV'], ['Boston Terriers', 'BU'], ['Penn Quakers', 'PENN'],
  ]) eq(collegeCode(name, 'CBB'), code, `${name} letters`);
  eq(collegeCode('Kansas State', 'CFB'), 'KSU', 'football school');
  eq(collegeCode('Texas Tech', 'CFB'), 'TTU', 'football school');
  eq(collegeCode('Miami (FL)', 'CFB'), 'MIA', 'football school written another way');
  // Letters are never made up: a school we have none for gets none.
  eq(collegeCode('Zzyzx Tech Sandworms', 'CBB'), null, 'unknown school');
  eq(collegeCode('Merrimack College Warriors', 'CBB'), null, 'known school, no letters on file');
  for (const [name, sport] of [['Over', 'CBB'], ['', 'CBB'], [null, 'CBB'], ['Boston Bruins', 'NHL'], ['Duke Blue Devils', 'NBA']]) eq(collegeCode(name, sport), null, `${name} (${sport}) has none`);
  // Every real name: letters are 2 to 5 long, and no two schools share them.
  for (const sport of ['CBB', 'CFB']) {
    const seen = new Map();
    let have = 0;
    for (const name of Object.keys(real[sport])) {
      const code = collegeCode(name, sport);
      if (code == null) continue;
      have += 1;
      ok(/^[A-Z0-9&-]{2,5}$/.test(code), `${name}: ${code}`);
      ok(!seen.has(code), `${code} is used by both ${seen.get(code)} and ${name}`);
      seen.set(code, name);
    }
    ok(have > Object.keys(real[sport]).length * 0.95, `${sport}: nearly every school has letters (${have})`);
  }
  // On the card.
  const f = collegeFace(face({ away: 'Boston College Eagles', home: 'Eastern Michigan Eagles', side: 'away' }));
  eq([f.awayCode, f.homeCode], ['BC', 'EMU'], 'both ends');
  eq(collegeSideCodes(f), { ours: { name: 'Boston College', code: 'BC' }, against: { name: 'Eastern Michigan', code: 'EMU' } }, 'ours and theirs, away pick');
  const h = collegeFace(face({ away: 'Binghamton Bearcats', home: 'Niagara Purple Eagles', side: 'home' }));
  eq(collegeSideCodes(h), { ours: { name: 'Niagara', code: 'NIA' }, against: { name: 'Binghamton', code: 'BING' } }, 'ours and theirs, home pick');
  // One end without letters: neither end uses them, so the two never mix.
  const half = collegeFace(face({ away: 'Merrimack College Warriors', home: 'Duke Blue Devils', side: 'home' }));
  eq([half.awayCode, half.homeCode, collegeSideCodes(half)], [null, null, null], 'no letters for one end');
  eq(collegeSideCodes(collegeFace(face({ away: 'Yale Bulldogs', home: 'Brown Bears', bet: 'Over 141.5' }))), null, 'a total has no sides');
  eq(collegeSideCodes(face({ sport: 'NBA', away: 'Miami Heat', home: 'Indiana Pacers' })), null, 'other sports have none');
  eq(collegeSideCodes(null), null, 'nothing in, nothing out');
}

// ── The big pick: school and bet apart ──
{
  const split = (o) => splitCollegePick(collegeFace(face(o)));
  eq(split({ away: 'Binghamton Bearcats', home: 'Niagara Purple Eagles', side: 'home' }), ['Niagara', ' ML'], 'moneyline');
  eq(split({ sport: 'CFB', away: 'Kansas State', home: 'Texas Tech', side: 'away', bet: '\u22123.5' }), ['Kansas State', ' \u22123.5'], 'spread');
  eq(split({ away: 'Texas A&M Aggies', home: 'Duke Blue Devils', side: 'away', bet: '+4.5', extra: { pickLabel: 'Alt Aggies +6.5' } }), ['Alt Texas A&M', ' +6.5'], 'alt line');
  // Mississippi and Mississippi State: the pick's own school, not the one that merely starts the same.
  eq(split({ away: 'Mississippi Rebels', home: 'Mississippi State Bulldogs', side: 'home', bet: '+2.5' }), ['Mississippi State', ' +2.5'], 'longer name wins');
  eq(split({ away: 'Mississippi Rebels', home: 'Mississippi State Bulldogs', side: 'away', bet: '+2.5' }), ['Mississippi', ' +2.5'], 'shorter name wins');
  eq(split({ away: 'Yale Bulldogs', home: 'Brown Bears', bet: 'Over 141.5' }), null, 'a total is not split');
  eq(splitCollegePick(face({ sport: 'NBA', away: 'Miami Heat', home: 'Indiana Pacers' })), null, 'other sports are not split');
  eq(splitCollegePick(face({ away: 'Yale Bulldogs', home: 'Brown Bears' })), null, 'a card not yet named is not split');
  for (const bad of [null, undefined, {}, { collegeNamed: true }, { collegeNamed: true, pickSchool: 'Yale', pickLabel: 'Brown ML' }]) eq(splitCollegePick(bad), null, 'nothing to split');
  // The two halves always make the label again.
  const names = Object.keys(real.CBB);
  for (let i = 0; i + 1 < names.length; i += 2) {
    const f = collegeFace(face({ away: names[i], home: names[i + 1], side: 'away', bet: '+12.5' }));
    const parts = splitCollegePick(f);
    ok(parts && parts[0] + parts[1] === f.pickLabel && parts[1] === ' +12.5', `${f.pickLabel} splits cleanly`);
  }
}

// ── The big pick: fitted to its room ──
{
  const fit = (school, bet, room, under) => fitCollegePick({ school, bet, gap: 6, room, under });
  const plain = { lines: 1, scale: 1, cut: false };
  eq(fit(100, 40, 171, 102), plain, 'fits as it is');
  eq(fit(125, 40, 171, 102), plain, 'fits exactly');
  eq(fit(150, 44, 171, 102), { lines: 1, scale: 0.855, cut: false }, 'one line, a little smaller');
  eq(fit(160, 70, 171, 102), { lines: 2, scale: 1, cut: false }, 'school on its own line at full size');
  eq(fit(250, 70, 171, 102), { lines: 2, scale: 0.684, cut: false }, 'school smaller on its own line');
  eq(fit(400, 70, 171, 102), { lines: 2, scale: 0.6, cut: true }, 'only the very longest is cut');
  // The bet drops under the school only when it clears the strength row.
  eq(fit(160, 70, 140, 69), { lines: 1, scale: 0.6, cut: true }, 'no room under and too long: cut on one line');
  eq(fit(150, 64, 140, 40), { lines: 1, scale: 0.636, cut: false }, 'no room under: one smaller line');
  eq(fit(160, 70, 140, 70), { lines: 2, scale: 0.875, cut: false }, 'just clears: drops under');
  eq(fit(160, 70, 171), { lines: 2, scale: 1, cut: false }, 'second line not measured');
  eq(fitCollegePick({ school: 300, bet: 0, gap: 6, room: 171, under: 100 }), { lines: 1, scale: 0.6, cut: true }, 'no bet to drop');
  for (const bad of [undefined, {}, { school: 0, bet: 40, room: 171 }, { school: 100, bet: 40, room: 0 }, { school: NaN, room: 171 }, { school: 100, room: -5 }]) {
    eq(fitCollegePick(bad), plain, 'nothing measured yet: drawn plain');
  }
  // Whatever the sizes, what it asks for fits the room, and measuring again gives the same answer.
  for (let s = 20; s <= 420; s += 13) {
    for (let b = 15; b <= 90; b += 15) {
      for (const room of [110, 141, 171, 240, 400]) {
        for (const under of [null, 10, 40, 72, 102, 200]) {
          const r = fit(s, b, room, under);
          ok(r.scale >= 0.6 && r.scale <= 1, 'size stays in range');
          const used = r.lines === 1 ? (s + 6 + b) * r.scale : s * r.scale;
          ok(r.cut ? used > room : used <= room + 0.001, `fits: ${s}/${b}/${room}/${under}`);
          if (r.lines === 2 && under != null) ok(b <= under, 'the bet only drops where it clears');
          if (r.cut) ok(r.scale === 0.6, 'cut only at the smallest size');
          eq(fit(s, b, room, under), r, 'steady');
        }
      }
    }
  }
}

// ── The record shown for this kind of play does not move with the name ──
for (const [o, units, odds] of [
  [{ away: 'Binghamton Bearcats', home: 'Niagara Purple Eagles', side: 'home' }, 4, -113],
  [{ sport: 'CFB', away: 'Kansas State', home: 'Texas Tech', side: 'away', bet: '\u22123.5' }, 3, -108],
  [{ away: 'Yale Bulldogs', home: 'Brown Bears', bet: 'Over 141.5' }, 2, -105],
  [{ away: 'Boston College Eagles', home: 'Eastern Michigan Eagles', side: 'away' }, 1, 124],
]) {
  const raw = face(o);
  const f = collegeFace(raw);
  eq(unitMarketHit(units, f.marketType, f.pickLabel, odds), unitMarketHit(units, raw.marketType, raw.pickLabel, odds), `${raw.pickLabel}: same record cell`);
  // And when the market type is missing and it has to be read off the label.
  eq(unitMarketHit(units, null, f.pickLabel, odds), unitMarketHit(units, null, raw.pickLabel, odds), `${raw.pickLabel}: same cell from the label alone`);
}

// ── Badges ──
// A college team with no logo on file must not borrow a pro club's badge.
{
  const id = getTeamIdentity('Central Connecticut State Blue Devils', 'CBB');
  eq(id.abbr, 'CCSU', 'school letters');
  ok(id.abbr !== 'NJD' && id.c1 !== '#CE1126', 'not the New Jersey Devils');
  // Known letters when there are any; initials when there are none or they are too long for the badge.
  for (const [name, abbr] of [['Grambling State Tigers', 'GRAM'], ['UNLV Runnin\' Rebels', 'UNLV'], ['Lindenwood Lions', 'LIN'], ['Seattle Redhawks', 'SEA'], ['Detroit Titans', 'DET'], ['Kansas State', 'KSU'], ['Texas-Rio Grande Valley Vaqueros', 'TRGV'], ['Merrimack College Warriors', 'MC']]) {
    const got = getTeamIdentity(name, name === 'Kansas State' ? 'CFB' : 'CBB');
    eq(got.abbr, abbr, `${name} letters`);
    ok(got.c1 === (name === 'Kansas State' ? '#BF5700' : '#FF6B35'), `${name} wears the college colour`);
  }
  // Every real college name: its badge is never one of the pro clubs' colours.
  // Devils, Panthers, Tigers, Hawks, Golden Knights, Sharks, Royals.
  const pro = new Set(['#CE1126', '#C8102E', '#0C2340', '#E03A3E', '#B4975A', '#006D75', '#004687']);
  for (const sport of ['CBB', 'CFB']) {
    for (const name of Object.keys(real[sport])) {
      const got = getTeamIdentity(name, sport);
      ok(!pro.has(got.c1) && got.abbr && got.abbr !== '?' && got.abbr.length <= 4, `${name} has its own badge letters (${got.abbr})`);
    }
  }
  // Pro teams are exactly as before.
  eq(getTeamIdentity('New Jersey Devils', 'NHL').abbr, 'NJD', 'the real Devils');
  eq(getTeamIdentity('Maple Leafs', 'NHL').abbr, 'TOR', 'pro short names still resolve');
  eq(getTeamIdentity('Detroit Tigers', 'MLB').abbr, 'DET', 'the real Tigers');
  eq(getTeamIdentity('Over', 'CBB').abbr, '?', 'a total has no badge letters');
  ok(teamLogoUrl('Niagara Purple Eagles', 'CBB'), 'a college logo on file is still found');
  ok(!teamLogoUrl('Central Connecticut State Blue Devils', 'CBB'), 'and one not on file is still not invented');
}

console.log(`testCollegeSchool: ${n} checks passed`);
