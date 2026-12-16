/**
 * Per-Tower-Type Run Progression (Lv 1–5)
 * In-memory per run (resets on new run / reload).
 * All balancing thresholds and multipliers live here for easy tuning.
 */

export const TOWER_LEVEL_CONFIG = {
  maxLevel: 5,
  // Cumulative kills required by this tower type to reach Lv 1, 2, 3, 4, 5
  killThresholds: [0, 8, 20, 38, 60] as readonly number[],
  // Damage multipliers per level (index = level - 1)
  dmgMults: [1.0, 1.08, 1.16, 1.25, 1.36] as readonly number[],
  // Fire-rate multipliers per level (index = level - 1)
  rateMults: [1.0, 1.05, 1.10, 1.15, 1.22] as readonly number[],
};

export interface TowerTypeProgress {
  level: number;
  kills: number;
}

const progressByType = new Map<string, TowerTypeProgress>();

export function resetTowerProgression(): void {
  progressByType.clear();
}

export function getTowerTypeProgress(type: string): TowerTypeProgress {
  let entry = progressByType.get(type);
  if (!entry) {
    entry = { level: 1, kills: 0 };
    progressByType.set(type, entry);
  }
  return entry;
}

/**
 * Records a kill for a tower type. Returns the new level if it leveled up, or null otherwise.
 */
export function recordTowerTypeKill(type: string): number | null {
  const entry = getTowerTypeProgress(type);
  entry.kills += 1;
  const maxLv = TOWER_LEVEL_CONFIG.maxLevel;
  if (entry.level >= maxLv) return null;

  let newLevel = entry.level;
  while (newLevel < maxLv && entry.kills >= TOWER_LEVEL_CONFIG.killThresholds[newLevel]) {
    newLevel += 1;
  }
  if (newLevel > entry.level) {
    entry.level = newLevel;
    return newLevel;
  }
  return null;
}

export function getTowerTypeDmgMult(type: string): number {
  const lv = getTowerTypeProgress(type).level;
  return TOWER_LEVEL_CONFIG.dmgMults[Math.min(lv, TOWER_LEVEL_CONFIG.maxLevel) - 1] ?? 1.0;
}

export function getTowerTypeRateMult(type: string): number {
  const lv = getTowerTypeProgress(type).level;
  return TOWER_LEVEL_CONFIG.rateMults[Math.min(lv, TOWER_LEVEL_CONFIG.maxLevel) - 1] ?? 1.0;
}
