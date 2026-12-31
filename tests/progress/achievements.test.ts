import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENT_CATALOG,
  HIDDEN_ACHIEVEMENT_COUNT,
  STANDARD_ACHIEVEMENT_COUNT,
} from '../../src/progress/achievementCatalog.ts';
import {
  buildEvaluationInput,
  evaluateAchievements,
  getAchievementProgress,
  mergeUnlockedAchievements,
  summarizeAwards,
} from '../../src/progress/achievements.ts';
import {
  isEmblemUnlocked,
  isPaintUnlocked,
  isTitleUnlocked,
  resolveSafeEmblemId,
  resolveSafePaintColor,
  resolveSafeTitleId,
} from '../../src/progress/cosmeticRewards.ts';
import { EMPTY_PLAYER_METRICS } from '../../src/progress/playerMetrics.ts';
import type { DriveSessionRecord } from '../../src/progress/progressTypes.ts';

function makeSession(
  id: string,
  mapId: 'forest' | 'mountain_pass',
  distanceKm: number,
): DriveSessionRecord {
  return {
    id,
    userId: null,
    guestId: 'g-1',
    distanceKm,
    mapId,
    source: 'live',
    startedAt: '2026-12-01T00:00:00.000Z',
    completedAt: '2026-12-01T00:30:00.000Z',
    syncStatus: 'local_only',
    retryCount: 0,
    lastSyncError: null,
  };
}

