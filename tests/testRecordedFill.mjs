/**
 * Mint rows store the live price. Real fills keep the average.
 * Usage: node tests/testRecordedFill.mjs
 */
import assert from 'assert';
import { isMintFill, recordedFill } from '../scripts/lib/recordedFill.js';

let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
}

ok(!isMintFill(0.42, 0.7), 'a 42¢ fill that ran to 70¢ is a real fill');
ok(!isMintFill(0.5, 0.55), 'a 50¢ fill still near 50¢ stays a fill');
ok(!isMintFill(0.501, 0.97), 'a price one tenth off 50¢ is not a mint');
ok(isMintFill(0.5, 0.975), '50¢ against 97.5¢ is a mint');
ok(isMintFill(0.5, 0.065), '50¢ against 6.5¢ is a mint');

const moved = recordedFill(100, 0.42, 0.7);
ok(moved.mint === false && moved.avgPrice === 0.42 && moved.invested === 42, 'moved fill keeps 42¢ and $42');

const pickem = recordedFill(200, 0.5, 0.52);
ok(pickem.mint === false && pickem.avgPrice === 0.5 && pickem.invested === 100, 'near-50¢ fill stays 50¢');

const owls = recordedFill(1106, 0.5, 0.974);
ok(owls.mint === true && owls.avgPrice === 0.974 && owls.invested === 1077, 'Owls mint stores 97.4¢ and $1,077');

const dog = recordedFill(80, '0.5', 0.065);
ok(dog.mint === true && dog.avgPrice === 0.065 && dog.invested === 5, 'string mint price still uses the live price');

console.log(`OK — ${passed} assertions`);
