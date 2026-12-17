/**
 * Instrument contract: ticket = vault Poly; tape = same-line books.
 * Five tickets: ML, run line, alt spread, total, alt total.
 * Usage: node tests/testTicketInstrument.mjs
 */
import assert from 'node:assert/strict';
import {
  americanFromPolyPrice,
  classifyFamily,
  classifyVariant,
  vaultTicket,
  vaultConsensusLine,
  walletsOnSide,
  tapeOnLine,
  tapeFromMeta,
  resolveInstrument,
  ticketAmerican,
  coherentTicket,
  stampJuice,
  stampTape,
  isBooklessMintFill,
  isEvenMoneyPlaceholder,
} from '../src/lib/ticketInstrument.js';

assert.equal(americanFromPolyPrice(0.554), -124);
assert.equal(americanFromPolyPrice(0.27), 270);
assert.equal(classifyFamily('spread'), 'SPREAD');
assert.equal(classifyFamily('total'), 'TOTAL');
assert.equal(classifyFamily('ml'), 'ML');
assert.equal(classifyVariant('ML', null, null), 'MAIN');
assert.equal(classifyVariant('SPREAD', 1.5, 1.5), 'MAIN');
assert.equal(classifyVariant('SPREAD', -1.5, 1.5), 'ALT');
assert.equal(classifyVariant('TOTAL', 8.5, 9.5), 'ALT');
assert.equal(classifyVariant('TOTAL', 9.5, 9.5), 'MAIN');

const runLinePos = [{
  side: 'away', entryLine: 1.5, avgPrice: 0.554, invested: 1022,
}];
assert.equal(vaultConsensusLine(runLinePos, 'away', 'SPREAD'), 1.5);
assert.equal(vaultTicket(runLinePos, { side: 'away', line: 1.5, family: 'SPREAD' }).american, -124);
assert.equal(vaultTicket(runLinePos, { side: 'away', line: 1.5, family: 'SPREAD' }).cents, 55);

// 1) Run line MAIN — ticket Poly −124, tape −143 → −135, never +270
const pinnSpread = {
  fairSpreadBook: 'draftkings',
  spreadCurrent: { homeLine: -1.5, awayLine: 1.5, homeOdds: 119, awayOdds: -135, isMain: true },
  spreadOpener: { homeLine: -1.5, awayLine: 1.5, homeOdds: 119, awayOdds: -143, isMain: true },
  spreadHistory: [
    { t: 1, awayLine: 1.5, awayOdds: -143, homeLine: -1.5, homeOdds: 119, isMain: true },
    { t: 2, awayLine: 1.5, awayOdds: -135, homeLine: -1.5, homeOdds: 119, isMain: true },
    { t: 2, awayLine: 1, awayOdds: 210, homeLine: -1, homeOdds: -259 },
  ],
  spreadLines: [
    { homeLine: -1.5, awayLine: 1.5, homeOdds: 119, awayOdds: -135, isMain: true },
  ],
};
const run = resolveInstrument({
  family: 'SPREAD',
  side: 'away',
  positions: runLinePos,
  pinnGame: pinnSpread,
  stampedLine: 1.5,
});
assert.equal(run.variant, 'MAIN');
assert.equal(run.line, 1.5);
assert.equal(run.ticket.american, -124);
assert.equal(ticketAmerican(run, 270), -124, 'vault ticket beats stamped +270');
assert.equal(run.tape.open, -143);
assert.equal(run.tape.now, -135);
assert.ok(run.tape.series.every((p) => p.odds === -143 || p.odds === -135),
  `run-line tape must not mix alt +1 juice, got ${JSON.stringify(run.tape.series)}`);

// Complementary handicap in the same history must not leak into +1.5 tape.
const mixedTape = tapeOnLine({
  spreadHistory: [
    { t: 1, awayLine: 1.5, awayOdds: -143, homeLine: -1.5, homeOdds: 119, isMain: true },
    { t: 2, awayLine: -1.5, awayOdds: 256, homeLine: 1.5, homeOdds: -310 },
    { t: 3, awayLine: 1.5, awayOdds: -121, homeLine: -1.5, homeOdds: 105, isMain: true },
  ],
}, { family: 'SPREAD', side: 'away', line: 1.5 });
assert.equal(mixedTape.open, -143);
assert.equal(mixedTape.now, -121);
assert.ok(!mixedTape.series.some((p) => p.odds === 256));

