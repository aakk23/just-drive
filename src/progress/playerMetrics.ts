import type { StorageLike } from '../state/driveRecords.ts';
import type { SceneryId } from '../world/types.ts';

export const PLAYER_METRICS_STORAGE_KEY = 'just-drive:metrics:v1';
export const MAX_VALID_TOP_SPEED_KMH = 250;

export interface PlayerMetrics {
  carCrashes: number;
  railCrashes: number;
  reverseDistanceMeters: number;
  ghostEncounters: number;
  forestDistanceMeters: number;
  mountainPassDistanceMeters: number;
  topSpeedKmh: number;
  updatedAt: string;
}

export interface MetricsDelta {
  carCrashes?: number;
  railCrashes?: number;
  reverseDistanceMeters?: number;
  ghostEncounters?: number;
  mapId?: SceneryId;
  mapDistanceMeters?: number;
  topSpeedKmh?: number;
}

export const EMPTY_PLAYER_METRICS: PlayerMetrics = {
  carCrashes: 0,
  railCrashes: 0,
  reverseDistanceMeters: 0,
  ghostEncounters: 0,
  forestDistanceMeters: 0,
  mountainPassDistanceMeters: 0,
  topSpeedKmh: 0,
  updatedAt: '1970-01-01T00:00:00.000Z',
};

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Private browsing or blocked storage.
  }
  return null;
}

function sanitizeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function sanitizeMeters(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.round(value * 100) / 100;
}

function sanitizeSpeedKmh(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.round(Math.min(MAX_VALID_TOP_SPEED_KMH, value) * 10) / 10;
}

export function loadPlayerMetrics(
  storage: StorageLike | null = getDefaultStorage(),
): PlayerMetrics {
  if (!storage) {
    return { ...EMPTY_PLAYER_METRICS };
  }
  try {
    const raw = storage.getItem(PLAYER_METRICS_STORAGE_KEY);
    if (!raw) {
      return { ...EMPTY_PLAYER_METRICS };
    }
    const parsed = JSON.parse(raw) as Partial<PlayerMetrics>;
    return {
      carCrashes: sanitizeCount(parsed.carCrashes),
      railCrashes: sanitizeCount(parsed.railCrashes),
      reverseDistanceMeters: sanitizeMeters(parsed.reverseDistanceMeters),
      ghostEncounters: sanitizeCount(parsed.ghostEncounters),
      forestDistanceMeters: sanitizeMeters(parsed.forestDistanceMeters),
      mountainPassDistanceMeters: sanitizeMeters(parsed.mountainPassDistanceMeters),
      topSpeedKmh: sanitizeSpeedKmh(parsed.topSpeedKmh),
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt.length > 0
          ? parsed.updatedAt
          : EMPTY_PLAYER_METRICS.updatedAt,
    };
  } catch {
    return { ...EMPTY_PLAYER_METRICS };
  }
}

export function savePlayerMetrics(
  metrics: PlayerMetrics,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(PLAYER_METRICS_STORAGE_KEY, JSON.stringify(metrics));
  } catch {
    // Ignore storage quota/permission errors.
  }
}

export function applyMetricsDelta(
  current: PlayerMetrics,
  delta: MetricsDelta,
  nowIso: string = new Date().toISOString(),
): { next: PlayerMetrics; changed: boolean } {
  const carAdd = sanitizeCount(delta.carCrashes);
  const railAdd = sanitizeCount(delta.railCrashes);
  const revAdd = sanitizeMeters(delta.reverseDistanceMeters);
  const ghostAdd = sanitizeCount(delta.ghostEncounters);
  const mapAdd = sanitizeMeters(delta.mapDistanceMeters);
  const speedCand = sanitizeSpeedKmh(delta.topSpeedKmh);

  const forestAdd = delta.mapId === 'forest' ? mapAdd : 0;
  const mountainAdd = delta.mapId === 'mountain_pass' ? mapAdd : 0;
  const beatTopSpeed = speedCand > current.topSpeedKmh;

  if (
    carAdd <= 0 &&
    railAdd <= 0 &&
    revAdd <= 0 &&
    ghostAdd <= 0 &&
    forestAdd <= 0 &&
    mountainAdd <= 0 &&
    !beatTopSpeed
  ) {
    return { next: current, changed: false };
  }

  return {
    changed: true,
    next: {
      carCrashes: current.carCrashes + carAdd,
      railCrashes: current.railCrashes + railAdd,
      reverseDistanceMeters: sanitizeMeters(current.reverseDistanceMeters + revAdd),
      ghostEncounters: current.ghostEncounters + ghostAdd,
      forestDistanceMeters: sanitizeMeters(current.forestDistanceMeters + forestAdd),
      mountainPassDistanceMeters: sanitizeMeters(current.mountainPassDistanceMeters + mountainAdd),
      topSpeedKmh: beatTopSpeed ? speedCand : current.topSpeedKmh,
      updatedAt: nowIso,
    },
  };
}

/**
 * Monotonic max merge for achievement-bearing metrics across devices.
 * Guarantees cloud sync can never wipe or shrink locally earned stats.
 */
export function mergePlayerMetrics(
  local: PlayerMetrics,
  remote: PlayerMetrics,
): { merged: PlayerMetrics; localWonAnyField: boolean } {
  let localWonAnyField = false;
  const pickMax = (l: number, r: number): number => {
    if (l > r) {
      localWonAnyField = true;
      return l;
    }
    return r;
  };

  const merged: PlayerMetrics = {
    carCrashes: pickMax(sanitizeCount(local.carCrashes), sanitizeCount(remote.carCrashes)),
    railCrashes: pickMax(sanitizeCount(local.railCrashes), sanitizeCount(remote.railCrashes)),
    reverseDistanceMeters: pickMax(
      sanitizeMeters(local.reverseDistanceMeters),
      sanitizeMeters(remote.reverseDistanceMeters),
    ),
    ghostEncounters: pickMax(
      sanitizeCount(local.ghostEncounters),
      sanitizeCount(remote.ghostEncounters),
    ),
    forestDistanceMeters: pickMax(
      sanitizeMeters(local.forestDistanceMeters),
      sanitizeMeters(remote.forestDistanceMeters),
    ),
    mountainPassDistanceMeters: pickMax(
      sanitizeMeters(local.mountainPassDistanceMeters),
      sanitizeMeters(remote.mountainPassDistanceMeters),
    ),
    topSpeedKmh: pickMax(
      sanitizeSpeedKmh(local.topSpeedKmh),
      sanitizeSpeedKmh(remote.topSpeedKmh),
    ),
    updatedAt: localWonAnyField ? local.updatedAt : remote.updatedAt,
  };

  return { merged, localWonAnyField };
}
