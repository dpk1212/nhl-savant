/**
 * Deploys firestore.rules through the Firebase Rules API, but only if the
 * live rules are exactly the repo's rules at --expect (a git ref), so
 * console edits are never overwritten. Prints the difference and stops
 * otherwise. --check reads and compares without deploying.
 *
 *   node scripts/ops/deployFirestoreRules.mjs --expect <ref> [--check]
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { GoogleAuth } from 'google-auth-library';

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const EXPECT = arg('--expect');
const CHECK = process.argv.includes('--check');
const project = process.env.VITE_FIREBASE_PROJECT_ID;
const norm = (s) => String(s || '').replace(/\r\n/g, '\n').trim();

const auth = new GoogleAuth({
  credentials: { client_email: process.env.FIREBASE_CLIENT_EMAIL, private_key: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n') },
  scopes: ['https://www.googleapis.com/auth/cloud-platform', 'https://www.googleapis.com/auth/firebase'],
});
const client = await auth.getClient();
const api = async (method, path, body) => {
  const r = await client.request({ url: `https://firebaserules.googleapis.com/v1/${path}`, method, data: body });
  return r.data;
};

const release = await api('GET', `projects/${project}/releases/cloud.firestore`);
const live = await api('GET', release.rulesetName);
const liveSrc = norm(live.source?.files?.map((f) => f.content).join('\n'));
const expected = norm(execSync(`git show ${EXPECT}:firestore.rules`).toString());
const next = norm(readFileSync('firestore.rules', 'utf8'));
console.log(`live ruleset ${release.rulesetName} (${live.createTime}), ${liveSrc.length} chars`);
if (liveSrc === next) { console.log('Live rules already match firestore.rules. Nothing to deploy.'); process.exit(0); }
if (liveSrc !== expected) {
  const a = liveSrc.split('\n'); const b = expected.split('\n');
  console.log(`Live rules differ from ${EXPECT}. Not deploying. First differing lines:`);
  let shown = 0;
  for (let i = 0; i < Math.max(a.length, b.length) && shown < 40; i++) {
    if (a[i] !== b[i]) { console.log(`  L${i + 1} live: ${a[i] ?? '(none)'}`); console.log(`  L${i + 1} repo: ${b[i] ?? '(none)'}`); shown++; }
  }
  process.exit(2);
}
console.log(`Live rules match ${EXPECT}.`);
if (CHECK) process.exit(0);
const created = await api('POST', `projects/${project}/rulesets`, { source: { files: [{ name: 'firestore.rules', content: readFileSync('firestore.rules', 'utf8') }] } });
console.log(`created ruleset ${created.name}`);
await api('PATCH', `projects/${project}/releases/cloud.firestore`, { release: { name: `projects/${project}/releases/cloud.firestore`, rulesetName: created.name } });
const after = await api('GET', `projects/${project}/releases/cloud.firestore`);
console.log(`released: ${after.rulesetName}`);
process.exit(after.rulesetName === created.name ? 0 : 1);
