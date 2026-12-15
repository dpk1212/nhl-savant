import assert from 'node:assert/strict';
import { booklessLockedStakeOdds, booklessStakeOdds, isBooklessMlSport } from '../src/lib/ticketInstrument.js';

assert.equal(isBooklessMlSport('CS2'), true);
assert.equal(isBooklessMlSport('ATP'), true);
assert.equal(isBooklessMlSport('LOL'), true);
assert.equal(isBooklessMlSport('NBA'), false);

// BakS ML 2026-11-13: sealed at −101, live board −700. Stake stays −101.
assert.equal(booklessLockedStakeOdds(-101, -700), -101);
assert.equal(booklessLockedStakeOdds(-200, -200), -200);
assert.equal(booklessLockedStakeOdds(119, -150), 119);
assert.equal(booklessLockedStakeOdds(null, -700), -700);
assert.equal(booklessLockedStakeOdds(0, -174), -174);

// Open ticket: the live board is the stake. Voelzke fill −117, board −135.
assert.equal(booklessStakeOdds(-117, -135), -135);
assert.equal(booklessStakeOdds(-117, -135, { sealed: false }), -135);
assert.equal(booklessStakeOdds(null, -135, { sealed: false }), -135);
assert.equal(booklessStakeOdds(-117, null, { sealed: false }), -117);
// Sealed ticket: the stamp stays. BakS −101 vs in-play −700.
assert.equal(booklessStakeOdds(-101, -700, { sealed: true }), -101);
assert.equal(booklessStakeOdds(null, -700, { sealed: true }), -700);

console.log('bookless locked stake ok');
