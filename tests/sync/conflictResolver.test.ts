import { describe, expect, it } from 'vitest';
import { derivePlayerStats } from '../../src/progress/progressStats.ts';
import type {
  DriveSessionRecord,
  VersionedPlayerSettings,
} from '../../src/progress/progressTypes.ts';
import {
  mergeSessionsById,
  mergeVersionedSettings,
} from '../../src/sync/conflictResolver.ts';
import {
  MAX_RETRY_DELAY_MS,
  MAX_SYNC_RETRIES,
  computeBackoffMs,
  shouldRetrySync,
} from '../../src/sync/syncQueue.ts';

function makeSession(id: string, km: number, iso = '2026-12-30T10:00:00.000Z'): DriveSessionRecord {
  return {
    id,
    userId: 'user-1',
    guestId: 'guest-1',
    distanceKm: km,
    mapId: 'forest',
    source: 'live',
    startedAt: iso,
    completedAt: iso,
    syncStatus: 'synced',
    retryCount: 0,
    lastSyncError: null,
  };
}

describe('sync conflict resolution and retry backoff', () => {
  it('merges distinct guest and account sessions accurately without duplicating matching UUIDs', () => {
    // Mirrors Login-creation.md §5 example: account 400 km / best 80 km / 10 sessions
    // + guest 250 km / best 120 km / 8 sessions => 650 km / best 120 km / 18 sessions.
    const account = [
      makeSession('acc-0', 80),
      ...Array.from({ length: 8 }, (_, i) => makeSession(`acc-${i + 1}`, 35)),
      makeSession('acc-9', 40),
    ];
    const guest = [
      makeSession('gst-0', 120),
      ...Array.from({ length: 6 }, (_, i) => makeSession(`gst-${i + 1}`, 18)),
      makeSession('gst-7', 22),
    ];

    const merged = mergeSessionsById(guest, account);
    expect(derivePlayerStats(merged)).toEqual({
      totalDistanceKm: 650,
      bestDriveKm: 120,
      totalSessions: 18,
    });

    // Re-merging identical session IDs must never double-count.
    const mergedTwice = mergeSessionsById(merged, guest);
    expect(derivePlayerStats(mergedTwice)).toEqual({
      totalDistanceKm: 650,
      bestDriveKm: 120,
      totalSessions: 18,
    });
  });

  it('merges player settings per field so unrelated changes on two devices never clobber each other', () => {
    const mobileLocal: VersionedPlayerSettings = {
      id: 'primary',
      selectedVehicleColor: 'racing_yellow',
      selectedVehicleColorUpdatedAt: '2026-12-31T12:00:00.000Z', // NEWER on mobile
      preferredMap: 'forest',
      preferredMapUpdatedAt: '2026-12-31T08:00:00.000Z',
      cameraMode: 'chase',
      cameraModeUpdatedAt: '2026-12-31T08:00:00.000Z',
      settings: { graphicsPreset: 'balanced', trafficDensity: 'rare', tiltSteeringEnabled: false },
      settingsUpdatedAt: '2026-12-31T08:00:00.000Z',
      updatedAt: '2026-12-31T12:00:00.000Z',
      syncStatus: 'pending',
    };

    const desktopRemote: VersionedPlayerSettings = {
      id: 'primary',
      selectedVehicleColor: 'guards_red',
      selectedVehicleColorUpdatedAt: '2026-12-31T09:00:00.000Z',
      preferredMap: 'mountain_pass',
      preferredMapUpdatedAt: '2026-12-31T11:30:00.000Z', // NEWER on desktop
      cameraMode: 'cockpit',
      cameraModeUpdatedAt: '2026-12-31T11:00:00.000Z', // NEWER on desktop
      settings: { graphicsPreset: 'high', trafficDensity: 'heavy', tiltSteeringEnabled: false },
      settingsUpdatedAt: '2026-12-31T10:30:00.000Z', // NEWER on desktop
      updatedAt: '2026-12-31T11:30:00.000Z',
      syncStatus: 'synced',
    };

    const { merged, localWonAnyField } = mergeVersionedSettings(mobileLocal, desktopRemote);
    expect(localWonAnyField).toBe(true);
    expect(merged.selectedVehicleColor).toBe('racing_yellow');
    expect(merged.preferredMap).toBe('mountain_pass');
    expect(merged.cameraMode).toBe('cockpit');
    expect(merged.settings.graphicsPreset).toBe('high');
    expect(merged.settings.trafficDensity).toBe('heavy');
  });

  it('bounds exponential retry backoff and stops after MAX_SYNC_RETRIES', () => {
    expect(computeBackoffMs(0)).toBe(2000);
    expect(computeBackoffMs(1)).toBe(4000);
    expect(computeBackoffMs(2)).toBe(8000);
    expect(computeBackoffMs(99)).toBe(MAX_RETRY_DELAY_MS);
    expect(shouldRetrySync(0)).toBe(true);
    expect(shouldRetrySync(MAX_SYNC_RETRIES - 1)).toBe(true);
    expect(shouldRetrySync(MAX_SYNC_RETRIES)).toBe(false);
  });
});