// 2) Alt spread — Cardinals -1.5 vs book MAIN +1.5. Ticket Poly; tape empty (no borrow).
const altPos = [{
  side: 'home', entryLine: -1.5, avgPrice: 0.33, invested: 500,
}];
const alt = resolveInstrument({
  family: 'SPREAD',
  side: 'home',
  positions: altPos,
  pinnGame: {
    ...pinnSpread,
    spreadCurrent: { homeLine: 1.5, awayLine: -1.5, homeOdds: -158, awayOdds: 140, isMain: true },
    spreadLines: [
      { homeLine: 1.5, awayLine: -1.5, homeOdds: -158, awayOdds: 140, isMain: true },
    ],
    spreadHistory: [
      { t: 1, homeLine: 1.5, awayLine: -1.5, homeOdds: -158, awayOdds: 140, isMain: true },
    ],
  },
});
assert.equal(alt.variant, 'ALT');
assert.equal(alt.line, -1.5);
assert.equal(alt.mainLine, 1.5);
assert.equal(alt.ticket.american, 203);
assert.equal(alt.tape.now, null, 'must not borrow MAIN −158 onto alt −1.5');
assert.equal(alt.tape.series.length, 0);

// 3) ML — ticket from Poly, tape from ML history (not spread)
const ml = resolveInstrument({
  family: 'ML',
  side: 'away',
  positions: [{ side: 'away', avgPrice: 0.375, invested: 800 }],
  pinnGame: {
    fairBook: 'lowvig',
    current: { away: 160, home: -179 },
    opener: { away: 158, home: -175 },
    history: [
      { t: 1, away: 158, home: -175 },
      { t: 2, away: 160, home: -179 },
    ],
  },
});
assert.equal(ml.variant, 'MAIN');
assert.equal(ml.line, null);
assert.equal(ml.ticket.american, 167);
assert.equal(ml.tape.open, 158);
assert.equal(ml.tape.now, 160);

// 4) Main total
const totPos = [{ side: 'over', entryLine: 8.5, avgPrice: 0.519, invested: 400 }];
const totPinn = {
  fairTotalBook: 'pinnacle',
  totalCurrent: { line: 8.5, overOdds: -108, underOdds: -108, isMain: true },
  totalOpener: { line: 8.5, overOdds: -102, underOdds: -118, isMain: true },
  totalHistory: [
    { t: 1, line: 8.5, overOdds: -102, underOdds: -118, isMain: true },
    { t: 2, line: 8.5, overOdds: -108, underOdds: -108, isMain: true },
    { t: 2, line: 9.5, overOdds: 172, underOdds: -212 },
  ],
  totalLines: [
    { line: 8.5, overOdds: -108, underOdds: -108, isMain: true },
  ],
};
const tot = resolveInstrument({
  family: 'TOTAL',
  side: 'over',
  positions: totPos,
  pinnGame: totPinn,
});
assert.equal(tot.variant, 'MAIN');
assert.equal(tot.line, 8.5);
assert.equal(tot.ticket.american, -108);
assert.equal(tot.tape.now, -108);
assert.ok(tot.tape.series.every((p) => p.odds === -102 || p.odds === -108));

// 5) Alt total — vault 8.5 vs MAIN 9.5. Tape only if history has 8.5.
const altTot = resolveInstrument({
  family: 'TOTAL',
  side: 'over',
  positions: totPos,
  pinnGame: {
    fairTotalBook: 'pinnacle',
    totalCurrent: { line: 9.5, overOdds: 114, underOdds: -133, isMain: true },
    totalHistory: [
      { t: 1, line: 9.5, overOdds: 110, underOdds: -130, isMain: true },
      { t: 1, line: 8.5, overOdds: -102, underOdds: -118 },
      { t: 2, line: 8.5, overOdds: -108, underOdds: -108 },
    ],
    totalLines: [
      { line: 9.5, overOdds: 114, underOdds: -133, isMain: true },
      { line: 8.5, overOdds: -108, underOdds: -108 },
    ],
  },
});
assert.equal(altTot.variant, 'ALT');
assert.equal(altTot.line, 8.5);
assert.equal(altTot.mainLine, 9.5);
assert.equal(altTot.ticket.american, -108);
assert.equal(altTot.tape.now, -108, 'alt tape uses 8.5 prints, not MAIN 9.5 +114');
assert.ok(!altTot.tape.series.some((p) => p.odds === 114));

// Cron meta: MAIN match → tape; ALT mismatch → empty tape
const metaTape = tapeFromMeta({
  spreadCurrent: { awayLine: 1.5, awayOdds: -135, homeLine: -1.5, homeOdds: 119 },
  fairSpreadBook: 'draftkings',
}, { family: 'SPREAD', side: 'away', line: 1.5 });
assert.equal(metaTape.now, -135);
const metaAlt = tapeFromMeta({
  spreadCurrent: { awayLine: -1.5, awayOdds: 140, homeLine: 1.5, homeOdds: -158 },
}, { family: 'SPREAD', side: 'home', line: -1.5 });
assert.equal(metaAlt.now, null);