describe('achievement catalog & pure evaluator', () => {
  it('defines 18 standard and 8 hidden awards with distinct IDs and proper trust tags', () => {
    expect(STANDARD_ACHIEVEMENT_COUNT).toBe(18);
    expect(HIDDEN_ACHIEVEMENT_COUNT).toBe(8);
    const ids = new Set(ACHIEVEMENT_CATALOG.map((a) => a.id));
    expect(ids.size).toBe(26);

    // Every distance/run/map/session award must derive from drive_sessions when signed in.
    for (const def of ACHIEVEMENT_CATALOG) {
      if (
        def.category === 'distance' ||
        def.category === 'endurance' ||
        def.category === 'exploration' ||
        def.category === 'consistency'
      ) {
        expect(def.cloudTrustSource).toBe('session_derived');
      } else {
        expect(def.cloudTrustSource).toBe('metric_reported');
      }
    }
  });

  it('derives map totals and eligible sessions from drive_sessions (ignoring <100 m stubs)', () => {
    const sessions = [
      makeSession('1', 'forest', 12),
      makeSession('2', 'mountain_pass', 8),
      makeSession('3', 'forest', 0.05), // stub < 0.1 km should not count as eligible drive
    ];
    const input = buildEvaluationInput(
      { totalDistanceMeters: 20_050, bestRunMeters: 12_000, totalDrives: 3 },
      { ...EMPTY_PLAYER_METRICS, forestDistanceMeters: 999_000 }, // overridden by sessions
      sessions,
    );
    expect(input.forestDistanceKm).toBeCloseTo(12.05, 2);
    expect(input.mountainPassDistanceKm).toBe(8);
    expect(input.eligibleSessions).toBe(2);
  });

  it('tags guest unlocks local_only and signed-in unlocks by trust source without duplicates', () => {
    const input = buildEvaluationInput(
      { totalDistanceMeters: 12_000, bestRunMeters: 6_000, totalDrives: 5 },
      { ...EMPTY_PLAYER_METRICS, topSpeedKmh: 125, ghostEncounters: 1 },
      [
        makeSession('s1', 'forest', 6),
        makeSession('s2', 'mountain_pass', 6),
      ],
    );

    const guestUnlocks = evaluateAchievements(input, new Map(), false, '2026-12-31T10:00:00.000Z');
    const guestIds = new Set(guestUnlocks.map((r) => r.achievementId));
    expect(guestIds.has('dist_first_drive')).toBe(true);
    expect(guestIds.has('dist_total_10')).toBe(true);
    expect(guestIds.has('run_best_5')).toBe(true);
    expect(guestIds.has('map_both_5')).toBe(true);
    expect(guestIds.has('speed_120')).toBe(true);
    expect(guestIds.has('hid_ghost_1')).toBe(true);
    expect(guestUnlocks.every((r) => r.trustSource === 'local_only')).toBe(true);

    // Re-evaluating with existing unlocks returns zero duplicates.
    const existingMap = new Map(guestUnlocks.map((r) => [r.achievementId, r]));
    expect(evaluateAchievements(input, existingMap, false)).toHaveLength(0);

    // Signed-in evaluation assigns session_derived vs metric_reported.
    const cloudUnlocks = evaluateAchievements(input, new Map(), true, '2026-12-31T10:05:00.000Z');
    const byId = new Map(cloudUnlocks.map((r) => [r.achievementId, r]));
    expect(byId.get('dist_total_10')?.trustSource).toBe('session_derived');
    expect(byId.get('map_both_5')?.trustSource).toBe('session_derived');
    expect(byId.get('speed_120')?.trustSource).toBe('metric_reported');
    expect(byId.get('hid_ghost_1')?.trustSource).toBe('metric_reported');
  });

  it('merges unlock sets keeping earliest timestamp and upgrading local_only trust', () => {
    const merged = mergeUnlockedAchievements(
      [
        {
          id: 'dist_total_10',
          achievementId: 'dist_total_10',
          tier: 'bronze',
          isHidden: false,
          trustSource: 'local_only',
          unlockedAt: '2026-12-30T10:00:00.000Z',
        },
      ],
      [
        {
          id: 'dist_total_10',
          achievementId: 'dist_total_10',
          tier: 'bronze',
          isHidden: false,
          trustSource: 'session_derived',
          unlockedAt: '2026-12-31T10:00:00.000Z',
        },
        {
          id: 'hid_reverse_500',
          achievementId: 'hid_reverse_500',
          tier: 'bronze',
          isHidden: true,
          trustSource: 'metric_reported',
          unlockedAt: '2026-12-31T11:00:00.000Z',
        },
      ],
    );
    expect(merged).toHaveLength(2);
    const d10 = merged.find((m) => m.achievementId === 'dist_total_10');
    expect(d10?.unlockedAt).toBe('2026-12-30T10:00:00.000Z');
    expect(d10?.trustSource).toBe('session_derived');
  });

  it('summarizes undiscovered true secrets separately and computes clamped progress ratios', () => {
    const summaryEmpty = summarizeAwards(new Set());
    expect(summaryEmpty.standardUnlocked).toBe(0);
    expect(summaryEmpty.standardTotal).toBe(18);
    expect(summaryEmpty.hiddenUnlocked).toBe(0);
    expect(summaryEmpty.hiddenTotal).toBe(8);
    expect(summaryEmpty.undiscoveredTrueSecrets).toBe(4);

    const def = ACHIEVEMENT_CATALOG.find((a) => a.id === 'dist_total_10')!;
    const p = getAchievementProgress(
      def,
      buildEvaluationInput(
        { totalDistanceMeters: 5_000, bestRunMeters: 5_000, totalDrives: 1 },
        EMPTY_PLAYER_METRICS,
      ),
      new Set(),
    );
    expect(p.ratio).toBeCloseTo(0.5, 4);
    expect(p.unlocked).toBe(false);
  });

  it('keeps existing 6 paints free and enforces unlock + safe fallback on prestige cosmetics', () => {
    const empty = new Set<string>();
    expect(isPaintUnlocked('guards_red', empty)).toBe(true);
    expect(isPaintUnlocked('night_blue', empty)).toBe(true);
    expect(isPaintUnlocked('horizon_crimson', empty)).toBe(false);
    expect(isPaintUnlocked('phantom_slate', empty)).toBe(false);
    expect(resolveSafePaintColor('horizon_crimson', empty)).toBe('guards_red');

    expect(isTitleUnlocked('none', empty)).toBe(true);
    expect(isTitleUnlocked('seen_in_fog', empty)).toBe(false);
    expect(resolveSafeTitleId('seen_in_fog', empty)).toBe('none');

    expect(isEmblemUnlocked('standard', empty)).toBe(true);
    expect(isEmblemUnlocked('horizon_bar', empty)).toBe(false);
    expect(resolveSafeEmblemId('horizon_bar', empty)).toBe('standard');

    const withUnlocks = new Set(['dist_total_100', 'hid_ghost_1', 'run_best_100']);
    expect(isPaintUnlocked('horizon_crimson', withUnlocks)).toBe(true);
    expect(isPaintUnlocked('phantom_slate', withUnlocks)).toBe(true);
    expect(isTitleUnlocked('seen_in_fog', withUnlocks)).toBe(true);
    expect(isEmblemUnlocked('horizon_bar', withUnlocks)).toBe(true);
  });
});
