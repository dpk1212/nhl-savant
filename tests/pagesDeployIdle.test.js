#!/usr/bin/env node
/**
 * Unit tests for scripts/pagesDeployIdle.js (no live GitHub calls).
 */
import assert from 'assert';
import { spawnSync } from 'child_process';
import { pagesBusyFromSnapshot, splitRunsByAge, STALE_RUN_SEC } from '../scripts/pagesDeployIdle.js';

function eq(actual, expected, msg) {
  assert.strictEqual(actual, expected, msg);
}

eq(pagesBusyFromSnapshot({ latestStatus: 'built' }), false, 'built is idle');
eq(pagesBusyFromSnapshot({ latestStatus: 'errored' }), false, 'errored is idle');
eq(pagesBusyFromSnapshot({ latestStatus: 'building' }), true, 'fresh building is busy');
eq(pagesBusyFromSnapshot({ latestStatus: 'queued' }), true, 'fresh queued build is busy');
eq(
  pagesBusyFromSnapshot({ latestStatus: 'building', latestAgeSec: 30 }),
  true,
  'building <3min with no runs is still busy',
);
eq(
  pagesBusyFromSnapshot({ latestStatus: 'building', latestAgeSec: 900 }),
  false,
  'stale building ghost with no runs is idle',
);
eq(
  pagesBusyFromSnapshot({ latestStatus: 'queued', latestAgeSec: 600 }),
  false,
  'stale queued ghost with no runs is idle',
);
eq(
  pagesBusyFromSnapshot({
    inProgress: 1,
    latestStatus: 'building',
    latestAgeSec: 900,
  }),
  true,
  'stale building WITH a dynamic run is still busy',
);
eq(pagesBusyFromSnapshot({ inProgress: 1, latestStatus: 'built' }), true, 'dynamic in_progress is busy');
eq(pagesBusyFromSnapshot({ queued: 2 }), true, 'dynamic queued is busy');
eq(pagesBusyFromSnapshot({ pending: 1 }), true, 'dynamic pending is busy');
eq(pagesBusyFromSnapshot({ waiting: 1 }), true, 'dynamic waiting is busy');
eq(pagesBusyFromSnapshot({ inProgress: '0', queued: '0', latestStatus: 'BUILT' }), false, 'case + string zeros');
eq(pagesBusyFromSnapshot({}), false, 'empty snapshot is idle');

// A run GitHub left "queued" for hours must not hold the gate shut.
{
  const now = Date.parse('2026-12-07T20:10:00Z');
  const at = (iso) => ({ created_at: iso });
  eq(STALE_RUN_SEC, 600, 'default: a dynamic run older than 10 minutes is not counted');
  assert.deepStrictEqual(
    splitRunsByAge([at('2026-12-07T19:27:46Z')], now),
    { live: 0, stale: 1 },
    'the 2026-12-07 ghost (queued 42 minutes) is stale',
  );
  assert.deepStrictEqual(
    splitRunsByAge([at('2026-12-07T20:09:20Z')], now),
    { live: 1, stale: 0 },
    'a deploy that started 40 seconds ago is live',
  );
  assert.deepStrictEqual(
    splitRunsByAge([at('2026-12-07T20:00:01Z')], now),
    { live: 1, stale: 0 },
    'just under 10 minutes is still live',
  );
  assert.deepStrictEqual(
    splitRunsByAge([at('2026-12-07T20:00:00Z')], now),
    { live: 0, stale: 1 },
    'exactly 10 minutes is stale',
  );
  assert.deepStrictEqual(
    splitRunsByAge([at('2026-12-07T19:27:46Z'), at('2026-12-07T20:09:50Z')], now),
    { live: 1, stale: 1 },
    'a ghost does not hide a real deploy',
  );
  assert.deepStrictEqual(
    splitRunsByAge([{}, { created_at: 'not a date' }], now),
    { live: 2, stale: 0 },
    'a run with no readable start time counts as live',
  );
  assert.deepStrictEqual(splitRunsByAge(undefined, now), { live: 0, stale: 0 }, 'no runs');
}

function runCli(snapshot) {
  return spawnSync(
    process.execPath,
    ['scripts/pagesDeployIdle.js', '--check'],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        PAGES_IDLE_SNAPSHOT: JSON.stringify(snapshot),
        GH_REPO: 'dpk1212/nhl-savant',
      },
    },
  );
}

const idle = runCli({ inProgress: 0, queued: 0, pending: 0, waiting: 0, latestStatus: 'built' });
eq(idle.status, 0, `idle CLI should exit 0, got ${idle.status} ${idle.stdout} ${idle.stderr}`);
assert.match(idle.stdout, /idle/, 'idle CLI logs idle');

const ghost = runCli({
  inProgress: 0,
  queued: 0,
  pending: 0,
  waiting: 0,
  latestStatus: 'building',
  latestAgeSec: 840,
});
eq(ghost.status, 0, `stale ghost CLI should exit 0, got ${ghost.status} ${ghost.stdout}`);
assert.match(ghost.stdout, /idle/, 'stale ghost CLI logs idle');
assert.match(ghost.stdout, /stale Pages ghost/, 'stale ghost CLI mentions recovery');

const ignored = runCli({ inProgress: 0, queued: 0, pending: 0, waiting: 0, latestStatus: 'built', staleRuns: 1 });
eq(ignored.status, 0, `ignored stale run CLI should exit 0, got ${ignored.status} ${ignored.stdout}`);
assert.match(ignored.stdout, /ignored 1 dynamic run/, 'the log says a stale run was ignored');

console.log('pagesDeployIdle tests: ok');
