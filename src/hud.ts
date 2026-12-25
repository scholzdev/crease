// The paper things around the sheet: tool folder, level slip with its hints, the player's creases as tags, and the number
// seals at the creases themselves.
import * as THREE from 'three';
import { TILE_SIZE, BOARD_SIZE, TOWER_DEFS } from './gameDefs.ts';
import type { TowerKey } from './gameDefs.ts';
import type { FoldType } from './foldEngine.ts';
import type { Level } from './levels.ts';
import { byId, need } from './dom.ts';
import { t } from './i18n.ts';
import { KAMIORU } from './sim/enemies.ts';
import { KIRIGAMI_COST, candidateLines, foldLineKey, foldMaxUses, foldPrice, isOffered, isTileInBounds, maxFolds } from './sim/rules.ts';
import type { SimFold, SimState } from './sim/types.ts';
import type { ToolMode } from './types.ts';
import { foldPicture, kirigamiPicture } from './view/foldPicture.ts';
import type { PlanLine } from './view/seals.ts';
import { levelLabel, levelText } from './ui/campaignMap.ts';

export type Tool = { mode: 'tower'; type: TowerKey } | { mode: 'fold'; type: FoldType } | { mode: 'kirigami'; type: 'kirigami' };

export interface HudOptions {
  foldNames: Record<FoldType, string>;
  towerPictures: Record<TowerKey, string>;
  onTool(tool: Tool): void;
  /** The mouse or the keyboard rests on a tool; null when it leaves. */
  onToolInfo(tool: Tool | null): void;
  onToggleFold(index: number): void;
  onRemoveFold(index: number): void;
  onFoldHover(fold: SimFold | null): void;
}

/** What each fold tool does, on a sheet of its own; `half` shows a smaller sheet so that a low ridge still reads. */
const TOOL_FOLDS = {
  wall: foldPicture({ type: 'wall', px: 0, pz: -2, nx: 0, nz: -1 }, true),
  pleat: foldPicture({ type: 'pleat', px: 0, pz: 0, nx: 1, nz: 0 }, true, 3.4),
  flip: foldPicture({ type: 'flip', px: 2, pz: 0, nx: 1, nz: 0 }, true),
  kirigami: kirigamiPicture(),
};
const ARM_MS = 2500;
/** How far off the paper the seal of a crease lies. */
const SEAL_OUT = 0.8;

interface FoldTag {
  row: HTMLElement;
  toggle: HTMLButtonElement;
  remove: HTMLButtonElement;
  seal: HTMLButtonElement;
  /** Cooldown at the last toggle, for the bar that shows how much of it is left. */
  rest: number;
  drawn: string;
}

