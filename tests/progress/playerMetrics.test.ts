import { describe, expect, it } from 'vitest';
import {
  EMPTY_PLAYER_METRICS,
  MAX_VALID_TOP_SPEED_KMH,
  PLAYER_METRICS_STORAGE_KEY,
  applyMetricsDelta,
  loadPlayerMetrics,
  mergePlayerMetrics,
  savePlayerMetrics,
} from '../../src/progress/playerMetrics.ts';
import type { StorageLike } from '../../src/state/driveRecords.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('playerMetrics tracking, persistence, and monotonic cloud merge', () => {
  it('accumulates crashes, reverse distance, ghost encounters, per-map distance, and top speed', () => {
    let m = { ...EMPTY_PLAYER_METRICS };
    m = applyMetricsDelta(
      m,
      {
        carCrashes: 2,
        railCrashes: 3,
        reverseDistanceMeters: 145.6,
        ghostEncounters: 1,
        mapId: 'forest',
        mapDistanceMeters: 1200,
        topSpeedKmh: 162.4,
      },
      '2026-12-31T10:00:00.000Z',
    ).next;

    m = applyMetricsDelta(
      m,
      {
        carCrashes: 1,
        reverseDistanceMeters: 54.4,
        mapId: 'mountain_pass',
        mapDistanceMeters: 850.5,
        topSpeedKmh: 140, // lower than existing top speed -> must NOT overwrite
      },
      '2026-12-31T10:05:00.000Z',
    ).next;

    expect(m).toEqual({
      carCrashes: 3,
      railCrashes: 3,
      reverseDistanceMeters: 200,
      ghostEncounters: 1,
      forestDistanceMeters: 1200,
      mountainPassDistanceMeters: 850.5,
      topSpeedKmh: 162.4,
      updatedAt: '2026-12-31T10:05:00.000Z',
    });

    // No-op delta marks changed=false.
    expect(applyMetricsDelta(m, { topSpeedKmh: 100 }).changed).toBe(false);
  });

  it('clamps physics spikes and sanitizes corrupt storage payloads', () => {
    const store = createMemoryStorage();
    const { next } = applyMetricsDelta(EMPTY_PLAYER_METRICS, {
      topSpeedKmh: 999,
      carCrashes: -5,
      reverseDistanceMeters: Number.NaN,
    });
    expect(next.topSpeedKmh).toBe(MAX_VALID_TOP_SPEED_KMH);
    expect(next.carCrashes).toBe(0);
    expect(next.reverseDistanceMeters).toBe(0);

    savePlayerMetrics(next, store);
    expect(loadPlayerMetrics(store).topSpeedKmh).toBe(MAX_VALID_TOP_SPEED_KMH);

    store.setItem(PLAYER_METRICS_STORAGE_KEY, '{corrupt');
    expect(loadPlayerMetrics(store)).toEqual(EMPTY_PLAYER_METRICS);
  });

  it('merges multi-device metrics monotonically so cloud sync never reduces earned metrics', () => {
    const local = {
      carCrashes: 7,
      railCrashes: 2,
      reverseDistanceMeters: 310,
      ghostEncounters: 2,
      forestDistanceMeters: 4200,
      mountainPassDistanceMeters: 800,
      topSpeedKmh: 184.5,
      updatedAt: '2026-12-31T12:00:00.000Z',
    };
    const remote = {
      carCrashes: 4,
      railCrashes: 9,
      reverseDistanceMeters: 520,
      ghostEncounters: 1,
      forestDistanceMeters: 2100,
      mountainPassDistanceMeters: 3500,
      topSpeedKmh: 171.2,
      updatedAt: '2026-12-31T11:30:00.000Z',
    };

    const { merged, localWonAnyField } = mergePlayerMetrics(local, remote);
    expect(localWonAnyField).toBe(true);
    expect(merged.carCrashes).toBe(7);
    expect(merged.railCrashes).toBe(9);
    expect(merged.reverseDistanceMeters).toBe(520);
    expect(merged.ghostEncounters).toBe(2);
    expect(merged.forestDistanceMeters).toBe(4200);
    expect(merged.mountainPassDistanceMeters).toBe(3500);
    expect(merged.topSpeedKmh).toBe(184.5);
  });
});
