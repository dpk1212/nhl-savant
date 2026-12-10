/**
 * Sharing one position: which designs are offered, the words on each card
 * for tail and fade, open, win, loss and push, and the post text.
 * Usage: node tests/testPositionShare.mjs
 */
import assert from 'node:assert/strict';
import { countdown, shareModel, shareText, stanceRecord, stylesFor, xIntentUrl } from '../src/lib/positionShare.js';

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

const START = Date.parse('2026-12-10T22:00:00Z'); // 5:00 PM ET
const base = {
  id: '2026-12-10_cs2_shinden_cs__home', stance: 'tail', sport: 'CS2', marketType: 'ml',
  team: 'CS', away: 'ShindeN', home: 'CS', selection: 'CS ML', odds: -186, units: 4, ourUnits: 4,
  level: 'Max', toWin: 2.15, sharpsWith: ['806c4a'], sharpsAgainst: [], commenceMs: START,
  createdAt: Date.parse('2026-12-10T18:22:07Z'),
};
const NOW = Date.parse('2026-12-10T18:30:00Z');

// ── open tail ───────────────────────────────────────────────────────────
const open = shareModel(base, { handle: 'signal-badger-1234', now: NOW });
eq(stylesFor(open).map((s) => s.id), ['ticket', 'slip', 'front', 'poll', 'countdown'], 'five designs before the final');
eq(open.kicker, 'MY TAIL', 'tail kicker');
eq(open.oddsText, '\u2212186', 'real minus sign');
eq(open.unitsText, '4u', 'units');
eq(open.toWinText, '+2.15u', 'to win');
eq(open.meta, 'CS2 \u00b7 MONEYLINE \u00b7 LOCKS 4:45 PM ET', 'locks 15 minutes before the start');
eq(open.opponent, 'vs ShindeN', 'other team');
eq(open.headline, "@signal-badger-1234 is tailing Sharp Flow's max play on CS.", 'front-page headline');
eq(open.proofText, '1 proven sharp on the same side', 'proof sentence');
eq(open.link, 'sharpflowhq.com/?ref=signal-badger-1234', 'referral link');
ok(!/\$/.test(JSON.stringify(open)), 'never dollars');
eq(shareText('ticket', open), 'Tailing Sharp Flow: CS ML \u2212186, 4u. sharpflowhq.com/?ref=signal-badger-1234', 'post text');
ok(shareText('poll', open).includes('Tail or fade?'), 'poll asks');
ok(shareText('countdown', open).includes('Locks 4:45 PM ET'), 'countdown says when');
const cd = countdown(open);
eq([cd.text, cd.label], ['3:15', 'UNTIL LOCK'], 'time to lock');
eq(countdown({ ...open, now: START - 5 * 60000 }).label, 'UNTIL START', 'after lock, time to the start');
eq(countdown({ ...open, now: START + 1 }).text, 'LIVE', 'started');
eq(shareModel(base, { now: START - 60000 }).when, 'STARTS 5:00 PM ET', 'locked but not started');

// ── own price ───────────────────────────────────────────────────────────
eq(shareModel({ ...base, myOdds: -170 }, { now: NOW }).oddsText, '\u2212170', 'member price on the card');
eq(shareModel(base, { now: NOW }).headline.startsWith('I am tailing'), true, 'no handle yet');

// ── fade ────────────────────────────────────────────────────────────────
const fade = shareModel({ ...base, stance: 'fade', selection: 'ShindeN ML', team: 'ShindeN', odds: 160, sharpsWith: [], sharpsAgainst: ['806c4a'] }, { handle: 'h', now: NOW });
eq(fade.kicker, 'MY FADE', 'fade kicker');
eq(fade.headline, '@h is fading Sharp Flow on ShindeN.', 'fade headline');
eq(fade.opponent, 'vs CS', 'fade opponent');
eq(fade.proofText, '1 proven sharp on the other side', 'fade proof');
eq(shareText('ticket', fade), 'Fading Sharp Flow: ShindeN ML +160, 4u. sharpflowhq.com/?ref=h', 'fade text');

