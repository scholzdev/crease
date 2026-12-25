// Kami-Oru's stops, drawn before he comes: a vermilion seal on each bend of the road he has not reached, and a thread from it to
// the crease he breaks there, vermilion if it opens and gold if it holds. While he stands at a bend the crack runs along that crease,
// and a crease he broke keeps its scar while he lives. The sim says all of it (sealPlan, enemy.tell, cracked), so picture and deed cannot differ.
// The same plan in words (planWords) is read off the same marks.
import * as THREE from 'three';
import { TILE_SIZE } from '../gameDefs.ts';
import { LANG, t } from '../i18n.ts';
import { KAMIORU, braceOf, creaseEnds, gliderLane, laneReach, sealPlan } from '../sim/enemies.ts';
import type { Crease } from '../sim/enemies.ts';
import { bendsOf } from '../sim/route.ts';
import { candidateLines, foldLineKey } from '../sim/rules.ts';
import type { SimFold, SimState } from '../sim/types.ts';

const VERMILION = 0xb85346; // the house vermilion of every enemy tell
const CRACK = 0xd93a1e; // the brighter one of a boss at work, as on Hasami's cut
const GOLD = 0xc99649;
const Y = 0.11;
const BAR_GEO = new THREE.BoxGeometry(1, 0.012, 1);
// A square stamp frame with a pip in it, lying on the sheet.
const FRAME_GEO = new THREE.RingGeometry(0.5, 0.66, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2);
const PIP_GEO = new THREE.CircleGeometry(0.2, 4, Math.PI / 4).rotateX(-Math.PI / 2);
const ZIG = 0.42;
const ZAG = 0.18;

const bossOf = (s: SimState) => s.enemies.find((e) => e.kind === 'kamioru' && !e.dead);
/** He is still to come or on the sheet. Never on a level without him, and not once he is gone. */
function bossAhead(s: SimState) {
  const wave = s.level.waves.findIndex((w) => w.kamioruBoss);
  if (wave === -1 || s.gameOver || s.waveIndex > wave) return false;
  return !(s.waveIndex === wave && s.waveActive && s.spawns[0]?.bossSpawned && !bossOf(s));
}

/** His stops still to come on this sheet, with a crease in hand counted as bought. None on a level without him, and none once he is gone. */
export function sealMarks(s: SimState, inHand: Crease | null = null) {
  return bossAhead(s) ? sealPlan(s, bossOf(s)?.seals ?? 0, inHand) : [];
}

/** The bends of the road are lettered along it, so that they cannot be taken for the numbers of the creases. */
export const bendTag = (index: number) => 'ABCDEFGHIJ'[index] ?? String(index + 1);

/** "Falz 2, eine Wand": a crease by its number in the dock. A crease not bought yet is the one under the pointer. */
export function creaseName(s: SimState, fold: Crease) {
  const n = s.folds.indexOf(fold as SimFold) + 1;
  if (!n) return t('die Falz unter deinem Zeiger');
  if (fold.type !== 'wall') return t('Falz {n}', { n });
  // A diagonal wall turns the light by a quarter: the mirror of this sheet.
  return fold.nx && fold.nz ? t('Falz {n}, dein Spiegel', { n }) : t('Falz {n}, eine Wand', { n });
}

/** A wall on offer that would brace this one (braceOf: across it), named by the edge it stands at. Null if none can. */
function partnerOf(s: SimState, fold: Crease) {
  if (fold.type !== 'wall') return null;
  const o = candidateLines(s, 'wall').find((c) => Math.abs(c.nx * fold.nx + c.nz * fold.nz) < 0.35);
  if (!o) return null;
  if (o.nx && o.nz) return t('einer Wand quer zu ihr');
  if (o.nx) return o.px < 0 ? t('einer Wand an der linken Kante') : t('einer Wand an der rechten Kante');
  return o.pz < 0 ? t('einer Wand an der hinteren Kante') : t('einer Wand an der vorderen Kante');
}

// An open crease says what would have saved it: its partner, or, where no wall can stand across it, a nearer crease that holds.
function fate(s: SimState, fold: Crease, holds: boolean, stood: boolean) {
  if (holds) return t('Eine zweite Wand kreuzt sie: Sie hält.');
  if (!stood) return t('Sie liegt flach: Er bricht sie auf, und sie bleibt unten.');
  const partner = partnerOf(s, fold);
  return partner
    ? t('Noch kreuzt sie keine zweite Wand: Er bricht sie auf. Halten würde sie mit {partner}.', { partner })
    : t('Keine Wand kann sie hier kreuzen: Er bricht sie auf. Schützen kann sie nur eine Falz, die näher an der Biegung liegt und hält.');
}

