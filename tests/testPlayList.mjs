import assert from 'node:assert/strict';
import { planPlayList, levelRange, pickLevel, resolveMode, fmtUnits } from '../src/lib/playList.js';
import { unscaleUnits, scaleUnits } from '../src/lib/unitDisplayScale.js';

const NOW = Date.UTC(2026, 11, 8, 20, 0, 0);
const MIN = 60000;
const pick = (key, units, sport, startInMin, extra = {}) => ({
  key, units, sport, commenceMs: NOW + startInMin * MIN,
  gameTime: new Date(NOW + startInMin * MIN).toISOString(), isMonitoring: !(units > 0), ...extra,
});

const slate = [
  pick('a', 1, 'NBA', 300),
  pick('b', 4, 'ATP', 5),
  pick('c', 2, 'CBB', 60),
  pick('d', 2, 'NBA', 400),
  pick('e', 1, 'CBB', 90),
  pick('f', 0.5, 'NHL', 200),
  pick('g', 1, 'NHL', 500),
  pick('h', 3, 'NFL', 30, { outcome: 'WIN', status: 'COMPLETED' }),
  pick('t1', 0, 'NBA', 100),
  pick('t2', 0, 'NHL', 50),
];

// Strength: strongest group first, one group per level present.
const s = planPlayList(slate, { now: NOW });
assert.deepEqual(s.groups.map((g) => g.title), ['Max', 'Very strong', 'Strong', 'Solid']);
assert.deepEqual(s.groups.map((g) => g.level), [4, 3, 2, 1]);
assert.equal(s.groups[0].note, '4\u20135u \u00b7 1 play');
assert.equal(s.groups[2].note, '1.5\u20132.5u \u00b7 2 plays');
assert.equal(s.groups[3].note, 'up to 1u \u00b7 4 plays');

// Only the lightest group folds, and only when it is long enough.
assert.equal(s.groups[3].rows.length, 2);
assert.equal(s.groups[3].folded.length, 2);
assert.equal(s.groups[3].foldLabel, '2 more solid plays');
assert.equal(s.groups[2].folded.length, 0);
const short = planPlayList(slate.filter((p) => p.key !== 'g'), { now: NOW });
assert.equal(short.groups[3].rows.length, 3);
assert.equal(short.groups[3].folded.length, 0);

// Every staked play is in exactly one place; no-stake positions stay apart.
const seen = s.groups.flatMap((g) => [...g.rows, ...g.folded]).map((p) => p.key).sort();
assert.deepEqual(seen, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
assert.deepEqual(s.tracked.map((p) => p.key).sort(), ['t1', 't2']);
assert.equal(s.trackedLabel, 'No stake \u00b7 2 positions we are tracking');
assert.equal(s.summary.text, '8 plays \u00b7 14.5u staked \u00b7 2 more with no stake');
assert.equal(s.first.key, 'b');

// The fold never hides a bigger stake than the rows above it.
const solid = s.groups[3];
assert.ok(Math.min(...solid.rows.map((p) => p.units)) >= Math.max(...solid.folded.map((p) => p.units)));

// Lock time: locked and about to start, then soon, later, live, settled, each in start order.
const t = planPlayList([...slate, pick('live', 2, 'NHL', -20), pick('b2', 1, 'NBA', 12)], { mode: 'time', sort: 'time', now: NOW });
assert.deepEqual(t.groups.map((g) => g.id), ['starting', 'soon', 'open', 'live', 'settled']);
assert.deepEqual(t.groups.map((g) => g.title), ['Locked \u00b7 starts soon', 'Locks within the hour', 'Locks later', 'Live', 'Settled']);
assert.deepEqual(t.groups[0].rows.map((p) => p.key), ['b', 'b2']);
assert.equal(t.groups[0].note, '5u \u00b7 2 plays');
assert.deepEqual(t.groups[1].rows.map((p) => p.key), ['c']);
assert.deepEqual(t.groups[2].rows.map((p) => p.key), ['e', 'f', 'a', 'd', 'g']);
assert.deepEqual(t.groups[3].rows.map((p) => p.key), ['live']);
assert.deepEqual(t.groups[4].rows.map((p) => p.key), ['h']);
assert.ok(t.groups.every((g) => g.folded.length === 0));
// The play about to start is the one the wide page opens.
assert.equal(t.first.key, 'b');

// The fifteen minutes run from the lock to the start, both ends in the right group.
const edge = (startInMin) => planPlayList([pick('x', 1, 'NBA', startInMin)], { mode: 'time', now: NOW }).groups[0].id;
assert.equal(edge(16), 'soon');
assert.equal(edge(15), 'starting');
assert.equal(edge(1), 'starting');
assert.equal(edge(0), 'live');
assert.equal(edge(75), 'soon');
assert.equal(edge(76), 'open');

// A pick with no start time is not called locked.
const blind = planPlayList([{ key: 'x', units: 1, sport: 'NBA' }], { mode: 'time', now: NOW });
assert.equal(blind.groups[0].id, 'open');

// Sport: most units first.
const sp = planPlayList(slate, { mode: 'sport', now: NOW });
assert.deepEqual(sp.groups.map((g) => g.id), ['ATP', 'CBB', 'NBA', 'NFL', 'NHL']);
assert.equal(sp.groups[1].note, '3u \u00b7 2 plays');
assert.deepEqual(sp.groups[2].rows.map((p) => p.key), ['d', 'a']);

// Half-size book: the level stays on the full stake, the range is in shown units.
assert.equal(unscaleUnits(scaleUnits(3.5, 'conservative'), 'conservative'), 3.5);
assert.equal(unscaleUnits(2, 'full'), 2);
assert.equal(pickLevel({ units: 2 }, 'conservative').name, 'Max');
assert.equal(pickLevel({ units: 2 }, 'full').name, 'Strong');
assert.equal(levelRange(4, 'conservative'), '2\u20132.5u');
assert.equal(levelRange(2, 'conservative'), '0.75\u20131.25u');
assert.equal(levelRange(1, 'conservative'), 'up to 0.5u');
assert.equal(levelRange(3, 'full'), '3\u20133.5u');
const half = planPlayList([pick('m', 2, 'NBA', 300), pick('n', 0.5, 'NBA', 300)], { now: NOW, scale: 'conservative' });
assert.deepEqual(half.groups.map((g) => g.title), ['Max', 'Solid']);

// Empty and no-stake-only slates.
assert.equal(planPlayList([], { now: NOW }).summary.text, 'No plays yet');
const only = planPlayList([pick('t', 0, 'NBA', 10)], { now: NOW });
assert.equal(only.summary.text, 'No plays yet \u00b7 1 with no stake');
assert.equal(only.trackedLabel, 'No stake \u00b7 1 position we are tracking');
assert.equal(only.first.key, 't');

// A staked flag with no units is not a play.
assert.equal(pickLevel({ units: 0, isMonitoring: false }), null);
assert.equal(pickLevel({ units: 2, isMonitoring: true }), null);

assert.equal(resolveMode(true, 'time'), 'sport');
assert.equal(resolveMode(false, 'time'), 'time');
assert.equal(resolveMode(false, 'profit'), 'strength');
assert.equal(fmtUnits(14.5), '14.5u');
assert.equal(fmtUnits(3), '3u');
assert.equal(fmtUnits(0.75), '0.75u');

console.log('testPlayList: all passed');
