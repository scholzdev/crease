// Permanent per-tower-type mastery: XP = kills with that type. Stored here; the numbers live in sim/progression.ts.
import { readStored, writeStored } from './storage.ts';
import { t } from './i18n.ts';
import { TOWER_DEFS } from './gameDefs.ts';
import type { TowerKey } from './gameDefs.ts';
import { MASTERY_THRESHOLDS, masteryDamageMult as damageMult, masteryLevelFor, masteryRangeMult as rangeMult } from './sim/progression.ts';

export { MASTERY_THRESHOLDS }; // for the puzzle generator

const KEY = 'crease_mastery';

function load(): Partial<Record<TowerKey, number>> {
  try {
    const o: unknown = JSON.parse(readStored(KEY) || '{}');
    return o && typeof o === 'object' && !Array.isArray(o) ? { ...o } : {};
  } catch (_) {
    return {};
  }
}

let kills = load();

export const masteryKills = () => kills;

function masteryLevel(type: TowerKey): number {
  return masteryLevelFor(kills[type] ?? 0);
}

function masteryProgress(type: TowerKey): { level: number; kills: number; next: number | null } {
  const n = kills[type] ?? 0;
  const level = masteryLevelFor(n);
  return { level, kills: n, next: MASTERY_THRESHOLDS[level] ?? null };
}

export const masteryDamageMult = (type: TowerKey) => damageMult(kills, type);
export const masteryRangeMult = (type: TowerKey) => rangeMult(kills, type);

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
