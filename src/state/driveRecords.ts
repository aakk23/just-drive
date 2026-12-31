export interface DriveRecords {
  totalDistanceMeters: number;
  bestRunMeters: number;
  totalDrives: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const DRIVE_RECORDS_STORAGE_KEY = 'endless-night-drive:records:v1';

export const EMPTY_DRIVE_RECORDS: DriveRecords = {
  totalDistanceMeters: 0,
  bestRunMeters: 0,
  totalDrives: 0,
};

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Private browsing or blocked storage — degrade gracefully in memory.
  }
  return null;
}

function sanitizeMeters(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

function sanitizeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

export function loadDriveRecords(storage: StorageLike | null = getDefaultStorage()): DriveRecords {
  if (!storage) {
    return { ...EMPTY_DRIVE_RECORDS };
  }
  try {
    const raw = storage.getItem(DRIVE_RECORDS_STORAGE_KEY);
    if (!raw) {
      return { ...EMPTY_DRIVE_RECORDS };
    }
    const parsed = JSON.parse(raw) as Partial<DriveRecords>;
    return {
      totalDistanceMeters: sanitizeMeters(parsed.totalDistanceMeters),
      bestRunMeters: sanitizeMeters(parsed.bestRunMeters),
      totalDrives: sanitizeCount(parsed.totalDrives),
    };
  } catch {
    return { ...EMPTY_DRIVE_RECORDS };
  }
}

export function saveDriveRecords(
  records: DriveRecords,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    const clean: DriveRecords = {
      totalDistanceMeters: sanitizeMeters(records.totalDistanceMeters),
      bestRunMeters: sanitizeMeters(records.bestRunMeters),
      totalDrives: sanitizeCount(records.totalDrives),
    };
    storage.setItem(DRIVE_RECORDS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota/permission errors.
  }
}

export function applyRunProgress(
  current: DriveRecords,
  prevRunMeters: number,
  nextRunMeters: number,
): { records: DriveRecords; changed: boolean; newBest: boolean } {
  const prev = sanitizeMeters(prevRunMeters);
  const next = sanitizeMeters(nextRunMeters);
  const delta = next > prev ? next - prev : 0;
  const beatBest = next > current.bestRunMeters && next > 0;

  if (delta <= 0 && !beatBest) {
    return { records: current, changed: false, newBest: false };
  }

  return {
    records: {
      totalDistanceMeters: current.totalDistanceMeters + delta,
      bestRunMeters: beatBest ? next : current.bestRunMeters,
      totalDrives: current.totalDrives,
    },
    changed: true,
    newBest: beatBest,
  };
}

export function formatDistanceKm(meters: number): string {
  const km = sanitizeMeters(meters) / 1000;
  if (km >= 1000) {
    return `${Math.round(km).toLocaleString()} km`;
  }
  if (km >= 100) {
    return `${km.toFixed(1)} km`;
  }
  return `${km.toFixed(2)} km`;
}
