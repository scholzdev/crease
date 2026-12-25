// Proves levels on the real simulation and prints every broken proof point with its numbers (docs/studio-pass.md section 4).
// Run it while building a level; npm test runs the same proof for the campaign.
//
//   npm run search:puzzles -- [level id or short name ...]
//
// Exit code: 0 every level holds, 1 a proof point is broken, 2 no such level.
import { CAMPAIGN } from '../src/levels.ts';
import { proveLevel } from '../src/sim/proof.ts';
import { SOLUTIONS } from '../src/sim/solutions.ts';

const only = process.argv.slice(2);
const levels = CAMPAIGN;
const missing = only.filter((name) => !levels.some((l) => l.id === name || l.short === name));
if (missing.length) {
  console.error(`no such level: ${missing.join(', ')} (there are ${levels.map((l) => l.id).join(', ')})`);
  process.exit(2);
}

let failed = false;
for (const level of levels.filter((l) => !only.length || only.includes(l.id) || only.includes(l.short))) {
  const started = performance.now();
  const { failures, notes, jobs } = proveLevel(level, SOLUTIONS[level.id]);
  const seconds = (performance.now() - started) / 1000;
  const broken = [...new Set(failures.map((f) => f.point))].sort();
  console.log(`${level.id}  ${broken.length ? `BREAKS ${broken.join(', ')}` : 'holds'}  (${jobs} jobs in ${seconds.toFixed(1)} s, ${(jobs / seconds).toFixed(0)} jobs/s)`);
  failures.forEach((f) => console.log(`    ${f.point}: ${f.text}`));
  notes.forEach((n) => console.log(`    note: ${n}`));
  failed ||= broken.length > 0;
}
process.exit(failed ? 1 : 0);
