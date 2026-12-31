import type { DriveRecords } from '../state/driveRecords.ts';
import type { SceneryId } from '../world/types.ts';
import type { DriveSessionRecord, PlayerStats } from './progressTypes.ts';

export const MAX_VALID_SESSION_KM = 50000;

export function sanitizeDistanceKm(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.round(Math.min(MAX_VALID_SESSION_KM, value) * 1000) / 1000;
}

/**
 * Generates a RFC-4122 v4 UUID using crypto.randomUUID when available, with a
 * deterministic-format fallback for older WebViews / test runtimes.
 */
export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Derives a stable, deterministic UUID-shaped identifier from a seed string so
 * legacy aggregate localStorage records migrate idempotently without ever duplicating.
 */
export function createDeterministicUuid(seed: string): string {
  const hash32 = (input: string, init: number): number => {
    let h = init >>> 0;
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  };
  const h1 = hash32(`a:${seed}`, 0x811c9dc5).toString(16).padStart(8, '0');
  const h2 = hash32(`b:${seed}`, 0x9e3779b9).toString(16).padStart(8, '0');
  const h3 = hash32(`c:${seed}`, 0x85ebca6b).toString(16).padStart(8, '0');
  const h4 = hash32(`d:${seed}`, 0xc2b2ae35).toString(16).padStart(8, '0');
  const raw = `${h1}${h2}${h3}${h4}`;
  const versionNib = '5';
  const variantNib = ((Number.parseInt(raw[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${versionNib}${raw.slice(13, 16)}-${variantNib}${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
}

/**
 * Single source of truth for player distance statistics, derived directly from drive sessions.
 */
export function derivePlayerStats(sessions: readonly DriveSessionRecord[]): PlayerStats {
  const seen = new Set<string>();
  let totalKm = 0;
  let bestKm = 0;
  let count = 0;

  for (const s of sessions) {
    if (!s.id || seen.has(s.id)) continue;
    seen.add(s.id);
    const d = sanitizeDistanceKm(s.distanceKm);
    totalKm += d;
    if (d > bestKm) bestKm = d;
    count += 1;
  }

  return {
    totalDistanceKm: Math.round(totalKm * 1000) / 1000,
    bestDriveKm: Math.round(bestKm * 1000) / 1000,
    totalSessions: count,
  };
}

/**
 * Converts derived stats into the existing DriveRecords meter shape used by StartMenu/HUD/PauseMenu.
 */
export function statsToDriveRecords(stats: PlayerStats): DriveRecords {
  return {
    totalDistanceMeters: Math.round(stats.totalDistanceKm * 1000),
    bestRunMeters: Math.round(stats.bestDriveKm * 1000),
    totalDrives: stats.totalSessions,
  };
}

/**
 * Converts pre-existing aggregate localStorage records (`endless-night-drive:records:v1`)
 * into idempotent legacy session record(s) whose SUM equals totalDistance and MAX equals bestRun.
 */
export function convertLegacyRecordsToSessions(
  records: DriveRecords,
  guestId: string,
  mapId: SceneryId,
  nowIso: string,
): DriveSessionRecord[] {
  const totalKm = sanitizeDistanceKm(records.totalDistanceMeters / 1000);
  const bestKm = sanitizeDistanceKm(Math.min(records.bestRunMeters / 1000, totalKm));
  if (totalKm <= 0 && records.totalDrives <= 0) {
    return [];
  }

  const out: DriveSessionRecord[] = [];
  if (bestKm > 0 || (totalKm === 0 && records.totalDrives > 0)) {
    out.push({
      id: createDeterministicUuid(`legacy-best:${guestId}`),
      userId: null,
      guestId,
      distanceKm: bestKm,
      mapId,
      source: 'legacy',
      startedAt: nowIso,
      completedAt: nowIso,
      syncStatus: 'pending',
      retryCount: 0,
      lastSyncError: null,
    });
  }

  let remainingKm = sanitizeDistanceKm(totalKm - bestKm);
  let chunkIndex = 0;
  // Split remainder into chunks <= bestKm so derived MAX(distance_km) stays strictly equal to bestKm!
  const maxChunkKm = bestKm > 0 ? bestKm : remainingKm;
  while (remainingKm > 0 && maxChunkKm > 0 && chunkIndex < 1000) {
    const chunkKm = sanitizeDistanceKm(Math.min(remainingKm, maxChunkKm));
    if (chunkKm <= 0) break;
    out.push({
      id: createDeterministicUuid(`legacy-rem-${chunkIndex}:${guestId}`),
      userId: null,
      guestId,
      distanceKm: chunkKm,
      mapId,
      source: 'legacy',
      startedAt: nowIso,
      completedAt: nowIso,
      syncStatus: 'pending',
      retryCount: 0,
      lastSyncError: null,
    });
    remainingKm = sanitizeDistanceKm(remainingKm - chunkKm);
    chunkIndex += 1;
  }

  return out;
}