export function createHud(opts: HudOptions) {
  const toolButtons = [...document.querySelectorAll<HTMLButtonElement>('.tool-btn')];
  const toolOf = (b: HTMLElement) => ({ mode: b.dataset.mode, type: b.dataset.type }) as Tool;
  const foldsRow = byId('my-folds-row');
  const foldsEmpty = byId('my-folds-empty');
  const seals = byId('crease-seals');
  const glow = need(document.querySelector<SVGPolylineElement>('#crease-glow polyline'), '#crease-glow missing from index.html');
  const hintBtn = byId<HTMLButtonElement>('btn-hint');
  const hintTexts = [...document.querySelectorAll<HTMLElement>('.hint')];
  const tags = new Map<SimFold, FoldTag>();
  const planEl = byId<HTMLDetailsElement>('boss-plan');
  const planText = need(planEl.querySelector('div'), '#boss-plan div');
  // A phone has no room for it next to the sheet: there it opens on a tap.
  planEl.open = !matchMedia('(max-width: 700px)').matches;
  const bendTags = byId('bend-tags');
  let bends: PlanLine[] = [];
  let linked: SimFold | null = null;
  /** One hint at a time keeps the slip off the sheet; -1 before the first press. */
  let hintShown = -1;
  let hintLevel = '';

  for (const b of toolButtons) {
    const tool = toolOf(b);
    need(b.querySelector('.art'), 'tool without .art').innerHTML =
      tool.mode === 'tower' ? `<img src="${opts.towerPictures[tool.type]}" alt="" draggable="false" />` : TOOL_FOLDS[tool.type];
    b.setAttribute('aria-describedby', 'hover-info');
    b.addEventListener('click', () => opts.onTool(tool));
    for (const on of ['mouseenter', 'focus']) b.addEventListener(on, () => opts.onToolInfo(tool));
    for (const off of ['mouseleave', 'blur']) b.addEventListener(off, () => opts.onToolInfo(null));
  }

  function markTool(tool: { mode: ToolMode | null | undefined; type: string | null | undefined }) {
    for (const b of toolButtons) {
      const on = b.dataset.mode === tool.mode && b.dataset.type === tool.type;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  function link(fold: SimFold | null) {
    linked = fold;
    for (const [f, { row, seal }] of tags) for (const el of [row, seal]) el.classList.toggle('linked', f === fold);
    if (!fold) glow.setAttribute('points', '');
    opts.onFoldHover(fold);
  }

  const indexOf = (fold: SimFold) => [...tags.keys()].indexOf(fold);

  function addTag(fold: SimFold): FoldTag {
    const row = document.createElement('div');
    row.className = 'fold-tag';
    row.innerHTML = `<button type="button" class="fold-btn"><span class="fold-key"></span><span class="fold-art"></span><span class="fold-text"><strong></strong><span class="fold-left"></span></span></button>
      <button type="button" class="fold-remove"></button>`;
    const [toggle, remove] = row.querySelectorAll<HTMLButtonElement>('button');
    const seal = document.createElement('button');
    seal.type = 'button';
    seal.className = 'crease-seal';
    seal.tabIndex = -1; // the same control as the tag at the side, which the keyboard already reaches
    seal.setAttribute('aria-hidden', 'true');
    for (const b of [toggle, seal]) b.addEventListener('click', () => opts.onToggleFold(indexOf(fold)));

    let armed: ReturnType<typeof setTimeout> | undefined;
    const arm = (on: boolean) => {
      clearTimeout(armed);
      armed = on ? setTimeout(() => arm(false), ARM_MS) : undefined;
      row.classList.toggle('armed', on);
      remove.textContent = on ? t('Entfernen?') : '×';
      remove.title = t('Falz entfernen (Undo)');
      remove.setAttribute('aria-label', on ? t('Entfernen?') : t('Falz entfernen (Undo)'));
    };
    arm(false);
    remove.hidden = fold.given;
    remove.addEventListener('click', () => (armed ? opts.onRemoveFold(indexOf(fold)) : arm(true)));
    row.addEventListener('mouseleave', () => arm(false));

    for (const el of [row, seal]) {
      el.addEventListener('mouseenter', () => link(fold));
      el.addEventListener('mouseleave', () => link(null));
    }
    toggle.addEventListener('focus', () => link(fold));
    toggle.addEventListener('blur', () => link(null));
    foldsRow.append(row);
    seals.append(seal);
    return { row, toggle, remove, seal, rest: 0, drawn: '' };
  }

  /** The creases of the sheet, in the order of their keys. Rows stay in place, so focus and hover survive a toggle. */
  function renderFolds(s: SimState) {
    for (const [fold, tag] of tags) {
      if (s.folds.includes(fold)) continue;
      if (linked === fold) link(null);
      tag.row.remove();
      tag.seal.remove();
      tags.delete(fold);
    }
    foldsEmpty.hidden = s.folds.length > 0;
    const uses = foldMaxUses(s);
    s.folds.forEach((f, i) => {
      let tag = tags.get(f);
      if (!tag) tags.set(f, (tag = addTag(f)));
      const left = Math.max(0, uses - f.uses);
      const name = t(opts.foldNames[f.type]);
      // A crease a snail soaked: about to give way, or drying.
      const wet = f.soak > 0 || s.limp.has(foldLineKey(f.type, f));
      const cracked = s.cracked.has(foldLineKey(f.type, f)); // Kami-Oru broke it open
      const key = [i, f.active, f.cooldown > 0, left, uses, wet, cracked].join();
      tag.rest = Math.max(f.cooldown, f.cooldown > 0 ? tag.rest : 0);
      if (key === tag.drawn) return;
      tag.drawn = key;
      const spent = left === 0 ? t(s.level.advancedRules ? 'reißt' : 'müde') : cracked ? t('offen') : wet ? t('nass') : '';
      for (const el of [tag.row, tag.seal]) {
        el.classList.toggle('shut', f.active);
        el.classList.toggle('spent', !!spent);
        el.classList.toggle('resting', f.cooldown > 0);
      }
      tag.seal.textContent = String(i + 1);
      const { toggle } = tag;
      need(toggle.querySelector('.fold-key'), '.fold-key').textContent = String(i + 1);
      need(toggle.querySelector('.fold-art'), '.fold-art').innerHTML = foldPicture(f, f.active);
      need(toggle.querySelector('strong'), 'strong').textContent = name;
      need(toggle.querySelector('.fold-left'), '.fold-left').innerHTML =
        spent ? `<em>${spent}</em>` : Array.from({ length: uses }, (_, k) => `<i class="pip${k < left ? ' on' : ''}"></i>`).join('');
      toggle.setAttribute('aria-pressed', String(f.active));
      toggle.setAttribute('aria-disabled', String(f.cooldown > 0 || (left === 0 && !s.level.advancedRules)));
      toggle.setAttribute('aria-label', [
        t('Falz {n}: {name}', { n: i + 1, name }),
        t(f.active ? 'Gefaltet' : 'Flach'),
        spent || `${left} ${t(left === 1 ? 'Knick' : 'Knicke')}`,
      ].join(', '));
    });
  }

  const flat = new THREE.Vector3();
  const along = new THREE.Vector2();

  return {
    markTool,
    renderFolds,

    /** The sheet refused to move this crease. */
    refuseFold(index: number) {
      const tag = [...tags.values()][index];
      for (const el of tag ? [tag.row, tag.seal] : []) {
        el.classList.remove('refused');
        void el.offsetWidth; // restarts the animation
        el.classList.add('refused');
      }
    },

    renderPrices(s: SimState) {
      for (const b of toolButtons) {
        const tool = toolOf(b);
        const price = tool.mode === 'tower' ? TOWER_DEFS[tool.type].cost : tool.mode === 'fold' ? foldPrice(s, tool.type) : KIRIGAMI_COST;
        need(b.querySelector('.price'), 'tool without .price').textContent = String(price);
        const short = !s.bonuses.dev && s.gold < price;
        b.classList.toggle('short', short);
        b.title = short ? t('Nicht genug Papier!') : '';
      }
    },

    /** Lays out the tools, title and hints of a level. A second try at the same level keeps the hint already open. */
    showLevel(s: SimState, towersLocked: boolean) {
      const { level } = s;
      for (const b of toolButtons) {
        const { mode, type } = toolOf(b);
        b.hidden = mode === 'tower' ? towersLocked || !isOffered(s, 'towers', type)
          : mode === 'fold' ? candidateLines(s, type).length === 0
          : !s.bonuses.dev && level.allow?.kirigami?.length === 0;
      }
      for (const group of document.querySelectorAll<HTMLElement>('.tool-group')) {
        group.hidden = !group.querySelector('.tool-btn:not([hidden])');
      }
      byId('puzzle-title').textContent = levelLabel(level);
      byId('puzzle-goal').textContent = levelText(level, level.goal);
      if (hintLevel !== level.id) {
        hintShown = -1;
        hintBtn.classList.remove('offer');
      }
      hintLevel = level.id;
      planEl.hidden = !level.waves.some((w) => w.kamioruBoss);
      hintTexts.forEach((el, i) => (el.textContent = level.hints?.[i] ? levelText(level, level.hints[i]) : ''));
      this.renderHints(level);
      const lines = (['wall', 'pleat', 'flip'] as const).reduce((n, type) => n + candidateLines(s, type).length, 0);
      foldsRow.style.setProperty('--slots', String(Math.min(maxFolds(s), s.folds.length + lines)));
    },

    renderHints(level: Level) {
      hintTexts.forEach((el, i) => (el.hidden = !level.hints || i !== hintShown));
      hintBtn.hidden = !level.hints;
      hintBtn.textContent = hintShown < 0 ? t('Hinweis zeigen') : hintShown < (level.hints?.length ?? 0) - 1 ? t('Noch ein Hinweis') : t('Erster Hinweis');
    },
    /** Opens the next hint and returns its text. After the last one comes the first again. */
    nextHint(level: Level) {
      hintShown = (hintShown + 1) % (level.hints?.length ?? 1);
      hintBtn.classList.remove('offer');
      this.renderHints(level);
      return hintTexts[hintShown].textContent ?? '';
    },
    /** Kami-Oru's plan in words under the goal, and a letter at each bend it speaks of. Empty lists take both away. */
    showPlan(plan: { bends: PlanLine[]; skins: string[] }) {
      bends = plan.bends;
      planEl.hidden = !bends.length && !plan.skins.length;
      planText.innerHTML = planEl.hidden ? '' : `<p>${t('Für jede Biegung: die Falz, die ihr am nächsten liegt, und was aus ihr wird. Zwei Wände, die sich kreuzen, halten einander.')}</p>
        <ul>${bends.map((b) => `<li><b class="bend ${b.look}">${b.tag}</b>${b.text}</li>`).join('')}</ul>
        ${plan.skins.length ? `<p>${t('Eine Haut, die er abwirft, sind {n} Flieger. Sie kommen von außen und fliegen auf den gestrichelten Bahnen geradeaus zum Lotus.', { n: KAMIORU.skin })}</p><ul>${plan.skins.map((line) => `<li>${line}</li>`).join('')}</ul>` : ''}
        <p class="plan-key"><span><i></i>${t('Rot: Er bricht sie auf.')}</span> <span><i class="holds"></i>${t('Gold: Sie hält.')}</span></p>`;
      bendTags.innerHTML = bends.map((b) => `<b class="bend ${b.look}">${b.tag}</b>`).join('');
    },

    /** After a lost try the hint button draws a little attention; it still opens only on a press. */
    offerHint() {
      if (hintShown < 0) hintBtn.classList.add('offer');
    },

    /** Screen boxes the sheet must stay clear of, at the largest size each panel can take in this level. */
    panels(): DOMRect[] {
      document.body.classList.add('measuring');
      const boxes = [...document.querySelectorAll<HTMLElement>('[data-panel]')].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0);
      document.body.classList.remove('measuring');
      return boxes;
    },

    /** Keeps each number seal at the near end of its crease, and draws the crease the mouse is asking about. */
    follow(s: SimState, evalAt: (x: number, y: number, z: number, out: THREE.Vector3) => THREE.Vector3, toScreen: (p: THREE.Vector3) => [number, number]) {
      for (const [f, tag] of tags) {
        along.subVectors(f.b, f.a).normalize().multiplyScalar(SEAL_OUT);
        const [near, far] = ([[f.b, 1], [f.a, -1]] as const)
          .map(([end, sign]) => {
            const [x, z] = [end.x + along.x * sign, end.y + along.y * sign];
            const onTab = isTileInBounds(s, Math.floor((x + BOARD_SIZE / 2) / TILE_SIZE), Math.floor((z + BOARD_SIZE / 2) / TILE_SIZE));
            return { onTab, at: toScreen(evalAt(x, 0.05, z, flat)) };
          })
          .sort((p, q) => q.at[1] - p.at[1]);
        const [x, y] = (near.onTab && !far.onTab ? far : near).at;
        tag.seal.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
        if (f.cooldown > 0) tag.row.style.setProperty('--rest', (f.cooldown / (tag.rest || 1)).toFixed(3));
      }
      [...bendTags.children].forEach((el, i) => {
        const [x, y] = toScreen(flat.copy(bends[i].at));
        (el as HTMLElement).style.transform = `translate(${x.toFixed(1)}px, ${(y - 30).toFixed(1)}px) translate(-50%, -50%)`;
      });
      if (!linked) return;
      const { a, b } = linked;
      const points = Array.from({ length: 17 }, (_, i) => toScreen(evalAt(a.x + ((b.x - a.x) * i) / 16, 0.05, a.y + ((b.y - a.y) * i) / 16, flat)));
      glow.setAttribute('points', points.map((p) => p.map((v) => v.toFixed(1)).join()).join(' '));
    },
  };
}
