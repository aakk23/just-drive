import { describe, expect, it } from 'vitest';
import {
  DRIVE_RECORDS_STORAGE_KEY,
  applyRunProgress,
  formatDistanceKm,
  loadDriveRecords,
  saveDriveRecords,
  type StorageLike,
} from '../../src/state/driveRecords.ts';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

describe('driveRecords persistence & tracking', () => {
  it('defaults to zero records when storage is empty or corrupted', () => {
    const empty = createMemoryStorage();
    expect(loadDriveRecords(empty)).toEqual({
      totalDistanceMeters: 0,
      bestRunMeters: 0,
      totalDrives: 0,
    });

    empty.setItem(DRIVE_RECORDS_STORAGE_KEY, '{not-json');
    expect(loadDriveRecords(empty)).toEqual({
      totalDistanceMeters: 0,
      bestRunMeters: 0,
      totalDrives: 0,
    });
  });

  it('saves and reloads valid records cleanly while sanitizing invalid values', () => {
    const storage = createMemoryStorage();
    saveDriveRecords(
      { totalDistanceMeters: 12450, bestRunMeters: 6200, totalDrives: 3.8 },
      storage,
    );
    expect(loadDriveRecords(storage)).toEqual({
      totalDistanceMeters: 12450,
      bestRunMeters: 6200,
      totalDrives: 3,
    });

    storage.setItem(
      DRIVE_RECORDS_STORAGE_KEY,
      JSON.stringify({ totalDistanceMeters: -10, bestRunMeters: 'bad', totalDrives: null }),
    );
    expect(loadDriveRecords(storage)).toEqual({
      totalDistanceMeters: 0,
      bestRunMeters: 0,
      totalDrives: 0,
    });
  });

  it('accumulates overall distance across drives and tracks best single instance', () => {
    let records = { totalDistanceMeters: 0, bestRunMeters: 0, totalDrives: 1 };

    // First drive: 0 -> 1,500 m
    const r1 = applyRunProgress(records, 0, 1500);
    expect(r1.changed).toBe(true);
    expect(r1.newBest).toBe(true);
    expect(r1.records.totalDistanceMeters).toBe(1500);
    expect(r1.records.bestRunMeters).toBe(1500);
    records = r1.records;

    // Second shorter drive: 0 -> 900 m (total grows, best stays 1,500 m)
    const r2 = applyRunProgress(records, 0, 900);
    expect(r2.changed).toBe(true);
    expect(r2.newBest).toBe(false);
    expect(r2.records.totalDistanceMeters).toBe(2400);
    expect(r2.records.bestRunMeters).toBe(1500);
    records = r2.records;

    // Continue second drive past 1,500 m -> 2,100 m (total +1,200 m = 3,600 m, new best 2,100 m)
    const r3 = applyRunProgress(records, 900, 2100);
    expect(r3.changed).toBe(true);
    expect(r3.newBest).toBe(true);
    expect(r3.records.totalDistanceMeters).toBe(3600);
    expect(r3.records.bestRunMeters).toBe(2100);
  });

  it('ignores non-positive deltas and formats km clearly', () => {
    const start = { totalDistanceMeters: 500, bestRunMeters: 500, totalDrives: 1 };
    expect(applyRunProgress(start, 400, 350).changed).toBe(false);
    expect(formatDistanceKm(0)).toBe('0.00 km');
    expect(formatDistanceKm(4321)).toBe('4.32 km');
    expect(formatDistanceKm(124560)).toBe('124.6 km');
    expect(formatDistanceKm(1523400)).toBe('1,523 km');
  });
});
