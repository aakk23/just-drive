import type { CameraMode } from '../engine/CameraManager.ts';
import type { VersionedPlayerSettings } from '../progress/progressTypes.ts';
import {
  loadUserSettings,
  saveUserSettings,
  type UserSettings,
} from '../state/graphicsSettings.ts';

export function buildVersionedSettingsFromLocal(
  userSettings: UserSettings = loadUserSettings(),
  cameraMode: CameraMode = 'chase',
  nowIso: string = new Date().toISOString(),
): VersionedPlayerSettings {
  return {
    id: 'primary',
    selectedVehicleColor: userSettings.playerCarColor,
    selectedVehicleColorUpdatedAt: nowIso,
    preferredMap: userSettings.scenery,
    preferredMapUpdatedAt: nowIso,
    cameraMode,
    cameraModeUpdatedAt: nowIso,
    settings: {
      graphicsPreset: userSettings.graphicsPreset,
      trafficDensity: userSettings.trafficDensity,
      tiltSteeringEnabled: userSettings.tiltSteeringEnabled,
    },
    settingsUpdatedAt: nowIso,
    updatedAt: nowIso,
    syncStatus: 'pending',
  };
}

export function applyVersionedSettingsToLegacyStorage(
  versioned: VersionedPlayerSettings,
): void {
  const current = loadUserSettings();
  saveUserSettings({
    graphicsPreset: versioned.settings.graphicsPreset,
    fpsLimit: current.fpsLimit,
    trafficDensity: versioned.settings.trafficDensity,
    tiltSteeringEnabled: versioned.settings.tiltSteeringEnabled,
    scenery: versioned.preferredMap,
    playerCarColor: versioned.selectedVehicleColor,
    touchSteeringStyle: current.touchSteeringStyle,
  });
}

export function updateVersionedSettingField(
  current: VersionedPlayerSettings,
  patch: Partial<{
    selectedVehicleColor: VersionedPlayerSettings['selectedVehicleColor'];
    preferredMap: VersionedPlayerSettings['preferredMap'];
    cameraMode: CameraMode;
    settings: Partial<VersionedPlayerSettings['settings']>;
  }>,
  nowIso: string = new Date().toISOString(),
): VersionedPlayerSettings {
  const next: VersionedPlayerSettings = {
    ...current,
    updatedAt: nowIso,
    syncStatus: 'pending',
  };
  if (patch.selectedVehicleColor !== undefined) {
    next.selectedVehicleColor = patch.selectedVehicleColor;
    next.selectedVehicleColorUpdatedAt = nowIso;
  }
  if (patch.preferredMap !== undefined) {
    next.preferredMap = patch.preferredMap;
    next.preferredMapUpdatedAt = nowIso;
  }
  if (patch.cameraMode !== undefined) {
    next.cameraMode = patch.cameraMode;
    next.cameraModeUpdatedAt = nowIso;
  }
  if (patch.settings !== undefined) {
    next.settings = { ...current.settings, ...patch.settings };
    next.settingsUpdatedAt = nowIso;
  }
  return next;
}
