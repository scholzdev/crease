// Paper does not stretch: whatever folds the game accepts, in whatever order they were bought, leave the sheet in one piece.
import { LEVELS } from '../src/levels.ts';
import { ZERO_BONUSES, createSim } from '../src/sim/sim.ts';
import { creaseLines, foldLineKey, sheetStretch } from '../src/sim/rules.ts';
import type { FoldType } from '../src/foldEngine.ts';

let failed = 0;
const check = (ok: boolean, line: string) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} | ${line}`); };

const lines = (['flip', 'wall', 'pleat'] as FoldType[]).flatMap((type) => creaseLines(type).map((c) => ({ ...c, type })));
const name = (f: (typeof lines)[number]) => foldLineKey(f.type, f);
const crossAt45 = (a: (typeof lines)[number], b: (typeof lines)[number]) => {
  const dot = Math.abs(a.nx * b.nx + a.nz * b.nz);
  return a.type === 'wall' && b.type === 'wall' && dot > 0.25 && dot < 0.95;
};

let pairs = 0, torn: string[] = [], ordered: string[] = [], whole45 = 0;
for (const a of lines) for (const b of lines) {
  if (a === b || name(a) > name(b)) continue;
  pairs++;
  const [ab, ba] = [sheetStretch([a, b]), sheetStretch([b, a])];
  if (ab > 1.5 !== ba > 1.5) ordered.push(`${name(a)} + ${name(b)}: ${ab.toFixed(2)} or ${ba.toFixed(2)}`);
  if (ab > 1.5 && !crossAt45(a, b)) torn.push(`${name(a)} + ${name(b)}: ${ab.toFixed(2)}`);
  if (ab <= 1.5 && crossAt45(a, b)) whole45++;
}
check(ordered.length === 0, `${pairs} pairs of creases: none holds in one buying order and tears in the other${ordered.slice(0, 5).map((x) => `\n       ${x}`).join('')}`);
check(torn.length === 0, `only walls crossing at 45 degrees pull the sheet apart${torn.slice(0, 5).map((x) => `\n       ${x}`).join('')}`);

const free = LEVELS.find((l) => !l.allow && l.advancedRules)!;
const pick = (type: FoldType, key: string) => creaseLines(type).find((c) => foldLineKey(type, c) === `${type} ${key}`)!;
{
  const sim = createSim(free, { ...ZERO_BONUSES, startPaper: 2000 }, 1);
  const first = sim.addFold(pick('wall', 'x=-2'), 'wall');
  const across = sim.addFold(pick('wall', 'd=-2,-2'), 'wall');
  const corner = sim.addFold(pick('wall', 'z=-4'), 'wall');
  const flip = sim.addFold(pick('flip', 'x=6'), 'flip');
  const ridge = sim.addFold(pick('pleat', 'z=4'), 'pleat');
  check(first.ok && !across.ok && across.reason === 'wouldTear', `free play refuses a diagonal wall across a straight one -> ${across.ok ? 'accepted' : across.reason}`);
  check(corner.ok && flip.ok && ridge.ok, `a braced corner, a flip bought after a wall and a pleat across them are accepted -> ${[corner, flip, ridge].map((r) => (r.ok ? 'ok' : r.reason)).join(', ')}`);
  check(sheetStretch(sim.state.folds) <= 1.5, `that sheet of four folds is in one piece -> ${sheetStretch(sim.state.folds).toFixed(2)}`);
}
console.log(`       (${whole45} of the 45-degree wall pairs do not cross on the sheet and stay whole)`);
process.exit(failed > 0 ? 1 : 0);
