import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProgressRepository } from './progressRepository.ts';
import type {
  DriveSessionRecord,
  MigrationResult,
  VersionedPlayerSettings,
} from './progressTypes.ts';
import { createUuid } from './progressStats.ts';

function toRpcSessionPayload(sessions: readonly DriveSessionRecord[]) {
  return sessions
    .filter((s) => s.distanceKm >= 0 && Number.isFinite(s.distanceKm))
    .map((s) => ({
      id: s.id,
      distance_km: s.distanceKm,
      map_id: s.mapId,
      source: s.source,
      started_at: s.startedAt,
      completed_at: s.completedAt,
    }));
}

function toRpcSettingsPayload(settings: VersionedPlayerSettings | null) {
  if (!settings) return null;
  return {
    selected_vehicle_color: settings.selectedVehicleColor,
    selected_vehicle_color_updated_at: settings.selectedVehicleColorUpdatedAt,
    preferred_map: settings.preferredMap,
    preferred_map_updated_at: settings.preferredMapUpdatedAt,
    camera_mode: settings.cameraMode,
    camera_mode_updated_at: settings.cameraModeUpdatedAt,
    settings: settings.settings,
    settings_updated_at: settings.settingsUpdatedAt,
  };
}

/**
 * Atomic guest-to-account migration orchestrator:
 *  1. Snapshots local sessions + settings as a recoverable backup before switching identity.
 *  2. Invokes the single-transaction PostgreSQL RPC `migrate_guest_progress`.
 *  3. Marks uploaded sessions synced & writes the local migration ledger only after server confirmation.
 *  4. On any error/disconnect, preserves all local guest records intact for safe retry.
 */
export async function migrateGuestToAccount(
  client: SupabaseClient,
  repo: ProgressRepository,
  userId: string,
): Promise<MigrationResult> {
  const identity = await repo.getOrCreateGuestIdentity();
  const existingLedger = await repo.getMigrationEntry(userId, identity.guestId);
  const allSessions = await repo.getAllSessions();
  const guestSessions = allSessions.filter((s) => s.userId === null || s.userId === userId);
  const localSettings = await repo.getSettings();

  if (!existingLedger && guestSessions.length > 0) {
    await repo.saveBackup({
      id: createUuid(),
      userId,
      guestId: identity.guestId,
      sessions: guestSessions,
      settings: localSettings,
      createdAt: new Date().toISOString(),
    });
  }

  const { data, error } = await client.rpc('migrate_guest_progress', {
    p_guest_id: identity.guestId,
    p_sessions: toRpcSessionPayload(guestSessions),
    p_settings: toRpcSettingsPayload(localSettings),
  });

  if (error) {
    throw new Error(error.message || 'Cloud migration failed. Local progress was kept safe.');
  }

  const payload = data as {
    already_migrated?: boolean;
    sessions_imported?: number;
    stats?: {
      total_distance_km?: number;
      best_drive_km?: number;
      total_sessions?: number;
    };
  };

  // Mark migrated local sessions as owned by this account & confirmed synced.
  const nowIso = new Date().toISOString();
  const updatedSessions = guestSessions.map((s) => ({
    ...s,
    userId,
    syncStatus: 'synced' as const,
    retryCount: 0,
    lastSyncError: null,
  }));
  if (updatedSessions.length > 0) {
    await repo.saveSessions(updatedSessions);
  }

  await repo.saveMigrationEntry({
    key: `${userId}:${identity.guestId}`,
    userId,
    guestId: identity.guestId,
    sessionsImported: Number(payload?.sessions_imported ?? 0),
    completedAt: nowIso,
  });

  return {
    alreadyMigrated: Boolean(payload?.already_migrated),
    sessionsImported: Number(payload?.sessions_imported ?? 0),
    stats: {
      totalDistanceKm: Number(payload?.stats?.total_distance_km ?? 0),
      bestDriveKm: Number(payload?.stats?.best_drive_km ?? 0),
      totalSessions: Number(payload?.stats?.total_sessions ?? 0),
    },
  };
}
