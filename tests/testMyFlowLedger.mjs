/**
 * The server ledger behind the public board, public names, and when a save
 * is re-stamped. Usage: node tests/testMyFlowLedger.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bestRecorded, fairPrice, ledgerPositions, updateLedger } from '../src/lib/myFlowLedger.js';
import { BLOCKED, handleProblem, OWNER_UID, RESERVED } from '../src/lib/flowHandles.js';
import { makeHandle } from '../src/lib/myFlow.js';
import { needsStamp } from '../src/lib/myFlowPrefs.js';

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

const START = Date.parse('2026-12-10T23:00:00Z');
const pick = {
  commenceTime: START,
  sides: {
    home: { lock: { odds: -150 }, peak: { odds: -140 }, status: 'PENDING' },
    away: { lock: { odds: 130 }, peak: { odds: 125 }, status: 'PENDING' },
  },
};
const base = {
  id: 'd1_home', docId: 'd1', sideKey: 'home', date: '2026-12-10', sport: 'NBA', marketType: 'ml', team: 'Knicks',
  away: 'Celtics', home: 'Knicks', selection: 'Knicks ML', stance: 'tail', units: 3, odds: -145, commenceMs: START,
};
const at = (ms) => ({ toMillis: () => ms });
const before = START - 3600000;

// ── stamps and the start ────────────────────────────────────────────────
let r = updateLedger({ positions: [{ ...base, stampedAt: at(before) }], picks: { d1: pick }, now: before + 1000 });
ok(r.changed && r.ledger.entries.d1_home, 'stamped before the start: counted');
eq(r.ledger.entries.d1_home.odds, -145, 'a price inside the market stands');
const late = updateLedger({ positions: [{ ...base, stampedAt: at(START + 5 * 60000) }], picks: { d1: pick }, now: START + 6 * 60000 });
eq(Object.keys(late.ledger.entries), [], 'stamped after the start: not counted');
const fake = updateLedger({ positions: [{ ...base, stampedAt: at(before), commenceMs: START + 864e5 }], picks: { d1: pick }, now: START + 600000 });
eq(Object.keys(fake.ledger.entries), ['d1_home'], 'a forged start time is ignored: the pick doc decides');
eq(updateLedger({ positions: [{ ...base }], picks: { d1: pick }, now: before }).ledger.entries, {}, 'no stamp, not counted');

// ── prices ──────────────────────────────────────────────────────────────
eq(bestRecorded(base, pick), -140, 'best recorded on our side');
eq(fairPrice({ ...base, odds: 200 }, pick), -140, 'a price better than the market is held to the best recorded');
eq(fairPrice({ ...base, stance: 'fade', odds: 400 }, pick), 130, 'fades are held to the other side');
eq(fairPrice({ ...base, odds: -135 }, pick), -135, 'a little better than recorded stands');
const mine = updateLedger({ positions: [{ ...base, stampedAt: at(before), myOdds: 500 }], picks: { d1: pick }, now: before });
eq(mine.ledger.entries.d1_home.odds, -145, '"my price" never reaches the board');

// ── freezing, removal, grading ──────────────────────────────────────────
const prev = r.ledger;
const edited = updateLedger({ prev, positions: [{ ...base, units: 5, stampedAt: at(START + 600000) }], picks: { d1: pick }, now: START + 700000 });
eq(edited.ledger.entries.d1_home.units, 3, 'after the start the entry is frozen');
const removedEarly = updateLedger({ prev, positions: [], picks: { d1: pick }, now: before + 2000 });
eq(removedEarly.ledger.entries, {}, 'removed before the start: gone');
const removedLate = updateLedger({ prev, positions: [], picks: { d1: pick }, now: START + 2 * 3600000 });
ok(removedLate.ledger.entries.d1_home, 'removed after the start: still counted');
const final = { ...pick, sides: { ...pick.sides, home: { ...pick.sides.home, status: 'COMPLETED', result: { outcome: 'LOSS' } } } };
const graded = updateLedger({ prev, positions: [{ ...base, stampedAt: at(before), settled: { side: 'WIN', at: 1 } }], picks: { d1: final }, now: START + 4 * 3600000 });
eq(graded.ledger.entries.d1_home.side, 'LOSS', 'graded from the pick doc, not the member\u2019s own "settled"');
const gp = ledgerPositions(graded.ledger)[0];
eq([gp.outcome, gp.profit], ['LOSS', -3], 'graded position for the board');
const fadeL = updateLedger({ positions: [{ ...base, id: 'd1_f', stance: 'fade', odds: 130, stampedAt: at(before) }], picks: { d1: final }, now: START + 4 * 3600000 });
eq(ledgerPositions(fadeL.ledger)[0].outcome, 'WIN', 'a fade of a loss wins');

// ── wipes ───────────────────────────────────────────────────────────────
const wiped = updateLedger({ prev: graded.ledger, positions: [], picks: {}, wipeAt: START + 5 * 3600000, now: START + 5 * 3600000 + 1 });
eq(wiped.ledger.entries, {}, 'a wipe clears the ledger');
const after = updateLedger({ prev: wiped.ledger, positions: [{ ...base, stampedAt: at(before) }], picks: { d1: final }, wipeAt: START + 5 * 3600000, now: START + 6 * 3600000 });
eq(after.ledger.entries, {}, 'positions stamped before a wipe never come back');

// ── names ───────────────────────────────────────────────────────────────
eq(handleProblem('sharp-flow-dale'), 'reserved', 'reserved for everyone else');
eq(handleProblem('sharp-flow-dale', { uid: OWNER_UID }), null, 'the owner may use it');
eq(handleProblem('Admin_Bob'), 'reserved', 'admin');
eq(handleProblem('fvck-you'), null, 'not every misspelling is caught');
eq(handleProblem('f4ggot-1'), 'blocked', 'look-alike digits are folded');
eq(handleProblem('ab'), 'format', 'too short');
eq(handleProblem('lucky shark'), null, 'spaces become dashes');
let bad = 0;
for (let i = 0; i < 4000; i++) if (handleProblem(makeHandle(`u${i}`))) bad++;
eq(bad, 0, 'no generated name is ever refused');
const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
ok(rules.includes(`(${RESERVED.join('|')})`), 'rules carry the same reserved list');
ok(rules.includes(`(${BLOCKED.join('|')})`), 'rules carry the same blocked list');
ok(rules.includes(`'${OWNER_UID}'`), 'rules know the owner');

// ── stamping ────────────────────────────────────────────────────────────
eq(needsStamp(base, null), true, 'new positions are stamped');
eq(needsStamp({ ...base, myOdds: -120, sharedAt: 1 }, base), false, 'own price and shares are not');
eq(needsStamp({ ...base, units: 4 }, base), true, 'a new stake is');
eq(needsStamp({ ...base, stance: 'fade' }, base), true, 'switching sides is');

console.log(`testMyFlowLedger: ${n} checks passed`);
