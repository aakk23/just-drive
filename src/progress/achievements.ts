/**
 * Pure TypeScript achievement evaluator, progress helper, and union-merge logic.
 * Zero React, Rapier, or GameEngine imports.
 */
import type { DriveRecords } from '../state/driveRecords.ts';
import type { PlayerMetrics } from './playerMetrics.ts';
import type { DriveSessionRecord } from './progressTypes.ts';
import {
  ACHIEVEMENT_CATALOG,
  type AchievementDefinition,
  type AchievementEvaluationInput,
  type AchievementTrustSource,
  type UnlockedAchievementRecord,
} from './achievementCatalog.ts';

export const ELIGIBLE_SESSION_MIN_KM = 0.1;

export interface AchievementProgress {
  current: number;
  target: number;
  ratio: number; // 0..1
  unlocked: boolean;
}

export interface AwardsSummary {
  standardUnlocked: number;
  standardTotal: number;
  hiddenUnlocked: number;
  hiddenTotal: number;
  undiscoveredTrueSecrets: number;
}

export function buildEvaluationInput(
  records: DriveRecords,
  metrics: PlayerMetrics,
  sessions: readonly DriveSessionRecord[] = [],
): AchievementEvaluationInput {
  let forestSessionKm = 0;
  let mountainSessionKm = 0;
  let eligibleSessions = 0;

  for (const s of sessions) {
    if (s.distanceKm > 0) {
      if (s.mapId === 'mountain_pass') {
        mountainSessionKm += s.distanceKm;
      } else {
        forestSessionKm += s.distanceKm;
      }
    }
    if (s.distanceKm >= ELIGIBLE_SESSION_MIN_KM) {
      eligibleSessions += 1;
    }
  }

  // Fallback to aggregate metrics/records if sessions list isn't populated yet (e.g. cold boot).
  const forestDistanceKm =
    sessions.length > 0 ? forestSessionKm : metrics.forestDistanceMeters / 1000;
  const mountainPassDistanceKm =
    sessions.length > 0 ? mountainSessionKm : metrics.mountainPassDistanceMeters / 1000;
  const sessionCount = sessions.length > 0 ? eligibleSessions : records.totalDrives;

  return {
    totalDistanceKm: records.totalDistanceMeters / 1000,
    bestDriveKm: records.bestRunMeters / 1000,
    forestDistanceKm,
    mountainPassDistanceKm,
    eligibleSessions: sessionCount,
    topSpeedKmh: metrics.topSpeedKmh,
    ghostEncounters: metrics.ghostEncounters,
    reverseDistanceMeters: metrics.reverseDistanceMeters,
    railCrashes: metrics.railCrashes,
    carCrashes: metrics.carCrashes,
  };
}

export function getMetricValue(
  def: AchievementDefinition,
  input: AchievementEvaluationInput,
): number {
  switch (def.metric) {
    case 'total_distance_km':
      return input.totalDistanceKm;
    case 'best_drive_km':
      return input.bestDriveKm;
    case 'forest_distance_km':
      return input.forestDistanceKm;
    case 'mountain_pass_distance_km':
      return input.mountainPassDistanceKm;
    case 'both_maps_min_km':
      return Math.min(input.forestDistanceKm, input.mountainPassDistanceKm);
    case 'eligible_sessions':
      return input.eligibleSessions;
    case 'top_speed_kmh':
      return input.topSpeedKmh;
    case 'ghost_encounters':
      return input.ghostEncounters;
    case 'reverse_distance_m':
      return input.reverseDistanceMeters;
    case 'rail_crashes':
      return input.railCrashes;
    case 'car_crashes':
      return input.carCrashes;
    case 'total_crashes':
      return input.carCrashes + input.railCrashes;
  }
}

export function getAchievementProgress(
  def: AchievementDefinition,
  input: AchievementEvaluationInput,
  unlockedIds: ReadonlySet<string>,
): AchievementProgress {
  const current = Math.max(0, getMetricValue(def, input));
  const unlocked = unlockedIds.has(def.id) || current >= def.target;
  const ratio = def.target > 0 ? Math.min(1, unlocked ? 1 : current / def.target) : 0;
  return { current, target: def.target, ratio, unlocked };
}

/**
 * Evaluates the catalog against current progress and returns ONLY newly unlocked records.
 * Existing unlocks are never removed or overwritten.
 */
export function evaluateAchievements(
  input: AchievementEvaluationInput,
  alreadyUnlocked: ReadonlyMap<string, UnlockedAchievementRecord>,
  isSignedIn: boolean,
  nowIso: string = new Date().toISOString(),
): UnlockedAchievementRecord[] {
  const newlyUnlocked: UnlockedAchievementRecord[] = [];

  for (const def of ACHIEVEMENT_CATALOG) {
    if (alreadyUnlocked.has(def.id)) {
      continue;
    }
    const value = getMetricValue(def, input);
    if (value >= def.target) {
      const trustSource: AchievementTrustSource = isSignedIn
        ? def.cloudTrustSource
        : 'local_only';
      newlyUnlocked.push({
        id: def.id,
        achievementId: def.id,
        tier: def.tier,
        isHidden: def.isHidden,
        trustSource,
        unlockedAt: nowIso,
      });
    }
  }

  return newlyUnlocked;
}

/**
 * Set-union merge preserving the earliest `unlockedAt` timestamp and upgrading `local_only`
 * trust provenance to cloud-computed provenance (`session_derived` / `metric_reported`) when present.
 */
export function mergeUnlockedAchievements(
  local: readonly UnlockedAchievementRecord[],
  incoming: readonly UnlockedAchievementRecord[],
): UnlockedAchievementRecord[] {
  const map = new Map<string, UnlockedAchievementRecord>();

  const upsert = (rec: UnlockedAchievementRecord) => {
    const existing = map.get(rec.achievementId);
    if (!existing) {
      map.set(rec.achievementId, { ...rec, id: rec.achievementId });
      return;
    }
    const earliestAt =
      Date.parse(rec.unlockedAt) < Date.parse(existing.unlockedAt)
        ? rec.unlockedAt
        : existing.unlockedAt;
    const trustSource =
      existing.trustSource === 'local_only' && rec.trustSource !== 'local_only'
        ? rec.trustSource
        : existing.trustSource;
    map.set(rec.achievementId, {
      ...existing,
      id: rec.achievementId,
      unlockedAt: earliestAt,
      trustSource,
    });
  };

  for (const r of local) upsert(r);
  for (const r of incoming) upsert(r);

  return Array.from(map.values());
}

export function summarizeAwards(
  unlockedIds: ReadonlySet<string>,
): AwardsSummary {
  let standardUnlocked = 0;
  let standardTotal = 0;
  let hiddenUnlocked = 0;
  let hiddenTotal = 0;
  let undiscoveredTrueSecrets = 0;

  for (const def of ACHIEVEMENT_CATALOG) {
    const isUnlocked = unlockedIds.has(def.id);
    if (def.isHidden) {
      hiddenTotal += 1;
      if (isUnlocked) {
        hiddenUnlocked += 1;
      } else if (def.visibility === 'true_secret') {
        undiscoveredTrueSecrets += 1;
      }
    } else {
      standardTotal += 1;
      if (isUnlocked) {
        standardUnlocked += 1;
      }
    }
  }

  return {
    standardUnlocked,
    standardTotal,
    hiddenUnlocked,
    hiddenTotal,
    undiscoveredTrueSecrets,
  };
}
