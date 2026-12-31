import type { CameraMode } from '../engine/CameraManager.ts';
import type { GraphicsPresetId, TrafficDensityId } from '../state/graphicsSettings.ts';
import type { PlayerCarColorId } from '../vehicle/vehicleColors.ts';
import type { SceneryId } from '../world/types.ts';

export type SyncStatus = 'local_only' | 'pending' | 'syncing' | 'synced' | 'error';

export type SessionSource = 'live' | 'legacy';

export interface GuestIdentity {
  id: 'primary';
  guestId: string;
  createdAt: string;
  lastActiveAt: string;
  legacyMigrated: boolean;
}

export interface DriveSessionRecord {
  id: string; // UUID preserved unchanged during guest -> account migration
  userId: string | null; // null while guest-owned
  guestId: string;
  distanceKm: number; // Eligible distance only (wrong-way excluded)
  mapId: SceneryId;
  source: SessionSource;
  startedAt: string; // ISO-8601 UTC
  completedAt: string; // ISO-8601 UTC
  syncStatus: SyncStatus;
  retryCount: number;
  lastSyncError: string | null;
}

export interface PlayerStats {
  totalDistanceKm: number;
  bestDriveKm: number;
  totalSessions: number;
}

export interface ExtraSettingsPayload {
  graphicsPreset: GraphicsPresetId;
  trafficDensity: TrafficDensityId;
  tiltSteeringEnabled: boolean;
}

/**
 * Per-field timestamped settings so updating colour on phone and scenery on desktop
 * merges cleanly without clobbering unrelated preferences.
 */
export interface VersionedPlayerSettings {
  id: 'primary';
  selectedVehicleColor: PlayerCarColorId;
  selectedVehicleColorUpdatedAt: string;
  preferredMap: SceneryId;
  preferredMapUpdatedAt: string;
  cameraMode: CameraMode;
  cameraModeUpdatedAt: string;
  settings: ExtraSettingsPayload;
  settingsUpdatedAt: string;
  updatedAt: string;
  syncStatus: SyncStatus;
}

export interface GuestMigrationLedgerEntry {
  key: string; // `${userId}:${guestId}`
  userId: string;
  guestId: string;
  sessionsImported: number;
  completedAt: string;
}

export interface MigrationBackupRecord {
  id: string;
  userId: string;
  guestId: string;
  sessions: DriveSessionRecord[];
  settings: VersionedPlayerSettings | null;
  createdAt: string;
}

export interface MigrationResult {
  alreadyMigrated: boolean;
  sessionsImported: number;
  stats: PlayerStats;
}
