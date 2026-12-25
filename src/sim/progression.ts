// Mastery (permanent, per tower type) and run progression (per run, per tower type): levels from kill counts.
// src/mastery.ts stores the mastery kills; main.ts holds the run's kills.
import type { TowerKey } from '../gameDefs.ts';

/** Kills needed for Lv1..Lv5. */
export const MASTERY_THRESHOLDS = [0, 25, 75, 175, 350];
/** Bonus per level above 1 (Lv5 = +12% damage, +8% range). */
export const MASTERY_DMG_PER_LEVEL = 0.03;
export const MASTERY_RANGE_PER_LEVEL = 0.02;

export const TOWER_LEVEL_CONFIG = {
  maxLevel: 5,
  // Cumulative kills required by this tower type to reach Lv 1, 2, 3, 4, 5
  killThresholds: [0, 8, 20, 38, 60] as readonly number[],
  // Damage multipliers per level (index = level - 1)
  dmgMults: [1.0, 1.08, 1.16, 1.25, 1.36] as readonly number[],
  // Fire-rate multipliers per level (index = level - 1)
  rateMults: [1.0, 1.05, 1.10, 1.15, 1.22] as readonly number[],
};

export const masteryLevelFor = (kills: number) => MASTERY_THRESHOLDS.filter((th) => kills >= th).length;
export const runLevelFor = (kills: number) =>
  Math.min(TOWER_LEVEL_CONFIG.maxLevel, TOWER_LEVEL_CONFIG.killThresholds.filter((th) => kills >= th).length);

type Kills = Partial<Record<TowerKey, number>>;
export const masteryDamageMult = (kills: Kills, type: TowerKey) => 1 + (masteryLevelFor(kills[type] ?? 0) - 1) * MASTERY_DMG_PER_LEVEL;
export const masteryRangeMult = (kills: Kills, type: TowerKey) => 1 + (masteryLevelFor(kills[type] ?? 0) - 1) * MASTERY_RANGE_PER_LEVEL;
export const runDamageMult = (kills: Kills, type: TowerKey) => TOWER_LEVEL_CONFIG.dmgMults[runLevelFor(kills[type] ?? 0) - 1] ?? 1;
export const runRateMult = (kills: Kills, type: TowerKey) => TOWER_LEVEL_CONFIG.rateMults[runLevelFor(kills[type] ?? 0) - 1] ?? 1;
