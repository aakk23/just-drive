import { DEFAULT_SCENERY, type SceneryId } from '../world/types.ts';

export type GraphicsPresetId = 'high' | 'balanced' | 'low';

export interface GraphicsPresetConfig {
  id: GraphicsPresetId;
  label: string;
  maxPixelRatio: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  mirrorsEnabled: boolean;
  mirrorWidth: number;
  mirrorHeight: number;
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
    rainScale: 0.4,
  },
};

export const SETTINGS_STORAGE_KEY = 'just-drive:settings:v1';

export interface UserSettings {
  graphicsPreset: GraphicsPresetId;
  tiltSteeringEnabled: boolean;
  scenery: SceneryId;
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
    return {
      graphicsPreset: preset,
      tiltSteeringEnabled: Boolean(parsed.tiltSteeringEnabled),
      scenery,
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
