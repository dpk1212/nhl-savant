/**
 * testTeamNameCache.mjs — the remembered team lookups answer exactly as the
 * plain lookups do.
 *
 * Run: node tests/testTeamNameCache.mjs
 */
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { rememberByName } from '../scripts/lib/rememberByName.js';
import { resolveCFBTeam, resolveCFBTeamUncached, CFB_NAME_TO_CODE } from '../scripts/lib/cfbTeams.js';
import { resolveNFLTeam, resolveNFLTeamUncached, NFL_NAME_TO_CODE } from '../scripts/lib/nflTeams.js';
import { resolveWNBATeam, resolveWNBATeamUncached, WNBA_NAME_TO_CODE } from '../scripts/lib/wnbaTeams.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log(`  ✅ ${name}`); }
  else { fail++; console.error(`  ❌ ${name}`); }
}

// ── The helper ───────────────────────────────────────────────────────────────
{
  let calls = 0;
  const lookup = rememberByName((raw) => { calls++; return raw === 'none' ? null : String(raw).toUpperCase(); });
  check('first ask runs the lookup', lookup('duke') === 'DUKE' && calls === 1);
  check('second ask is remembered', lookup('duke') === 'DUKE' && calls === 1);
  check('a null answer is remembered too', lookup('none') === null && lookup('none') === null && calls === 2);
  check('names differing only by case are separate', lookup('Duke') === 'DUKE' && calls === 3);
  check('empty string is remembered', lookup('') === '' && lookup('') === '' && calls === 4);
  lookup(undefined); lookup(undefined);
  check('a missing name always goes to the lookup', calls === 6);
  lookup(42); lookup(42);
  check('a non-string always goes to the lookup', calls === 8);
}
{
  let calls = 0;
  const lookup = rememberByName((raw) => { calls++; return raw; }, 3);
  for (const n of ['a', 'b', 'c', 'd']) lookup(n);
  check('past the size limit it starts again and still answers right',
    lookup('d') === 'd' && calls === 4 && lookup('a') === 'a' && calls === 5);
}

// ── Same answers as the plain lookups ────────────────────────────────────────
// Every team string on the committed game board, every alias, and names
// shaped like the Polymarket titles the scans see (other sports, futures,
// suffixes, glued words, accents).
const names = new Set([
  '', ' ', 'Tigers', 'Eagles', 'Bulldogs', 'Georgia Tech Yellow Jackets', 'Miami (OH) RedHawks',
  "UNLV Runnin'", 'North Carolina Central', 'Tennessee-Martin', 'Northwestern (IA)', 'Florida A&M',
  'NFL: Carolina Panthers', 'Panthers (NFL)', 'CFB: Alabama', 'Alabama (CFB)', 'Las Vegas Aces (W)',
  'WNBA: Fever', 'PortlandFire', 'Atlético San Luis', 'Esports World Cup', 'Team Spirit (CS2)',
  'Will Bitcoin reach $150,000 by December 31?', 'Will the Oklahoma City Thunder win the 2027 NBA Finals',
  'Natus Vincere', 'Arsenal', 'Jannik Sinner', 'Oilers', 'Dodgers', 'Yes', 'No', 'Over', 'Under',
]);
for (const table of [CFB_NAME_TO_CODE, NFL_NAME_TO_CODE, WNBA_NAME_TO_CODE]) {
  for (const [alias, code] of Object.entries(table)) { names.add(alias); names.add(code); names.add(`${code} Tigers`); }
}
const board = JSON.parse(readFileSync(join(ROOT, 'public', 'polymarket_data.json'), 'utf8'));
for (const games of Object.values(board)) {
  if (!games || typeof games !== 'object') continue;
  for (const g of Object.values(games)) {
    if (!g || typeof g !== 'object') continue;
    for (const s of [g.awayTeam, g.homeTeam, g.title]) {
      if (typeof s !== 'string') continue;
      names.add(s);
      for (const part of s.split(/\s+vs\.?\s+|\s+@\s+/)) names.add(part);
    }
  }
}

for (const [label, remembered, plain] of [
  ['CFB', resolveCFBTeam, resolveCFBTeamUncached],
  ['NFL', resolveNFLTeam, resolveNFLTeamUncached],
  ['WNBA', resolveWNBATeam, resolveWNBATeamUncached],
]) {
  let diffs = 0;
  // Twice: the second pass is answered from memory.
  for (let pass2 = 0; pass2 < 2; pass2++) {
    for (const n of names) if (remembered(n) !== plain(n)) diffs++;
  }
  check(`${label}: ${names.size} names, remembered answer equals plain answer (first and repeat ask)`, diffs === 0);
  check(`${label}: missing name still answers null`, remembered(null) === null && remembered(undefined) === null);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
