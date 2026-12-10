/**
 * The proof saved with a tail or fade: sharp money and records, the
 * Pinnacle tape, our record, and the sentences the share cards lead with.
 * Usage: node tests/testShareProof.mjs
 */
import assert from 'node:assert/strict';
import { proofFromFace, proofLines } from '../src/lib/shareProof.js';
import { proofLead, shareModel, shareText, stylesFor } from '../src/lib/positionShare.js';
import { summarizeRecords } from '../src/lib/cardRecords.js';

let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const ok = (c, m) => { assert.ok(c, m); n++; };

const NOW = Date.parse('2026-12-10T19:00:00Z');
const tape = (marks) => marks.split('').map((c, i) => ({ date: `2026-11-${String(10 + i).padStart(2, '0')}`, won: c === 'W' ? 1 : 0 }));
const t0 = NOW / 1000 - 8 * 3600;
const face = {
  sport: 'CS2', marketType: 'ml', units: 4, fullUnits: 4, pickLabel: 'CS ML', away: 'ShindeN', home: 'CS', side: 'home',
  bestBook: 'Polymarket', lockOdds: -170,
  mapWallets: [
    { short: '806c4a', side: 'ours', invested: 2500, proven: true, whitelist: 'CONFIRMED', whitelisted: true, wins: 39, losses: 20, bookPnl: 28500, l30Roi: 16.4, sizeRatio: 13.9, recent: tape('WWLWLLWWLWWWLWLLWWLW') },
    { short: 'fc3aa6', side: 'ours', invested: 300, proven: false },
  ],
  pinPath: [
    { t: t0, odds: -170, max: 5000 },
    { t: t0 + 7200, odds: -175, max: 7000 },
    { t: t0 + 14400, odds: -182, max: 10000 },
    { t: t0 + 21600, odds: -186, max: 12000 },
  ],
  pinnMovePp: 2.1,
};
const pnl = [];
for (let i = 1; i <= 10; i++) pnl.push({ date: `2026-12-0${(i % 9) + 1}`, sport: 'CS2', marketType: 'ml', units: 4, outcome: i % 3 ? 'WIN' : 'LOSS', profit: i % 3 ? 2 : -4 });
const records = summarizeRecords(pnl, NOW);

// ── snapshot ────────────────────────────────────────────────────────────
const proof = proofFromFace(face, records, NOW);
eq([proof.sharp.usd, proof.sharp.n, proof.sharp.pct, proof.sharp.oppN], [2500, 1, 100, 0], 'sharp money and share');
eq([proof.sharp.win, proof.sharp.record, proof.sharp.l30, proof.sharp.lifetime], ['66.1%', '39\u201320', '+16.4%', '+$28.5K'], 'the sharp book');
eq(proof.sharp.dots.length, 20, 'last 20');
eq(proof.sharp.size, 13.9, 'size against usual');
eq([proof.tape.open, proof.tape.now, proof.tape.maxOpen, proof.tape.maxNow], [-170, -186, 5000, 12000], 'tape ends and limits');
eq(proof.tape.pts.length, 4, 'tape points');
ok(proof.ours.level && proof.ours.level.name === 'Max', 'stake level');
ok(proof.ours.cell && proof.ours.cell.n > 0, 'record in this sport and market');
ok(!JSON.stringify(proof).includes('806c4a'), 'no wallet ids');
ok(JSON.stringify(proof).length < 2500, 'small enough to keep on the position');
eq(proofFromFace(null), null, 'no face');
eq(proofFromFace({ sport: 'NBA' }, null), null, 'nothing to prove');
const many = { ...face, pinPath: Array.from({ length: 80 }, (_, i) => ({ t: t0 + i * 60, odds: -150 - i, max: 1000 + i })) };
eq(proofFromFace(many, null, NOW).tape.pts.length, 24, 'long tapes are thinned');
eq(proofFromFace(many, null, NOW).tape.pts[23].o, -229, 'keeps the last point');

// ── lines ───────────────────────────────────────────────────────────────
const L = proofLines(proof, { stance: 'tail', myOdds: -170 });
eq([L.money, L.moneyPct, L.unopposed, L.size, L.tapeFrom, L.tapeTo, L.limitFrom, L.limitTo, L.limitUp], ['$2.5K', '100%', true, '13.9\u00d7', '\u2212170', '\u2212186', '$5K', '$12K', true], 'card lines');
eq(L.beatClose, '\u2212186', 'tail at −170 beat the move to −186');
eq(proofLines(proof, { stance: 'tail', myOdds: -190 }).beatClose, null, 'worse than the close');
eq(proofLead(L, true), 'A sharp bet 13.9\u00d7 their usual size.', 'lead with size');
eq(proofLead({ ...L, size: null }, true), '$2.5K of sharp money, nothing sharp against it.', 'then unopposed money');
eq(proofLead(L, false), 'Fading $2.5K of sharp money.', 'fade lead');
eq(proofLead(null), null, 'no proof, no lead');

// ── the model and designs ───────────────────────────────────────────────
const pos = {
  id: 'p1', stance: 'tail', sport: 'CS2', marketType: 'ml', team: 'CS', away: 'ShindeN', home: 'CS', selection: 'CS ML',
  odds: -170, units: 4, ourUnits: 4, level: 'Max', toWin: 2.35, sharpsWith: ['806c4a'], sharpsAgainst: [],
  commenceMs: NOW + 3 * 3600000, createdAt: NOW - 3600000, proof,
};
const m = shareModel(pos, { handle: 'h', now: NOW });
eq(m.sentence, 'A sharp bet 13.9\u00d7 their usual size.', 'the card leads with the proof');
eq(stylesFor(m).map((s) => s.id), ['ticket', 'tape', 'sharps', 'record', 'slip', 'front', 'poll', 'countdown'], 'every design with full proof');
eq(stylesFor(m)[0].label, 'Sharp alert', 'first design');
eq(stylesFor(shareModel({ ...pos, proof: null }, { now: NOW })).map((s) => s.id), ['ticket', 'slip', 'front', 'poll', 'countdown'], 'no proof: no data designs');
ok(shareText('tape', m).includes('Pinnacle \u2212170 to \u2212186, limit $12K'), 'tape post text');
ok(shareText('sharps', m).includes('Sharps on it: 39\u201320, $2.5K in'), 'sharps post text');
ok(shareText('record', m).includes('Our max plays:'), 'record post text');
const won = shareModel({ ...pos, graded: true, outcome: 'WIN', profit: 2.35 }, { handle: 'h', now: NOW + 5 * 3600000 });
eq(stylesFor(won).map((s) => s.id), ['ticket', 'tape', 'sharps', 'slip', 'front', 'scoreboard'], 'graded designs');
ok(shareText('tape', won).includes('Closed \u2212186'), 'beat the close in the post');

console.log(`testShareProof: ${n} checks passed`);
