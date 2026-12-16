// Brute-force check that no puzzle can be won without its intended solution. Run after changing levels or balance.
//
//   npm run search:puzzles -- [P1 P6 ...] [--quick] [--no-open]
//
// Plays the real game in a browser tab (virtual clock, fixed frame times, seeded randomness), served on port 5199 so
// the saved progress of `npm run dev` is not touched. The tab has to stay open until the summary appears.
// Exit code: 0 all puzzles hold, 1 shortcut or unsolvable puzzle, 2 client error.
//
// Puzzles with lockTowers and allow.folds (P1-P7) get the full subset search:
// Searched: (a) the intended solution (exact move set, every fold order, reduced flip policies) wins with no bonuses
// (ZERO: no cards, indigo ink, no mastery, nothing owned) at 64 Hz, 32 Hz, 128 Hz and 2x speed; (b) every other subset of
// the allowed fold lines and kirigami spots costing at most the start paper + 25 (all fold orders, flips static, open,
// spammed or pulsed) loses with all bonuses (MAX: all 12 upgrade cards, mastery Lv5 on every tower, big-sheet and
// practiced-hand owned, +25 start paper; one run per ink colour if the level has an ink tower, else indigo) at 64 Hz;
// (c) under MAX at 64 Hz also timed tricks: place, lower, refold, swap, second purchase, whole seconds.
// Timeouts: counted per job kind; a timed-out job that is not the solution is reported as TIMEOUT.
// --quick: part (a) at 64 Hz only.
//
// Other puzzles (P8: towers can be bought) keep the older search under ZERO only: doing nothing, every affordable single
// move and pair, mid-wave purchases, tricks, and the variant rates for puzzles with allow.folds.
//
// NOT searched: free play and the tutorial; subsets above start paper + 25 except through the scripted mid-wave
// purchases of the tricks; kirigami/upgrades away from the starter towers; trick timings other than whole seconds;
// bonuses other than ZERO and MAX (no half-way mastery, single cards or other ink/card mixes); the other 4 ink colours
// at 32/128 Hz; non-ink levels at other inks. The random tab of P8 is covered once per distinct vellum position.
//
// The intended solutions are the SOLUTIONS table in search_puzzles.client.ts.
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import type { Plugin } from 'vite';

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('--'));
const levels = args.filter((a) => !a.startsWith('--'));
const unknown = flags.find((f) => f !== '--quick' && f !== '--no-open');
if (unknown) {
  console.error(`Unknown option ${unknown}`);
  process.exit(2);
}
const noOpen = flags.includes('--no-open');

const query = new URLSearchParams();
if (levels.length) query.set('levels', levels.join(','));
if (flags.includes('--quick')) query.set('quick', '1');
const page = `/?${query}`;

// Appended to main.ts by this server only, so the game source stays as it is.
const HOOK = `
import * as __mastery from './mastery.ts';
import * as __cards from './upgradeCards.ts';
import * as __shop from './shop.ts';
import { INK_COLORS as __INK_COLORS } from './inkBrushVariants.ts';
window.__t = {
  setAllMasteryKills: __mastery.setAllMasteryKills, MASTERY_THRESHOLDS: __mastery.MASTERY_THRESHOLDS,
  setUpgradesForTest: __cards.setUpgradesForTest, CARD_IDS: __cards.UPGRADE_CARDS.map((c) => c.id), INK_COLORS: __INK_COLORS,
  setOwnedForTest: __shop.setOwnedForTest,
  setPaperBonus: (n) => { nextLevelPaperBonus = n; },
  hideReward: () => rewardOverlay.classList.add('hidden'),
  renderer, state, towers, customFolds, paperTabs, placeTower, upgradeTower, placeKirigamiCut, addCustomFold, toggleCustomFold, removeCustomFold, getCandidateLines, foldLineKey, TOWER_DEFS, FOLD_TOOL_DEFS, KIRIGAMI_DEF };
`;

// Runs in the page before any game code.
function boot() {
  window.__vt = 0;
  window.__q = [];
  window.__seed = 1;
  performance.now = () => window.__vt!;
  window.requestAnimationFrame = (cb) => window.__q!.push(cb);
  Math.random = () => {
    const a = (window.__seed = (window.__seed! + 0x6d2b79f5) | 0);
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // The main menu pauses the game, which would freeze the search.
  window.__skipMenu = true;
  localStorage.setItem('crease_tut_done', '1');
  // Sounds draw from Math.random, which would tie the results to the machine's sample rate.
  localStorage.setItem('crease_muted', '1');
  addEventListener('error', (e) => (window.__loadError ??= String(e.error?.stack ?? e.message ?? (e.target as HTMLScriptElement).src)), true);
  addEventListener('load', () => {
    if (window.__searchStarted) return;
    const message = `search client did not start. ${window.__loadError ?? ''}`;
    fetch('/__search', { method: 'POST', body: JSON.stringify({ type: 'error', message }) });
  });
}

async function finish(code: number) {
  await server.close();
  process.exit(code);
}

type Summary = { level: string; runs: number; timeouts: number; note: string; problems: string[] };
type Message =
  | { type: 'progress'; done: number; total: number; level: string }
  | { type: 'error'; message: string }
  | { type: 'result'; levels: Summary[]; ms: number; jobs: number };

function receive(body: string) {
  let msg: Message;
  try {
    msg = JSON.parse(body);
  } catch {
    msg = { type: 'error', message: `unreadable message: ${body.slice(0, 200)}` };
  }
  if (msg.type === 'progress') {
    console.log(`  ${msg.done}/${msg.total} jobs, now ${msg.level}`);
  } else if (msg.type === 'error') {
    console.error(`Client error: ${msg.message}`);
    finish(2);
  } else if (msg.type === 'result') {
    console.log('');
    for (const { level, runs, timeouts, note, problems } of msg.levels) {
      const timedOut = timeouts ? `, ${timeouts} timed out` : '';
      console.log(`${level}  ${problems.length ? 'FAILS' : 'holds'}  (${runs} runs${timedOut}${note})`);
      problems.forEach((p) => console.log(`    ${p}`));
    }
    console.log(`\n${msg.jobs} jobs in ${(msg.ms / 1000).toFixed(1)} s (${(msg.jobs / (msg.ms / 1000)).toFixed(1)} jobs/s)`);
    finish(msg.levels.some((l) => l.problems.length) ? 1 : 0);
  }
}

const plugin: Plugin = {
  name: 'search-puzzles',
  transform(code: string, id: string) {
    if (id.split('?')[0].endsWith('/src/main.ts')) return { code: code + HOOK, map: null };
  },
  transformIndexHtml: () => [
    { tag: 'script', children: `(${boot})();`, injectTo: 'head-prepend' },
    { tag: 'script', attrs: { type: 'module', src: '/scripts/search_puzzles.client.ts' }, injectTo: 'body' },
  ],
  configureServer(vite) {
    vite.middlewares.use('/__search', (req, res) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        res.end();
        receive(body);
      });
    });
  },
};

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  cacheDir: 'node_modules/.vite-search', // leave the dependency cache of a running `npm run dev` alone
  logLevel: 'warn',
  server: { port: 5199, strictPort: false, hmr: false, open: !noOpen && page },
  plugins: [plugin],
});
await server.listen();
console.log(`Puzzle search: ${new URL(page, server.resolvedUrls!.local[0])}`);
console.log(noOpen ? 'Open that URL in a browser to start.' : 'Keep the browser tab open until the summary appears.');
