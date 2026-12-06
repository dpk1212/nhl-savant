import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accountGate } from '../src/lib/accountGate.js';

const member = { uid: 'u1', email: 'member@example.com' };

// First draw for everyone: sign-in state has not arrived. Stay put.
assert.equal(accountGate({ user: null, authLoading: true }), 'wait');
// Signed in.
assert.equal(accountGate({ user: member, authLoading: false }), 'show');
assert.equal(accountGate({ user: member, authLoading: true }), 'show', 'a known user is never made to wait');
// Known to be signed out: only now does the page leave.
assert.equal(accountGate({ user: null, authLoading: false }), 'leave');
assert.equal(accountGate({ user: undefined, authLoading: false }), 'leave');

// The page itself: it must decide through the gate, with sign-in loading
// state, and must not send anyone home while drawing.
const page = readFileSync(new URL('../src/pages/Account.jsx', import.meta.url), 'utf8');
assert.match(page, /loading: authLoading \} = useAuth\(\)/, 'Account reads the sign-in loading state');
assert.match(page, /accountGate\(\{ user, authLoading \}\)/, 'Account decides through accountGate');
assert.doesNotMatch(
  page,
  /if \(!user\) \{\s*navigate\(/,
  'Account must not leave just because user is empty on the first draw',
);
const leave = page.indexOf("if (gate === 'leave') navigate('/', { replace: true });");
assert.ok(leave > 0, 'signed-out visitors are sent home, without adding a history entry');
const effectStart = page.lastIndexOf('useEffect(() => {', leave);
assert.ok(effectStart > 0 && leave - effectStart < 40, 'the redirect runs in an effect, not while drawing');

console.log('accountGate ok');