// Mixed-sport leak: soccer Yes @ 15¢ must not average into the WNBA ML ticket.
const feverMix = resolveInstrument({
  family: 'ML',
  side: 'away',
  positions: [
    { side: 'away', avgPrice: 0.45, invested: 108, slug: 'wnba-ind-atl-2026-08-16' },
    { side: 'away', avgPrice: 0.15, invested: 59, slug: 'mex-ame-asl-2026-08-16-asl' },
    { side: 'away', avgPrice: 0.45, invested: 28, slug: 'wnba-ind-atl-2026-08-16' },
  ],
  pinnGame: {
    current: { away: 110, home: -130 },
    opener: { away: 118, home: -144 },
    history: [{ t: 1, away: 118, home: -144 }, { t: 2, away: 110, home: -130 }],
  },
});
assert.equal(feverMix.ticket.american, 122, 'majority WNBA slug stays +122, not soccer-blended +223');
assert.equal(feverMix.tape.now, 110);

// Live 2026-08-16 card: Atletico Ottawa 31¢ is exactly +223. Must not be the ticket.
const feverLive = resolveInstrument({
  family: 'ML',
  side: 'away',
  sport: 'WNBA',
  positions: [
    { side: 'away', avgPrice: 0.45, invested: 562, slug: 'wnba-ind-atl-2026-08-16' },
    { side: 'away', avgPrice: 0.31, invested: 260, slug: 'canpl-sup-ott-2026-08-16-ott' },
    { side: 'away', avgPrice: 0.45, invested: 108, slug: 'wnba-ind-atl-2026-08-16' },
    { side: 'away', avgPrice: 0.15, invested: 59, slug: 'mex-ame-asl-2026-08-16-asl' },
  ],
  pinnGame: {
    current: { away: 110, home: -130 },
    opener: { away: 118, home: -144 },
    history: [{ t: 1, away: 118, home: -144 }, { t: 2, away: 110, home: -130 }],
  },
});
assert.equal(feverLive.ticket.american, 122, 'Ottawa 31¢ / +223 is not a Fever ticket');
assert.equal(americanFromPolyPrice(0.31), 223);

// 6) CIN@CHC 2026-08-28 — vault Under 8.5 @ 0.47 vs MAIN O/U 9 −119.
// Hero must be Under 8.5 +113, never Under 9 +113 or Under 8.5 −119.
assert.equal(americanFromPolyPrice(0.47), 113);
const cinChcPinn = {
  fairTotalBook: 'pinnacle',
  totalCurrent: { line: 9, overOdds: -101, underOdds: -119, isMain: true },
  totalHistory: [
    { t: 1, line: 9, overOdds: -102, underOdds: -118, isMain: true },
    { t: 1, line: 8.5, overOdds: -128, underOdds: 108 },
    { t: 2, line: 8.5, overOdds: -130, underOdds: 108 },
  ],
  totalLines: [
    { line: 9, overOdds: -101, underOdds: -119, isMain: true },
    { line: 8.5, overOdds: -130, underOdds: 108 },
  ],
};
const cinChc = resolveInstrument({
  family: 'TOTAL',
  side: 'under',
  positions: [{ side: 'under', entryLine: 8.5, avgPrice: 0.47, invested: 63000 }],
  pinnGame: cinChcPinn,
  stampedLine: 9,
});
assert.equal(cinChc.variant, 'ALT');
assert.equal(cinChc.line, 8.5, 'vault 8.5 wins over stamped MAIN 9');
assert.equal(cinChc.mainLine, 9);
assert.equal(cinChc.ticket.american, 113);
assert.equal(cinChc.tape.now, 108, 'PIN/NOW is 8.5 tape, not MAIN −119');
const cinBound = coherentTicket(cinChc, { stampedLine: 9, stampedOdds: -119 });
assert.equal(cinBound.line, 8.5);
assert.equal(cinBound.odds, 113, 'vault Poly beats MAIN stamp juice');
assert.equal(cinBound.offMain, true);
assert.equal(stampJuice(cinBound, -119), 113);
assert.equal(stampTape(cinBound, cinChc.tape.now, -119), 108);