export interface PlanLine {
  tag: string;
  look: 'opens' | 'holds' | 'none';
  text: string;
  /** Where the bend lies on the folded sheet. */
  at: THREE.Vector3;
}

/**
 * The marks in words, one line per bend he has not left: the crease he takes there, how far off it lies, and what becomes of it.
 * And one line per skin he still wears: when it comes off, over which edge it flies in, and whether a wall stands in its lanes.
 */
export function planWords(s: SimState, marks: ReturnType<typeof sealMarks>, inHand: Crease | null = null): { bends: PlanLine[]; skins: string[] } {
  if (!bossAhead(s)) return { bends: [], skins: [] };
  const boss = bossOf(s);
  const first = bendsOf(s.routes[0].main).length - marks.length;
  const bends: PlanLine[] = marks.map((m, i) => {
    const tag = bendTag(first + i);
    if (!m.fold || !m.to) return { tag, look: 'none', at: m.at, text: t('Hier findet er keine Falz. Er geht weiter.') };
    const what = creaseName(s, m.fold);
    const tiles = (Math.hypot(m.at.x - m.to.x, m.at.z - m.to.y) / TILE_SIZE).toFixed(1).replace('.', LANG === 'en' ? '.' : ',');
    const nearest = i > 0 && marks[i - 1].fold === m.fold
      ? t('Wieder am nächsten: {what} ({tiles} Felder).', { what, tiles })
      : t('Am nächsten: {what} ({tiles} Felder).', { what, tiles });
    return { tag, look: m.holds ? 'holds' : 'opens', at: m.at, text: `${nearest} ${fate(s, m.fold, m.holds, m.stood)}` };
  });
  // The bend he stands on has left the plan, so its line is read off the sheet as it lies, by the rule the sim ends the crack with.
  // A crease taken away while he tears has no number to be named by.
  const torn = boss?.tell?.fold;
  if (boss && torn && s.folds.includes(torn)) {
    const holds = !!braceOf(s.folds, torn);
    const tears = t('Hier steht er jetzt. Er reißt an dieser Falz: {what}.', { what: creaseName(s, torn) });
    bends.unshift({ tag: bendTag(boss.seals - 1), look: holds ? 'holds' : 'opens', at: boss.worldPos, text: `${tears} ${fate(s, torn, holds, torn.active)}` });
  }

  // Their lanes are drawn for the wave at hand, so their words come with it.
  const skins = !s.level.waves[s.waveIndex]?.kamioruBoss ? [] : KAMIORU.sheds.slice(boss?.skins ?? 0).map((share, i) => {
    const n = (boss?.skins ?? 0) + i;
    const slots = Array.from({ length: KAMIORU.skin }, (_, k) => n * KAMIORU.skin + k);
    const { from } = gliderLane(s.level, slots[0]);
    const edge = Math.abs(from.x) > Math.abs(from.y)
      ? (from.x < 0 ? t('über die linke Kante') : t('über die rechte Kante'))
      : (from.y < 0 ? t('über die hintere Kante') : t('über die vordere Kante'));
    const caught = slots.filter((slot) => laneReach(s, slot, inHand) < 1).length;
    const lane = caught === slots.length ? t('Eine Wand steht in ihrer Bahn und fängt sie ab.') : caught ? t('Eine Wand fängt nur einen Teil von ihr ab.') : t('Keine Wand steht in ihrer Bahn.');
    return `${t('Haut {n}, bei {pct} % seiner Kraft, {edge}:', { n: n + 1, pct: Math.round(share * 100), edge })} ${lane}`;
  });
  return { bends, skins };
}