// ── graded: every stance × outcome ──────────────────────────────────────
const g = (stance, outcome, profit) => shareModel({ ...base, stance, graded: true, outcome, profit }, { handle: 'h', now: START + 4 * 3600000, score: { away: 1, home: 2 } });
const tw = g('tail', 'WIN', 2.15);
eq(stylesFor(tw).map((s) => s.id), ['ticket', 'slip', 'front', 'scoreboard'], 'four designs after the final');
eq(stylesFor(tw)[0].label, 'Receipt', 'ticket becomes the receipt');
eq([tw.kicker, tw.tone, tw.profitText, tw.when], ['CASHED', 'win', '+2.15u', 'FINAL'], 'tail win');
eq(tw.headline, '@h tailed Sharp Flow on CS and cashed 2.15 units.', 'tail win headline');
eq(tw.scoreLine, 'ShindeN 1 \u00b7 CS 2', 'final score');
eq(shareText('ticket', tw), 'Tailed Sharp Flow on CS ML \u2212186. Cashed +2.15u. sharpflowhq.com/?ref=h', 'tail win text');
const tl = g('tail', 'LOSS', -4);
eq([tl.tone, tl.profitText, tl.sentence], ['loss', '\u22124u', 'Tailed Sharp Flow. Lost this one.'], 'tail loss');
ok(shareText('slip', tl).includes('Lost 4u'), 'tail loss text');
const fw = g('fade', 'WIN', 3.2);
eq(fw.headline, '@h faded Sharp Flow on CS and won 3.2 units.', 'fade win headline');
ok(shareText('front', fw).startsWith('Faded Sharp Flow on CS ML \u2212186 and won +3.2u.'), 'fade win text');
const fl = g('fade', 'LOSS', -4);
eq(fl.headline, '@h faded Sharp Flow on CS. Sharp Flow won this one.', 'fade loss headline');
const pu = g('tail', 'PUSH', 0);
eq([pu.tone, pu.kicker, pu.sentence], ['push', 'PUSH', 'Push. Stake back.'], 'push');
eq(shareModel({ ...base, graded: true, outcome: 'WIN', profit: 1 }, { now: NOW }).scoreLine, null, 'no score, no line');

// ── scoreboard ──────────────────────────────────────────────────────────
const hist = [
  { stance: 'tail', outcome: 'WIN', profit: 1, commenceMs: 1 },
  { stance: 'tail', outcome: 'LOSS', profit: -2, commenceMs: 3 },
  { stance: 'fade', outcome: 'WIN', profit: 5, commenceMs: 2 },
  { stance: 'tail', outcome: 'PUSH', profit: 0, commenceMs: 4 },
  { stance: 'tail', outcome: null, profit: 0, commenceMs: 5 },
];
eq(stanceRecord(hist, 'tail'), { w: 1, l: 1, pu: 1, record: '1-1-1', units: -1, last: ['WIN', 'LOSS', 'PUSH'], lastIds: [null, null, null] }, 'tail record, oldest first');
eq(stanceRecord(hist, 'fade').record, '1-0', 'fade record');
eq(stanceRecord([{ id: 'a', stance: 'tail', outcome: 'WIN', commenceMs: 2 }, { id: 'b', stance: 'tail', outcome: 'LOSS', commenceMs: 1 }], 'tail').lastIds, ['b', 'a'], 'ids line up with the dots');
const sb = shareModel({ ...base, graded: true, outcome: 'WIN', profit: 2.15 }, { handle: 'h', graded: hist, now: NOW });
eq(shareText('scoreboard', sb), "Tailing Sharp Flow, I'm 1-1-1, \u22121u. sharpflowhq.com/?ref=h", 'scoreboard text');

// ── X ───────────────────────────────────────────────────────────────────
ok(xIntentUrl('a b & c').startsWith('https://x.com/intent/post?text=a%20b%20%26%20c'), 'x intent encodes');

console.log(`testPositionShare: ${n} checks passed`);
