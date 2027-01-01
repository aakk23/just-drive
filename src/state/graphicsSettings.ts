import {
  DEFAULT_PLAYER_CAR_COLOR,
  isPlayerCarColorId,
  type PlayerCarColorId,
} from '../vehicle/vehicleColors.ts';
import { DEFAULT_SCENERY, type SceneryId } from '../world/types.ts';

export type GraphicsPresetId = 'high' | 'balanced' | 'low';
export type TrafficDensityId = 'off' | 'rare' | 'moderate' | 'heavy';
export type TouchSteeringStyle = 'wheel' | 'wheel_drag' | 'slider';
export type FpsLimitId = 30 | 45 | 60 | 0; // 0 = Unlimited (display refresh rate)

export const FPS_LIMIT_ORDER: readonly FpsLimitId[] = [30, 45, 60, 0];

export const FPS_LIMIT_LABELS: Record<FpsLimitId, string> = {
  30: '30 FPS',
  45: '45 FPS',
  60: '60 FPS',
  0: 'Max',
};

export function isFpsLimitId(value: unknown): value is FpsLimitId {
  return value === 30 || value === 45 || value === 60 || value === 0;
}

export const TOUCH_STEERING_STYLE_ORDER: readonly TouchSteeringStyle[] = [
  'wheel',
  'wheel_drag',
  'slider',
];

export const TOUCH_STEERING_STYLES: Record<TouchSteeringStyle, { id: TouchSteeringStyle; label: string }> = {
  wheel: { id: 'wheel', label: 'Wheel' },
  wheel_drag: { id: 'wheel_drag', label: 'Drag' },
  slider: { id: 'slider', label: 'Slider' },
};

export interface TrafficDensityConfig {
  id: TrafficDensityId;
  label: string;
  maxVehicles: number;
  minSpawnGapS: number;
  maxSpawnGapS: number;
}

export const TRAFFIC_DENSITY_ORDER: readonly TrafficDensityId[] = [
  'off',
  'rare',
  'moderate',
  'heavy',
];

export const TRAFFIC_DENSITY_PRESETS: Record<TrafficDensityId, TrafficDensityConfig> = {
  off: { id: 'off', label: 'Off', maxVehicles: 0, minSpawnGapS: 9999, maxSpawnGapS: 9999 },
  rare: { id: 'rare', label: 'Rare', maxVehicles: 3, minSpawnGapS: 240, maxSpawnGapS: 480 },
  moderate: {
    id: 'moderate',
    label: 'Moderate',
    maxVehicles: 6,
    minSpawnGapS: 130,
    maxSpawnGapS: 240,
  },
  heavy: { id: 'heavy', label: 'Heavy', maxVehicles: 10, minSpawnGapS: 75, maxSpawnGapS: 140 },
};

export interface GraphicsPresetConfig {
  id: GraphicsPresetId;
  label: string;
  maxPixelRatio: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowRadius: number;
  shadowUpdateIntervalMs: number; // 0 = every frame
  mirrorsEnabled: boolean;
  mirrorWidth: number;
  mirrorHeight: number;
  mirrorFrameSkip: number; // Retained for compatibility; time-based interval takes precedence
  mirrorUpdateIntervalMs: number; // 0 = every frame
  segmentsAhead: number;
  segmentsBehind: number;
  rainScale: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const GRAPHICS_PRESET_ORDER: readonly GraphicsPresetId[] = ['high', 'balanced', 'low'];

export const GRAPHICS_PRESETS: Record<GraphicsPresetId, GraphicsPresetConfig> = {
  high: {
    id: 'high',
    label: 'High',
    maxPixelRatio: 2.0,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    shadowRadius: 4.5,
    shadowUpdateIntervalMs: 0,
    mirrorsEnabled: true,
    mirrorWidth: 512,
    mirrorHeight: 256,
    mirrorFrameSkip: 1,
    mirrorUpdateIntervalMs: 0,
    segmentsAhead: 9,
    segmentsBehind: 5,
    rainScale: 1.0,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    maxPixelRatio: 1.15,
    shadowsEnabled: true,
    shadowMapSize: 512,
    shadowRadius: 2.5,
    shadowUpdateIntervalMs: 66,
    mirrorsEnabled: true,
    mirrorWidth: 256,
    mirrorHeight: 128,
    mirrorFrameSkip: 2,
    mirrorUpdateIntervalMs: 55,
    segmentsAhead: 7,
    segmentsBehind: 3,
    rainScale: 0.65,
  },
  low: {
    id: 'low',
    label: 'Low',
    maxPixelRatio: 1.0,
    shadowsEnabled: false,
    shadowMapSize: 256,
    shadowRadius: 2.0,
    shadowUpdateIntervalMs: 0,
    mirrorsEnabled: false,
    mirrorWidth: 256,
    mirrorHeight: 128,
    mirrorFrameSkip: 2,
    mirrorUpdateIntervalMs: 0,
    segmentsAhead: 5,
    segmentsBehind: 3,
    rainScale: 0.4,
  },
};

export const SETTINGS_STORAGE_KEY = 'just-drive:settings:v1';

export interface UserSettings {
  graphicsPreset: GraphicsPresetId;
  fpsLimit: FpsLimitId;
  tiltSteeringEnabled: boolean;
  scenery: SceneryId;
  trafficDensity: TrafficDensityId;
  playerCarColor: PlayerCarColorId;
  touchSteeringStyle: TouchSteeringStyle;
}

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

export function isMobileHardwareProfile(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.innerWidth <= 900 || Boolean(window.matchMedia?.('(pointer: coarse)').matches))
  );
}

