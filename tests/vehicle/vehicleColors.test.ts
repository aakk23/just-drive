import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAYER_CAR_COLOR,
  PLAYER_CAR_COLORS,
  TRAFFIC_CAR_COLORS,
  hexToRgbBytes,
  isExactPlayerPaintMaterialName,
  isExactTrafficPaintMaterialName,
  isPlayerCarColorId,
  pickTrafficColor,
  type TrafficCarColorId,
} from '../../src/vehicle/vehicleColors.ts';
import { createSeededRandom } from '../../src/world/RoadSpline.ts';

describe('vehicleColors palettes and material matchers', () => {
  it('defines all required traffic and player colours with valid hex values', () => {
    expect(TRAFFIC_CAR_COLORS.map((c) => c.id)).toEqual([
      'white',
      'silver',
      'black',
      'dark_grey',
      'dark_blue',
      'dark_red',
      'dark_green',
    ]);
    for (const c of TRAFFIC_CAR_COLORS) {
      expect(c.hex).toMatch(/^#[0-9a-f]{6}$/i);
      expect(c.weight).toBeGreaterThan(0);
    }

    expect(DEFAULT_PLAYER_CAR_COLOR).toBe('guards_red');
    expect(PLAYER_CAR_COLORS.map((c) => c.id)).toEqual([
      'guards_red',
      'carrara_white',
      'jet_black',
      'gt_silver',
      'racing_yellow',
      'night_blue',
      'midnight_bronze',
      'arctic_frost',
      'horizon_crimson',
      'phantom_slate',
    ]);
    for (const c of PLAYER_CAR_COLORS) {
      expect(c.hex).toMatch(/^#[0-9a-f]{6}$/i);
      expect(c.swatchHex).toMatch(/^#[0-9a-f]{6}$/i);
      expect(isPlayerCarColorId(c.id)).toBe(true);
    }
    expect(isPlayerCarColorId('neon_pink')).toBe(false);
    expect(isPlayerCarColorId(undefined)).toBe(false);
  });

  it('matches ONLY exact exterior body paint materials on VW Golf and Porsche GLBs', () => {
    // Valid exterior paint materials
    expect(isExactTrafficPaintMaterialName('vM_CarPaint_Max1')).toBe(true);
    expect(isExactTrafficPaintMaterialName('carPaint')).toBe(true);
    expect(isExactPlayerPaintMaterialName('CarPaint')).toBe(true);

    // Must NEVER match trim, glass, lights, wheels, interior, or soft-top roof
    const excludedTraffic = [
      'vM_CarPaint_Trim_CarbonA_Max1',
      'vM_CarPaint_Trim_PlasticRoughBlack_Max1',
      'vM_CarPaint_Trim_PlasticSmoothBlack_Max1',
      'vM_Glass_WindowFront_Low1',
      'vM_LightGlassNormal_OuterRed_Low1',
      'vM_Interior_Max1',
      'vM_Rim_Main_Max1',
      'tire',
      'glass',
      'Lights',
      'interior',
      'grille',
    ];
    for (const name of excludedTraffic) {
      expect(isExactTrafficPaintMaterialName(name)).toBe(false);
    }

    const excludedPlayer = [
      'roof',
      'Light',
      'dummy_material_13',
      'dummy_material_1_028',
      'INT_lether',
      'INT_Plastic',
      'mirror',
      'display',
      'tire',
      'rims',
      'breaks',
      'carPaint',
    ];
    for (const name of excludedPlayer) {
      expect(isExactPlayerPaintMaterialName(name)).toBe(false);
    }
  });

  it('performs weighted random selection and avoids adjacent excluded colours', () => {
    const rand = createSeededRandom(4242);
    const counts = new Map<TrafficCarColorId, number>();
    for (let i = 0; i < 2000; i += 1) {
      const id = pickTrafficColor(rand);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    expect(counts.size).toBe(TRAFFIC_CAR_COLORS.length);
    // White/silver (weight 0.20 each) should be notably more common than dark red/green (0.08 each).
    expect((counts.get('white') ?? 0) + (counts.get('silver') ?? 0)).toBeGreaterThan(
      (counts.get('dark_red') ?? 0) + (counts.get('dark_green') ?? 0),
    );

    const avoid = new Set<TrafficCarColorId>(['white', 'silver', 'black']);
    for (let i = 0; i < 200; i += 1) {
      expect(avoid.has(pickTrafficColor(rand, avoid))).toBe(false);
    }

    // Fallback when every colour is excluded still returns a valid colour.
    const allIds = TRAFFIC_CAR_COLORS.map((c) => c.id);
    const fallback = pickTrafficColor(rand, allIds);
    expect(allIds).toContain(fallback);
  });

  it('converts #rrggbb hex strings cleanly to RGB bytes', () => {
    expect(hexToRgbBytes('#ffffff')).toEqual([255, 255, 255]);
    expect(hexToRgbBytes('#181c22')).toEqual([24, 28, 34]);
    expect(hexToRgbBytes('#d8a80b')).toEqual([216, 168, 11]);
  });
});