const cinNoPx = resolveInstrument({
  family: 'TOTAL',
  side: 'under',
  positions: [{ side: 'under', entryLine: 8.5, invested: 63000 }],
  pinnGame: cinChcPinn,
  stampedLine: 9,
});
const cinNoPxBound = coherentTicket(cinNoPx, { stampedLine: 9, stampedOdds: -119 });
assert.equal(cinNoPxBound.line, 8.5);
assert.equal(cinNoPxBound.odds, 108, 'no Poly → same-line tape, never MAIN −119');
assert.equal(stampJuice(cinNoPxBound, -119), 108);

// Alt spread: vault −1.5 Poly must not take MAIN +1.5 juice.
const altSpreadBound = coherentTicket(alt, { stampedLine: 1.5, stampedOdds: -158 });
assert.equal(altSpreadBound.line, -1.5);
assert.equal(altSpreadBound.odds, 203);
assert.equal(altSpreadBound.offMain, true);
assert.equal(stampJuice(altSpreadBound, -158), 203);
assert.equal(stampTape(altSpreadBound, null, -158), null, 'no alt tape → do not borrow MAIN');

// 7) CHI@TEN 2026-08-29 — Bears +2.5 vault Poly ~48%/+106 vs PIN −108 on same line.
// Hero must pair +2.5 with book spread juice, not ML-style Poly +106/+110.
const chiTenPos = [
  { side: 'away', entryLine: 2.5, avgPrice: 0.49, invested: 1960, title: 'Spread: TEN (-2.5)' },
  { side: 'away', entryLine: 2.5, avgPrice: 0.479, invested: 2042, title: 'Spread: TEN (-2.5)' },
];
const chiTenPinn = {
  fairSpreadBook: 'pinnacle',
  spreadCurrent: { homeLine: -1, awayLine: 1, homeOdds: -104, awayOdds: -112, isMain: true },
  spreadHistory: [
    { t: 1, awayLine: 2.5, awayOdds: -105, homeLine: -2.5, homeOdds: -105, isMain: true },
    { t: 2, awayLine: 2.5, awayOdds: -108, homeLine: -2.5, homeOdds: -108, isMain: true },
    { t: 3, awayLine: 1, awayOdds: -112, homeLine: -1, homeOdds: -104, isMain: true },
  ],
  spreadLines: [
    { homeLine: -1, awayLine: 1, homeOdds: -104, awayOdds: -112, isMain: true },
  ],
};
const chiTen = resolveInstrument({
  family: 'SPREAD',
  side: 'away',
  positions: chiTenPos,
  pinnGame: chiTenPinn,
  stampedLine: 2.5,
  awayName: 'Bears',
  homeName: 'Titans',
});
assert.equal(chiTen.line, 2.5);
assert.equal(chiTen.mainLine, 1);
assert.equal(chiTen.variant, 'ALT');
assert.equal(chiTen.ticket.american, 106, 'Poly receipt stays +106 for PM cell');
assert.equal(chiTen.tape.now, -108);
const chiBound = coherentTicket(chiTen, { stampedLine: 2.5, stampedOdds: 110 });
assert.equal(chiBound.line, 2.5);
assert.equal(chiBound.odds, -108, 'spread hero pairs +2.5 with book −108, not Poly +110');
assert.equal(chiBound.offMain, true);
assert.equal(stampJuice(chiBound, 110), -108);

// T-15: live vault 8.5 must not overwrite a sealed Under 9.5 stamp
// (SDP/CIN 2026-08-31 — LOCKED hero flipped after freeze).
const sdpFrozen = resolveInstrument({
  family: 'TOTAL',
  side: 'under',
  freezeAtMs: 1_700_000_000_000,
  stampedLine: 9.5,
  positions: [
    { side: 'under', entryLine: 8.5, avgPrice: 0.51, invested: 900 },
    { side: 'under', entryLine: 9.5, avgPrice: 0.49, invested: 100 },
  ],
  pinnGame: {
    fairTotalBook: 'pinnacle',
    totalCurrent: { line: 8.5, overOdds: -110, underOdds: -110, isMain: true },
    totalHistory: [
      { t: 1, line: 9.5, overOdds: 100, underOdds: -120, isMain: true },
      { t: 2, line: 8.5, overOdds: -110, underOdds: -110, isMain: true },
    ],
    totalLines: [
      { line: 8.5, overOdds: -110, underOdds: -110, isMain: true },
      { line: 9.5, overOdds: 100, underOdds: -120 },
    ],
  },
});
assert.equal(sdpFrozen.line, 9.5, 'frozen stamp 9.5 beats live vault 8.5');
assert.equal(sdpFrozen.mainLine, 8.5);
assert.equal(sdpFrozen.variant, 'ALT');
const sdpLive = resolveInstrument({
  family: 'TOTAL',
  side: 'under',
  stampedLine: 9.5,
  positions: [
    { side: 'under', entryLine: 8.5, avgPrice: 0.51, invested: 900 },
  ],
  pinnGame: {
    totalCurrent: { line: 8.5, overOdds: -110, underOdds: -110, isMain: true },
    totalLines: [{ line: 8.5, overOdds: -110, underOdds: -110, isMain: true }],
  },
});
assert.equal(sdpLive.line, 8.5, 'pre-freeze vault still wins so Engine can move');

