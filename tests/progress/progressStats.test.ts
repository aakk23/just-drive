import { describe, expect, it } from 'vitest';
import {
  convertLegacyRecordsToSessions,
  createDeterministicUuid,
  derivePlayerStats,
  sanitizeDistanceKm,
} from '../../src/progress/progressStats.ts';
import type { DriveSessionRecord } from '../../src/progress/progressTypes.ts';

describe('progressStats & legacy record migration', () => {
  it('derives total distance, best drive, and session count without double-counting duplicate UUIDs', () => {
    const base: DriveSessionRecord = {
      id: '11111111-1111-4111-8111-111111111111',
      userId: null,
      guestId: 'g1',
      distanceKm: 42.5,
      mapId: 'forest',
      source: 'live',
      startedAt: '2026-12-30T10:00:00.000Z',
      completedAt: '2026-12-30T10:25:00.000Z',
      syncStatus: 'local_only',
      retryCount: 0,
      lastSyncError: null,
    };
    const second: DriveSessionRecord = {
      ...base,
      id: '22222222-2222-4222-8222-222222222222',
      distanceKm: 120.25,
      mapId: 'mountain_pass',
    };

    const stats = derivePlayerStats([base, base, second]);
    expect(stats).toEqual({
      totalDistanceKm: 162.75,
      bestDriveKm: 120.25,
      totalSessions: 2,
    });
  });

  it('converts legacy aggregate localStorage records into deterministic idempotent sessions', () => {
    const a = convertLegacyRecordsToSessions(
      { totalDistanceMeters: 250_000, bestRunMeters: 120_000, totalDrives: 8 },
      'guest-abc',
      'mountain_pass',
      '2026-12-31T00:00:00.000Z',
    );
    const b = convertLegacyRecordsToSessions(
      { totalDistanceMeters: 250_000, bestRunMeters: 120_000, totalDrives: 8 },
      'guest-abc',
      'mountain_pass',
      '2026-12-31T00:00:00.000Z',
    );

    expect(a.map((s) => s.id)).toEqual(b.map((s) => s.id));
    expect(a[0]!.source).toBe('legacy');
    expect(derivePlayerStats([...a, ...b])).toEqual({
      totalDistanceKm: 250,
      bestDriveKm: 120,
      totalSessions: 3, // [120, 120, 10] preserves SUM=250 AND MAX=120!
    });
    expect(createDeterministicUuid('legacy-best:guest-abc')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('clamps invalid distance values safely', () => {
    expect(sanitizeDistanceKm(-5)).toBe(0);
    expect(sanitizeDistanceKm(Number.NaN)).toBe(0);
    expect(sanitizeDistanceKm(999_999)).toBe(50_000);
    expect(sanitizeDistanceKm(12.3456)).toBe(12.346);
  });
});
