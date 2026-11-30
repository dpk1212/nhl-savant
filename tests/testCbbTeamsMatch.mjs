import assert from 'node:assert/strict';
import { cbbTeamsMatch } from '../scripts/lib/cbbTeams.js';

assert.equal(cbbTeamsMatch('UIC Flames', 'UIC'), true);
assert.equal(cbbTeamsMatch('UAB Blazers', 'UAB'), true);
assert.equal(cbbTeamsMatch('Canisius Golden Griffins', 'Canisius'), true);
assert.equal(cbbTeamsMatch('Seattle Redhawks', 'Seattle U'), true);
assert.equal(cbbTeamsMatch("St. John's Red Storm", "St. John's (NY)"), true);
assert.equal(cbbTeamsMatch('St. Thomas (MN) Tommies', 'St. Thomas (MN)'), true);
assert.equal(cbbTeamsMatch('Michigan Wolverines', 'Michigan State'), false);
assert.equal(cbbTeamsMatch('Georgia Bulldogs', 'Georgia Southern Eagles'), false);
assert.equal(cbbTeamsMatch('North Carolina Tar Heels', 'NC State Wolfpack'), false);
assert.equal(cbbTeamsMatch('Texas Longhorns', 'Texas A&M Aggies'), false);
assert.equal(cbbTeamsMatch('Miami Hurricanes', 'Miami (OH) RedHawks'), false);
assert.equal(cbbTeamsMatch('USC Trojans', 'South Carolina Gamecocks'), false);

console.log('cbb teams match ok');
