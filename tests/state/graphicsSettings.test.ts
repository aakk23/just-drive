import { describe, expect, it } from 'vitest';
import {
  GRAPHICS_PRESETS,
  SETTINGS_STORAGE_KEY,
  getNextGraphicsPreset,
  getNextTrafficDensity,
  loadUserSettings,
  saveUserSettings,
  type StorageLike,
} from '../../src/state/graphicsSettings.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('graphicsSettings presets & persistence', () => {
  it('cycles presets deterministically high -> balanced -> low -> high', () => {
    expect(getNextGraphicsPreset('high')).toBe('balanced');
    expect(getNextGraphicsPreset('balanced')).toBe('low');
    expect(getNextGraphicsPreset('low')).toBe('high');
  });

  it('orders shadow/mirror/rain budgets monotonically downward', () => {
    expect(GRAPHICS_PRESETS.high.maxPixelRatio).toBeGreaterThan(GRAPHICS_PRESETS.balanced.maxPixelRatio);
    expect(GRAPHICS_PRESETS.balanced.maxPixelRatio).toBeGreaterThan(GRAPHICS_PRESETS.low.maxPixelRatio);
    expect(GRAPHICS_PRESETS.high.shadowsEnabled).toBe(true);
    expect(GRAPHICS_PRESETS.low.shadowsEnabled).toBe(false);
    expect(GRAPHICS_PRESETS.low.mirrorsEnabled).toBe(false);
    expect(GRAPHICS_PRESETS.high.rainScale).toBeGreaterThan(GRAPHICS_PRESETS.low.rainScale);
  });

  it('saves, reloads, and sanitizes corrupt settings', () => {
    const store = createMemoryStorage();
    saveUserSettings(
      {
        graphicsPreset: 'low',
        fpsLimit: 30,
        tiltSteeringEnabled: true,
        scenery: 'mountain_pass',
        trafficDensity: 'heavy',
        playerCarColor: 'racing_yellow',
        touchSteeringStyle: 'slider',
      },
      store,
    );
    expect(loadUserSettings(store)).toEqual({
      graphicsPreset: 'low',
      fpsLimit: 30,
      tiltSteeringEnabled: true,
      scenery: 'mountain_pass',
      trafficDensity: 'heavy',
      playerCarColor: 'racing_yellow',
      touchSteeringStyle: 'slider',
    });

    expect(getNextTrafficDensity('off')).toBe('rare');
    expect(getNextTrafficDensity('rare')).toBe('moderate');
    expect(getNextTrafficDensity('moderate')).toBe('heavy');
    expect(getNextTrafficDensity('heavy')).toBe('off');

    store.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        graphicsPreset: 'ultra',
        fpsLimit: 999,
        scenery: 'mars',
        trafficDensity: 'insane',
        playerCarColor: 'ultraviolet',
        touchSteeringStyle: 'joystick',
      }),
    );
    expect(['high', 'balanced', 'low']).toContain(loadUserSettings(store).graphicsPreset);
    expect([30, 45, 60, 0]).toContain(loadUserSettings(store).fpsLimit);
    expect(loadUserSettings(store).scenery).toBe('forest');
    expect(loadUserSettings(store).trafficDensity).toBe('rare');
    expect(loadUserSettings(store).playerCarColor).toBe('guards_red');
    expect(loadUserSettings(store).touchSteeringStyle).toBe('wheel');

    store.setItem(SETTINGS_STORAGE_KEY, '{broken');
    expect(['high', 'balanced', 'low']).toContain(loadUserSettings(store).graphicsPreset);
    expect([30, 45, 60, 0]).toContain(loadUserSettings(store).fpsLimit);
    expect(loadUserSettings(store).trafficDensity).toBe('rare');
    expect(loadUserSettings(store).playerCarColor).toBe('guards_red');
    expect(loadUserSettings(store).touchSteeringStyle).toBe('wheel');
  });
});
