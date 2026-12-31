import type {
  DriveSessionRecord,
  VersionedPlayerSettings,
} from '../progress/progressTypes.ts';

function parseEpoch(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Merges two sets of drive sessions strictly by unique session UUID so duplicate
 * uploads or cross-device pulls can never double-count distance.
 * Prefers the synced record when both copies share an ID (and keeps the higher eligible distance
 * if an in-progress local session grew since the last sync).
 */
export function mergeSessionsById(
  localSessions: readonly DriveSessionRecord[],
  remoteSessions: readonly DriveSessionRecord[],
): DriveSessionRecord[] {
  const byId = new Map<string, DriveSessionRecord>();

  for (const r of remoteSessions) {
    byId.set(r.id, r);
  }
  for (const l of localSessions) {
    const existing = byId.get(l.id);
    if (!existing) {
      byId.set(l.id, l);
      continue;
    }
    const useLocal =
      l.distanceKm > existing.distanceKm ||
      parseEpoch(l.completedAt) > parseEpoch(existing.completedAt);
    byId.set(l.id, useLocal ? l : existing);
  }

  return Array.from(byId.values()).sort(
    (a, b) => parseEpoch(b.completedAt) - parseEpoch(a.completedAt),
  );
}

/**
 * Field-level last-write-wins merge for player settings.
 * Prevents updating vehicle colour on mobile from overwriting scenery chosen on desktop.
 */
export function mergeVersionedSettings(
  local: VersionedPlayerSettings,
  remote: VersionedPlayerSettings,
): { merged: VersionedPlayerSettings; localWonAnyField: boolean } {
  let localWonAnyField = false;

  const pickField = <T>(
    localVal: T,
    localTs: string,
    remoteVal: T,
    remoteTs: string,
  ): { value: T; updatedAt: string } => {
    const lMs = parseEpoch(localTs);
    const rMs = parseEpoch(remoteTs);
    if (lMs > rMs) {
      localWonAnyField = true;
      return { value: localVal, updatedAt: localTs };
    }
    if (rMs > lMs) {
      return { value: remoteVal, updatedAt: remoteTs };
    }
    return { value: remoteVal, updatedAt: remoteTs };
  };

  const color = pickField(
    local.selectedVehicleColor,
    local.selectedVehicleColorUpdatedAt,
    remote.selectedVehicleColor,
    remote.selectedVehicleColorUpdatedAt,
  );
  const map = pickField(
    local.preferredMap,
    local.preferredMapUpdatedAt,
    remote.preferredMap,
    remote.preferredMapUpdatedAt,
  );
  const camera = pickField(
    local.cameraMode,
    local.cameraModeUpdatedAt,
    remote.cameraMode,
    remote.cameraModeUpdatedAt,
  );
  const extra = pickField(
    local.settings,
    local.settingsUpdatedAt,
    remote.settings,
    remote.settingsUpdatedAt,
  );

  const latestMs = Math.max(
    parseEpoch(color.updatedAt),
    parseEpoch(map.updatedAt),
    parseEpoch(camera.updatedAt),
    parseEpoch(extra.updatedAt),
  );

  return {
    merged: {
      id: 'primary',
      selectedVehicleColor: color.value,
      selectedVehicleColorUpdatedAt: color.updatedAt,
      preferredMap: map.value,
      preferredMapUpdatedAt: map.updatedAt,
      cameraMode: camera.value,
      cameraModeUpdatedAt: camera.updatedAt,
      settings: extra.value,
      settingsUpdatedAt: extra.updatedAt,
      updatedAt: new Date(latestMs || Date.now()).toISOString(),
      syncStatus: localWonAnyField ? 'pending' : 'synced',
    },
    localWonAnyField,
  };
}
