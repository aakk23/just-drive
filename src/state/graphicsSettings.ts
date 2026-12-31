import {
  DEFAULT_PLAYER_CAR_COLOR,
  isPlayerCarColorId,
  type PlayerCarColorId,
} from '../vehicle/vehicleColors.ts';
import { DEFAULT_SCENERY, type SceneryId } from '../world/types.ts';

export type GraphicsPresetId = 'high' | 'balanced' | 'low';
export type TrafficDensityId = 'off' | 'rare' | 'moderate' | 'heavy';
export type TouchSteeringStyle = 'wheel' | 'wheel_drag' | 'slider';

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
  mirrorsEnabled: boolean;
  mirrorWidth: number;
  mirrorHeight: number;
  mirrorFrameSkip: number; // 1 = every frame, 2 = 30 Hz half-rate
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
    mirrorsEnabled: true,
    mirrorWidth: 512,
    mirrorHeight: 256,
    mirrorFrameSkip: 1,
    segmentsAhead: 9,
    segmentsBehind: 5,
    rainScale: 1.0,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    maxPixelRatio: 1.5,
    shadowsEnabled: true,
    shadowMapSize: 512,
    mirrorsEnabled: true,
    mirrorWidth: 320,
    mirrorHeight: 160,
    mirrorFrameSkip: 2,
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
    mirrorsEnabled: false,
    mirrorWidth: 256,
    mirrorHeight: 128,
    mirrorFrameSkip: 2,
    segmentsAhead: 5,
    segmentsBehind: 3,
    rainScale: 0.4,
  },
};

export const SETTINGS_STORAGE_KEY = 'just-drive:settings:v1';

export interface UserSettings {
  graphicsPreset: GraphicsPresetId;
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

export function getDefaultGraphicsPreset(): GraphicsPresetId {
  if (typeof window !== 'undefined' && (window.innerWidth <= 900 || window.matchMedia?.('(pointer: coarse)').matches)) {
    return 'balanced';
  }
  return 'high';
}

export function loadUserSettings(storage: StorageLike | null = getDefaultStorage()): UserSettings {
  const fallback: UserSettings = {
    graphicsPreset: getDefaultGraphicsPreset(),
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
    return {
      graphicsPreset: preset,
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