export function createSeals(scene: THREE.Object3D) {
  const mat = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
  const mats = { opens: mat(VERMILION, 0.92), holds: mat(GOLD, 1), ink: mat(0x242938, 0.85), crack: mat(CRACK, 1), scar: mat(VERMILION, 0.6), taken: mat(VERMILION, 0.5) };
  const bars: THREE.Mesh[] = [];
  const stamps: THREE.Group[] = [];
  const scars = new Map<string, Crease>();
  /** The crease that has just held, and the game time until which it shows. */
  let held: { fold: SimFold; until: number } | null = null;
  let shown = '';

  function lay(s: SimState, inHand: Crease | null) {
    let n = 0;
    const bar = (a: THREE.Vector2, b: THREE.Vector2, width: number, look: keyof typeof mats, y = Y) => {
      let mesh = bars[n];
      if (!mesh) {
        mesh = bars[n] = new THREE.Mesh(BAR_GEO, mats[look]);
        mesh.renderOrder = 4; // over the lanes and the desk
        scene.add(mesh);
      }
      n++;
      mesh.material = mats[look];
      mesh.position.set((a.x + b.x) / 2, y, (a.y + b.y) / 2);
      mesh.rotation.y = Math.atan2(b.x - a.x, b.y - a.y);
      mesh.scale.set(width, 1, a.distanceTo(b));
      mesh.visible = true;
    };
    /** A jagged line along a crease from the end nearer to `from`, as far as `share` of it. */
    const crack = (f: Crease, from: THREE.Vector3 | null, share: number, look: keyof typeof mats) => {
      let [a, b] = creaseEnds(s, f.a, f.b);
      if (from && b.distanceToSquared(new THREE.Vector2(from.x, from.z)) < a.distanceToSquared(new THREE.Vector2(from.x, from.z))) [a, b] = [b, a];
      const length = a.distanceTo(b) * share;
      const along = b.clone().sub(a).normalize();
      const across = new THREE.Vector2(-along.y, along.x);
      let last = a.clone();
      for (let d = ZIG, k = 0; d < length + ZIG; d += ZIG, k++) {
        const next = a.clone().addScaledVector(along, Math.min(d, length)).addScaledVector(across, d < length ? (k % 2 ? ZAG : -ZAG) : 0);
        bar(last, next, look === 'crack' ? 0.15 : 0.09, look, Y + 0.02);
        last = next;
      }
    };

    const marks = sealMarks(s, inHand);
    // The whole crease he takes at a bend is marked, not only the point of it: a short thread beside a long wall is easy to miss.
    for (const m of marks) {
      if (!m.fold || marks.find((o) => o.fold === m.fold) !== m) continue;
      const [a, b] = creaseEnds(s, m.fold.a, m.fold.b);
      if (m.holds) bar(a, b, 0.3, 'ink', Y - 0.02);
      bar(a, b, 0.2, m.holds ? 'holds' : 'taken', Y - 0.01);
    }
    marks.forEach((m, i) => {
      let stamp = stamps[i];
      if (!stamp) {
        stamp = stamps[i] = new THREE.Group().add(new THREE.Mesh(FRAME_GEO, mats.opens), new THREE.Mesh(PIP_GEO, mats.opens));
        stamp.renderOrder = 4;
        scene.add(stamp);
      }
      stamp.position.set(m.at.x, Y, m.at.z);
      stamp.visible = true;
      if (!m.to) return;
      const from = new THREE.Vector2(m.at.x, m.at.z);
      const look = m.holds ? 'holds' : 'opens';
      // Gold lies on an ink line, or it is lost where it runs along the mirrored light.
      const thread = (a: THREE.Vector2, b: THREE.Vector2, width: number) => {
        if (m.holds) bar(a, b, width + 0.09, 'ink', Y - 0.01);
        bar(a, b, width, look, Y + 0.01);
      };
      if (from.distanceTo(m.to) > 0.7) thread(from.clone().lerp(m.to, 0.66 / from.distanceTo(m.to)), m.to, 0.16);
      // A knot where the thread meets the crease.
      const tip = m.to.clone().sub(from).normalize().multiplyScalar(0.24);
      thread(m.to.clone().sub(tip), m.to.clone().add(tip), 0.48);
    });
    for (let i = marks.length; i < stamps.length; i++) stamps[i].visible = false;

    const boss = bossOf(s);
    const target = boss?.tell?.fold;
    if (target) scars.set(foldLineKey(target.type, target), target);
    for (const [key, f] of scars) {
      if (f === target) crack(f, boss!.worldPos, boss!.tell!.phase, 'crack');
      else if (s.cracked.has(key)) crack(f, null, 1, 'scar');
      else scars.delete(key);
    }
    if (held && s.folds.includes(held.fold) && s.time < held.until) {
      const [a, b] = creaseEnds(s, held.fold.a, held.fold.b);
      bar(a, b, 0.3, 'ink', Y + 0.01);
      bar(a, b, 0.2, 'holds', Y + 0.03);
    }
    for (let i = n; i < bars.length; i++) bars[i].visible = false;
    return marks;
  }

  return {
    /** The crease he could not open lies in gold for a moment. */
    hold(fold: SimFold, time: number) {
      held = { fold, until: time + 1.6 };
    },
    /** Draws the marks when something about them has changed, and then returns them in words; null while they stay as they are. */
    show(s: SimState, inHand: Crease | null) {
      const boss = bossOf(s);
      const key = [s.level.id, s.waveIndex, s.waveActive, s.spawns[0]?.bossSpawned, s.gameOver, boss?.seals, boss?.skins, boss?.tell?.phase, s.cracked.size, held && s.folds.includes(held.fold) && s.time < held.until, inHand && foldLineKey(inHand.type, inHand), ...s.folds.map((f) => `${f.id}:${f.active}:${f.progress.toFixed(2)}`)].join('|');
      if (key === shown) return null;
      shown = key;
      return planWords(s, lay(s, inHand), inHand);
    },
  };
}
