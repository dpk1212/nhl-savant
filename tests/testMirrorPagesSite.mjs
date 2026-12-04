/**
 * scripts/mirrorPagesSite.sh against throwaway local repos. No network.
 *
 *   pages.git   stands in for this repo's gh-pages
 *   ghp         the fetch loop's shallow clone of it
 *   mirror.git  stands in for the publish-only repo on the second address
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SCRIPT = resolve('scripts/mirrorPagesSite.sh');
const root = mkdtempSync(join(tmpdir(), 'mirror-test-'));
const PAGES = join(root, 'pages.git');
const MIRROR = join(root, 'mirror.git');
const SEED = join(root, 'seed');
let GHP = join(root, 'ghp');

const GIT_ENV = {
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null',
};

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function run(env = {}, src = GHP) {
  const clean = { ...process.env, ...GIT_ENV };
  for (const k of Object.keys(clean)) if (k.startsWith('SITE_MIRROR_') || k.startsWith('PAGES_IDLE_')) delete clean[k];
  return spawnSync('bash', [SCRIPT, src], { encoding: 'utf8', env: { ...clean, ...env } });
}

const ON = { SITE_MIRROR_REPO: 'owner/site', SITE_MIRROR_CNAME: 'sharpflowhq.com', SITE_MIRROR_REMOTE: MIRROR, SITE_MIRROR_SKIP_IDLE: '1' };

function mirrorTip() {
  const out = spawnSync('git', ['--git-dir', MIRROR, 'rev-parse', '-q', '--verify', 'refs/heads/gh-pages'], { encoding: 'utf8' });
  return out.status === 0 ? out.stdout.trim() : '';
}
function mirrorFile(path) {
  return git(root, '--git-dir', MIRROR, 'show', `refs/heads/gh-pages:${path}`);
}
function listing(gitDirArgs, ref) {
  return git(root, ...gitDirArgs, 'ls-tree', '-r', ref).split('\n').filter((l) => !/\tCNAME$/.test(l)).join('\n');
}
function sourceState() {
  return {
    head: git(GHP, 'rev-parse', 'HEAD'),
    published: git(GHP, 'rev-parse', 'refs/remotes/origin/gh-pages'),
    status: git(GHP, 'status', '--porcelain'),
    cname: readFileSync(join(GHP, 'CNAME'), 'utf8'),
    index: git(GHP, 'ls-files', '-s'),
  };
}

try {
  // ── set up ────────────────────────────────────────────────────────────
  git(root, 'init', '-q', '--bare', PAGES);
  git(root, 'init', '-q', '--bare', MIRROR);
  mkdirSync(join(SEED, 'assets'), { recursive: true });
  git(SEED, 'init', '-q');
  git(SEED, 'checkout', '-q', '-b', 'gh-pages');
  writeFileSync(join(SEED, 'CNAME'), 'nhlsavant.com\n');
  writeFileSync(join(SEED, '.nojekyll'), '');
  writeFileSync(join(SEED, 'index.html'), '<html>site</html>\n');
  writeFileSync(join(SEED, 'OneSignalSDKWorker.js'), 'importScripts("x");\n');
  writeFileSync(join(SEED, 'polymarket_data.json'), '{"cycle":1}\n');
  writeFileSync(join(SEED, 'assets', 'index-abc.js'), 'console.log(1)\n');
  git(SEED, 'add', '-A');
  git(SEED, 'commit', '-q', '-m', 'Deploy cycle 1');
  git(SEED, 'push', '-q', PAGES, 'HEAD:gh-pages');
  git(root, 'clone', '-q', '--depth', '1', '--branch', 'gh-pages', `file://${PAGES}`, GHP);

  // ── off by default ────────────────────────────────────────────────────
  let r = run({});
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /not configured/);
  r = run({ SITE_MIRROR_REPO: 'owner/site', SITE_MIRROR_CNAME: 'sharpflowhq.com' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /no deploy key/);
  assert.equal(mirrorTip(), '', 'nothing pushed while unconfigured');

  // ── refuses a CNAME that is not one bare hostname ─────────────────────
  for (const bad of ['https://sharpflowhq.com', 'sharpflowhq.com/', 'sharpflowhq', 'a b.com', 'SharpFlowHQ.com', '-x.com']) {
    r = run({ ...ON, SITE_MIRROR_CNAME: bad });
    assert.equal(r.status, 1, `bad domain ${bad} must fail`);
  }
  r = run({ ...ON, SITE_MIRROR_REPO: 'not a repo' });
  assert.equal(r.status, 1);
  assert.equal(mirrorTip(), '', 'nothing pushed on bad input');

  // ── first copy ────────────────────────────────────────────────────────
  const before = sourceState();
  r = run(ON);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /pushed/);
  const tip1 = mirrorTip();
  assert.ok(tip1, 'copy has a gh-pages branch');
  assert.equal(mirrorFile('CNAME'), 'sharpflowhq.com', 'copy answers on the second address');
  assert.equal(
    listing(['--git-dir', MIRROR], 'refs/heads/gh-pages'),
    listing(['-C', GHP], 'refs/remotes/origin/gh-pages'),
    'every other file is the same blob at the same path',
  );
  assert.equal(git(root, '--git-dir', MIRROR, 'rev-list', '--count', 'refs/heads/gh-pages'), '1', 'copy holds one commit');
  assert.deepEqual(sourceState(), before, 'the loop clone is untouched');

  // ── nothing changed: no push ──────────────────────────────────────────
  r = run(ON);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /already current/);
  assert.equal(mirrorTip(), tip1);

  // ── a data cycle lands on gh-pages ────────────────────────────────────
  writeFileSync(join(GHP, 'polymarket_data.json'), '{"cycle":2}\n');
  git(GHP, 'add', 'polymarket_data.json');
  git(GHP, 'commit', '-q', '-m', 'Data cycle 2');
  git(GHP, 'push', '-q', 'origin', 'HEAD');
  r = run(ON);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const tip2 = mirrorTip();
  assert.notEqual(tip2, tip1);
  assert.equal(mirrorFile('polymarket_data.json'), '{"cycle":2}');
  assert.equal(mirrorFile('CNAME'), 'sharpflowhq.com');
  assert.equal(git(root, '--git-dir', MIRROR, 'rev-list', '--count', 'refs/heads/gh-pages'), '1', 'still one commit');
  assert.equal(readFileSync(join(GHP, 'CNAME'), 'utf8'), 'nhlsavant.com\n');

  // ── a data commit that never reached gh-pages is not copied ───────────
  writeFileSync(join(GHP, 'polymarket_data.json'), '{"cycle":"unpushed"}\n');
  git(GHP, 'commit', '-q', '-am', 'Data cycle 3 (push failed)');
  r = run(ON);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /already current/);
  assert.equal(mirrorTip(), tip2);
  git(GHP, 'reset', '-q', '--hard', 'refs/remotes/origin/gh-pages');

  // ── Pages busy on the copy: skip, do not fail ─────────────────────────
  writeFileSync(join(GHP, 'polymarket_data.json'), '{"cycle":4}\n');
  git(GHP, 'commit', '-q', '-am', 'Data cycle 4');
  git(GHP, 'push', '-q', 'origin', 'HEAD');
  const guarded = { ...ON };
  delete guarded.SITE_MIRROR_SKIP_IDLE;
  r = run({ ...guarded, PAGES_IDLE_SNAPSHOT: JSON.stringify({ inProgress: 1, latestStatus: 'building' }) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /skipping this cycle/);
  assert.equal(mirrorTip(), tip2, 'no push on top of an in-flight deploy');
  r = run({ ...guarded, PAGES_IDLE_SNAPSHOT: JSON.stringify({ latestStatus: 'built' }) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const tip4 = mirrorTip();
  assert.notEqual(tip4, tip2, 'next cycle catches the copy up');
  assert.equal(mirrorFile('polymarket_data.json'), '{"cycle":4}');

  // ── full deploy: gh-pages replaced, loop re-clones ────────────────────
  writeFileSync(join(SEED, 'index.html'), '<html>site v2</html>\n');
  writeFileSync(join(SEED, 'polymarket_data.json'), '{"cycle":5}\n');
  git(SEED, 'add', '-A');
  git(SEED, 'commit', '-q', '--amend', '-m', 'Deploy cycle 5');
  git(SEED, 'push', '-q', '-f', PAGES, 'HEAD:gh-pages');
  rmSync(GHP, { recursive: true, force: true });
  git(root, 'clone', '-q', '--depth', '1', '--branch', 'gh-pages', `file://${PAGES}`, GHP);
  r = run(ON);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(mirrorFile('index.html'), '<html>site v2</html>');
  assert.equal(mirrorFile('CNAME'), 'sharpflowhq.com');
  assert.equal(
    listing(['--git-dir', MIRROR], 'refs/heads/gh-pages'),
    listing(['-C', GHP], 'refs/remotes/origin/gh-pages'),
  );
  assert.equal(git(root, '--git-dir', MIRROR, 'rev-list', '--count', 'refs/heads/gh-pages'), '1');

  // ── copy unreachable: exit 1, source untouched ────────────────────────
  const beforeFail = sourceState();
  r = run({ ...ON, SITE_MIRROR_REMOTE: join(root, 'missing.git') });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /cannot reach/);
  assert.deepEqual(sourceState(), beforeFail);

  // ── not a clone ───────────────────────────────────────────────────────
  r = run(ON, join(root, 'nope'));
  assert.equal(r.status, 1);

  console.log('mirrorPagesSite ok');
} finally {
  rmSync(root, { recursive: true, force: true });
}