// Liberty 2026-10-02: two wallets, heaviest money on −3.5, book main −6.5.
// The ticket is the main. One wallet on an alt still keeps that alt.
const libertyPinn = {
  spreadCurrent: { awayLine: -6.5, homeLine: 6.5, awayOdds: -110, homeOdds: -110, isMain: true },
  spreadLines: [{ awayLine: -6.5, homeLine: 6.5, awayOdds: -110, homeOdds: -110, isMain: true }],
};
const liberty = resolveInstrument({
  family: 'SPREAD',
  side: 'away',
  positions: [
    { side: 'away', wallet: '0xaaa111', entryLine: -3.5, avgPrice: 0.53, invested: 4100 },
    { side: 'away', wallet: '0xbbb222', entryLine: -6.5, avgPrice: 0.52, invested: 800 },
  ],
  pinnGame: libertyPinn,
  stampedLine: -6.5,
});
assert.equal(walletsOnSide([
  { side: 'away', wallet: '0xaaa111' },
  { side: 'away', wallet: '0xbbb222' },
  { side: 'away', wallet: '0xaaa111' },
], 'away'), 2);
assert.equal(liberty.line, -6.5, 'two wallets use the main, not the heavier alt');
assert.equal(liberty.variant, 'MAIN');
const oneAlt = resolveInstrument({
  family: 'SPREAD',
  side: 'away',
  positions: [
    { side: 'away', wallet: '0xaaa111', entryLine: -3.5, avgPrice: 0.53, invested: 4100 },
  ],
  pinnGame: libertyPinn,
  stampedLine: -6.5,
});
assert.equal(oneAlt.line, -3.5, 'one wallet keeps their alt');

// Hurricanes @ Utah 2026-12-17: the lock is the puck line −1.5. The only
// qualified wallet is on +2.5. That plus number is the other side of the
// bet, so it does not replace the stamp.
const canesPinn = {
  spreadCurrent: { awayLine: -1.5, homeLine: 1.5, awayOdds: 131, homeOdds: -148, isMain: true },
  spreadLines: [
    { awayLine: -1.5, homeLine: 1.5, awayOdds: 131, homeOdds: -148, isMain: true },
    { awayLine: 2.5, homeLine: -2.5, awayOdds: -957, homeOdds: 621 },
  ],
};
const canes = resolveInstrument({
  family: 'SPREAD',
  side: 'away',
  positions: [
    { side: 'away', wallet: '0x70be3f', entryLine: 2.5, avgPrice: 0.89, invested: 45 },
  ],
  pinnGame: canesPinn,
  stampedLine: -1.5,
});
assert.equal(canes.line, -1.5, 'stamped puck line stays when one wallet is on the plus alt');
assert.equal(canes.variant, 'MAIN');
assert.equal(canes.tape.now, 131, 'price stays on the puck line');

assert.equal(isBooklessMintFill(0.5, 0.635, 'ATP', 'ML'), true);
assert.equal(isBooklessMintFill(0.5, 0.51, 'ATP', 'ML'), false);
assert.equal(isBooklessMintFill(0.5, 0.635, 'NFL', 'ML'), false);
assert.equal(isEvenMoneyPlaceholder(-100, -174), true);
assert.equal(isEvenMoneyPlaceholder(-174, -174), false);
assert.equal(isEvenMoneyPlaceholder(-110, -124), false);

// Shang ML 2026-11-12: 50¢ mint vs 63.5¢ board must not price even money.
const shangMint = vaultTicket([
  { side: 'home', avgPrice: 0.5, curPrice: 0.635, invested: 135 },
  { side: 'home', avgPrice: 0.64, curPrice: 0.635, invested: 11 },
], { side: 'home', family: 'ML', sport: 'ATP' });
assert.equal(shangMint.american, -178, `mint skipped, real 64¢ fill, got ${shangMint.american}`);

const shangMintOnly = vaultTicket([
  { side: 'home', avgPrice: 0.5, curPrice: 0.635, invested: 135 },
], { side: 'home', family: 'ML', sport: 'ATP' });
assert.equal(shangMintOnly.american, -174, `mint-only falls through to board, got ${shangMintOnly.american}`);

console.log('testTicketInstrument: ok');
