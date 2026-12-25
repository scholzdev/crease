// Proves one level (npm run prove -- <id>): proof points 1 to 9 with its authored solution, its wrong plans and the cards dealt before it.
import { LEVELS } from '../src/levels.ts';
import { proveLevel } from '../src/sim/proof.ts';
import { SOLUTIONS, WRONG_PLANS } from '../src/sim/solutions.ts';

const id = process.argv[2];
const level = LEVELS.find((l) => l.id === id);
if (!level) {
  console.error(`No level "${id ?? ''}". Levels: ${LEVELS.map((l) => l.id).join(' ')}`);
  process.exit(2);
}
const started = Date.now();
const { failures, notes, jobs } = proveLevel(level, SOLUTIONS[level.id], WRONG_PLANS[level.id]);
for (const f of failures) console.log(`FAIL ${f.point}: ${f.text}`);
for (const n of notes) console.log(`note ${n}`);
console.log(`${level.id}: ${failures.length ? `breaks ${[...new Set(failures.map((f) => f.point))].sort().join()}` : 'proved'}, ${jobs} plays in ${((Date.now() - started) / 1000).toFixed(0)} s`);
process.exit(failures.length ? 1 : 0);