export function getDefaultGraphicsPreset(): GraphicsPresetId {
  if (isMobileHardwareProfile()) {
    return 'balanced';
  }
  return 'high';
}

export function getDefaultFpsLimit(): FpsLimitId {
  // Default to 60 FPS on mobile/Android to avoid runaway 90/120 Hz thermal throttling.
  return isMobileHardwareProfile() ? 60 : 0;
}

export function loadUserSettings(storage: StorageLike | null = getDefaultStorage()): UserSettings {
  const fallback: UserSettings = {
    graphicsPreset: getDefaultGraphicsPreset(),
    fpsLimit: getDefaultFpsLimit(),
    tiltSteeringEnabled: false,
    scenery: DEFAULT_SCENERY,
    trafficDensity: 'rare',
    playerCarColor: DEFAULT_PLAYER_CAR_COLOR,
    touchSteeringStyle: 'wheel',
  };
  if (!storage) {
    return fallback;
  }
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    const preset: GraphicsPresetId =
      parsed.graphicsPreset === 'high' ||
      parsed.graphicsPreset === 'balanced' ||
      parsed.graphicsPreset === 'low'
        ? parsed.graphicsPreset
        : fallback.graphicsPreset;
    const scenery: SceneryId =
      parsed.scenery === 'mountain_pass' ? 'mountain_pass' : 'forest';
    const trafficDensity: TrafficDensityId =
      parsed.trafficDensity === 'off' ||
      parsed.trafficDensity === 'rare' ||
      parsed.trafficDensity === 'moderate' ||
      parsed.trafficDensity === 'heavy'
        ? parsed.trafficDensity
        : 'rare';
    const playerCarColor: PlayerCarColorId = isPlayerCarColorId(parsed.playerCarColor)
      ? parsed.playerCarColor
      : DEFAULT_PLAYER_CAR_COLOR;
    const touchSteeringStyle: TouchSteeringStyle =
      parsed.touchSteeringStyle === 'wheel' ||
      parsed.touchSteeringStyle === 'wheel_drag' ||
      parsed.touchSteeringStyle === 'slider'
        ? parsed.touchSteeringStyle
        : 'wheel';
    const fpsLimit: FpsLimitId = isFpsLimitId(parsed.fpsLimit)
      ? parsed.fpsLimit
      : fallback.fpsLimit;
    return {
      graphicsPreset: preset,
      fpsLimit,
      tiltSteeringEnabled: Boolean(parsed.tiltSteeringEnabled),
      scenery,
      trafficDensity,
      playerCarColor,
      touchSteeringStyle,
    };
  } catch {
    return fallback;
  }
}

export function saveUserSettings(
  settings: UserSettings,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota/permission errors.
  }
}

export function getNextGraphicsPreset(current: GraphicsPresetId): GraphicsPresetId {
  const idx = GRAPHICS_PRESET_ORDER.indexOf(current);
  return GRAPHICS_PRESET_ORDER[(idx + 1) % GRAPHICS_PRESET_ORDER.length]!;
}

export function getNextTrafficDensity(current: TrafficDensityId): TrafficDensityId {
  const idx = TRAFFIC_DENSITY_ORDER.indexOf(current);
  return TRAFFIC_DENSITY_ORDER[(idx + 1) % TRAFFIC_DENSITY_ORDER.length]!;
}
