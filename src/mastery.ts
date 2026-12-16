// Permanent per-tower-type mastery: XP = kills with that type. Numbers here are the single source of truth.
import { readStored, writeStored } from './storage.ts';
import { t } from './i18n.ts';
import { TOWER_DEFS } from './gameDefs.ts';
import type { TowerKey } from './gameDefs.ts';

const KEY = 'crease_mastery';
/** Kills needed for Lv1..Lv5. */
export const MASTERY_THRESHOLDS = [0, 25, 75, 175, 350];
/** Bonus per level above 1 (Lv5 = +12% damage, +8% range). */
export const MASTERY_DMG_PER_LEVEL = 0.03;
export const MASTERY_RANGE_PER_LEVEL = 0.02;

function load(): Partial<Record<TowerKey, number>> {
  try {
    const o: unknown = JSON.parse(readStored(KEY) || '{}');
    return o && typeof o === 'object' && !Array.isArray(o) ? { ...o } : {};
  } catch (_) {
    return {};
  }
}

let kills = load();

const levelFor = (n: number) => MASTERY_THRESHOLDS.filter((th) => n >= th).length;

export function masteryLevel(type: TowerKey): number {
  return levelFor(kills[type] ?? 0);
}

export function masteryProgress(type: TowerKey): { level: number; kills: number; next: number | null } {
  const n = kills[type] ?? 0;
  const level = levelFor(n);
  return { level, kills: n, next: MASTERY_THRESHOLDS[level] ?? null };
}

export const masteryDamageMult = (type: TowerKey) => 1 + (masteryLevel(type) - 1) * MASTERY_DMG_PER_LEVEL;
export const masteryRangeMult = (type: TowerKey) => 1 + (masteryLevel(type) - 1) * MASTERY_RANGE_PER_LEVEL;

/** Counts a kill in memory; returns the new level when it just leveled up, else 0. */
export function addMasteryKill(type: TowerKey): number {
  const before = masteryLevel(type);
  kills[type] = (kills[type] ?? 0) + 1;
  const after = masteryLevel(type);
  return after > before ? after : 0;
}

export function saveMastery(): void {
  writeStored(KEY, JSON.stringify(kills));
}

export function resetMastery(): void {
  kills = {};
  saveMastery();
}

/** Test hook (puzzle search): every tower type gets n kills, in memory only. */
export function setAllMasteryKills(n: number): void {
  kills = Object.fromEntries((Object.keys(TOWER_DEFS) as TowerKey[]).map((k) => [k, n]));
}

/** Display text shared by tower panel and collection. */
export function masteryText(type: TowerKey): { head: string; bonus: string } {
  const p = masteryProgress(type);
  const prog = p.next === null ? t('Max') : t('{kills}/{next} Kills', { kills: p.kills, next: p.next });
  return {
    head: `${t('Meisterschaft Lv {lv}', { lv: p.level })} · ${prog}`,
    bonus: t('+{dmg}% DMG · +{range}% Reichweite', {
      dmg: Math.round((masteryDamageMult(type) - 1) * 100),
      range: Math.round((masteryRangeMult(type) - 1) * 100),
    }),
  };
}
