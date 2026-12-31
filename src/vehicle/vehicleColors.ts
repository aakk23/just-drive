export type TrafficCarColorId =
  | 'white'
  | 'silver'
  | 'black'
  | 'dark_grey'
  | 'dark_blue'
  | 'dark_red'
  | 'dark_green';

export interface TrafficCarColorSpec {
  id: TrafficCarColorId;
  label: string;
  hex: string;
  weight: number;
}

/**
 * Factory-style colour palette for ambient VW Golf traffic vehicles.
 * Slightly elevated night-time luminance on darker hues keeps them legible under moonlight
 * without appearing emissive or washed out.
 */
export const TRAFFIC_CAR_COLORS: readonly TrafficCarColorSpec[] = [
  { id: 'white', label: 'White', hex: '#d8dde3', weight: 0.2 },
  { id: 'silver', label: 'Silver Metallic', hex: '#a3adb8', weight: 0.2 },
  { id: 'black', label: 'Black', hex: '#1d2229', weight: 0.16 },
  { id: 'dark_grey', label: 'Dark Grey', hex: '#434b56', weight: 0.16 },
  { id: 'dark_blue', label: 'Dark Blue', hex: '#1f365c', weight: 0.12 },
  { id: 'dark_red', label: 'Dark Red', hex: '#6e2027', weight: 0.08 },
  { id: 'dark_green', label: 'Dark Green', hex: '#234232', weight: 0.08 },
];

export const TRAFFIC_CAR_COLOR_MAP: Record<TrafficCarColorId, TrafficCarColorSpec> =
  Object.fromEntries(TRAFFIC_CAR_COLORS.map((c) => [c.id, c])) as Record<
    TrafficCarColorId,
    TrafficCarColorSpec
  >;

export type PlayerCarColorId =
  | 'guards_red'
  | 'carrara_white'
  | 'jet_black'
  | 'gt_silver'
  | 'racing_yellow'
  | 'night_blue'
  | 'midnight_bronze'
  | 'arctic_frost'
  | 'horizon_crimson'
  | 'phantom_slate';

export interface PlayerCarColorSpec {
  id: PlayerCarColorId;
  label: string;
  /** Hex applied to exterior body paint pixels/material. */
  hex: string;
  /** Slightly boosted swatch preview hex for dark UI clarity. */
  swatchHex: string;
  /** When set, this prestige paint unlocks via the named achievement ID. */
  requiredAchievementId?: string;
}

export const DEFAULT_PLAYER_CAR_COLOR: PlayerCarColorId = 'guards_red';

export const PLAYER_CAR_COLORS: readonly PlayerCarColorSpec[] = [
  { id: 'guards_red', label: 'Guards Red', hex: '#bc0c08', swatchHex: '#c81d18' },
  { id: 'carrara_white', label: 'Carrara White', hex: '#e1e5ea', swatchHex: '#e8edf2' },
  { id: 'jet_black', label: 'Jet Black', hex: '#181c22', swatchHex: '#1b2028' },
  { id: 'gt_silver', label: 'GT Silver', hex: '#9ea7b2', swatchHex: '#a7b0bb' },
  { id: 'racing_yellow', label: 'Racing Yellow', hex: '#d8a80b', swatchHex: '#e3b518' },
  { id: 'night_blue', label: 'Night Blue', hex: '#1e3966', swatchHex: '#254a84' },
  {
    id: 'midnight_bronze',
    label: 'Midnight Bronze',
    hex: '#5a4132',
    swatchHex: '#735340',
    requiredAchievementId: 'dist_total_50',
  },
  {
    id: 'arctic_frost',
    label: 'Arctic Frost',
    hex: '#cdd6e0',
    swatchHex: '#dde6f0',
    requiredAchievementId: 'map_mountain_50',
  },
  {
    id: 'horizon_crimson',
    label: 'Horizon Crimson',
    hex: '#8f1118',
    swatchHex: '#b01820',
    requiredAchievementId: 'dist_total_100',
  },
  {
    id: 'phantom_slate',
    label: 'Phantom Slate',
    hex: '#2a2f3a',
    swatchHex: '#3c4558',
    requiredAchievementId: 'hid_ghost_1',
  },
];

export const PLAYER_CAR_COLOR_MAP: Record<PlayerCarColorId, PlayerCarColorSpec> =
  Object.fromEntries(PLAYER_CAR_COLORS.map((c) => [c.id, c])) as Record<
    PlayerCarColorId,
    PlayerCarColorSpec
  >;

export function isPlayerCarColorId(value: unknown): value is PlayerCarColorId {
  return (
    value === 'guards_red' ||
    value === 'carrara_white' ||
    value === 'jet_black' ||
    value === 'gt_silver' ||
    value === 'racing_yellow' ||
    value === 'night_blue' ||
    value === 'midnight_bronze' ||
    value === 'arctic_frost' ||
    value === 'horizon_crimson' ||
    value === 'phantom_slate'
  );
}

/**
 * Weighted random traffic colour selection that avoids repeating adjacent colours
 * whenever at least one non-excluded option remains.
 */
export function pickTrafficColor(
  rand: () => number,
  avoidIds?: ReadonlySet<TrafficCarColorId> | readonly TrafficCarColorId[],
): TrafficCarColorId {
  const avoidSet = avoidIds
    ? avoidIds instanceof Set
      ? avoidIds
      : new Set(avoidIds)
    : null;

  const filtered =
    avoidSet && avoidSet.size > 0
      ? TRAFFIC_CAR_COLORS.filter((c) => !avoidSet.has(c.id))
      : TRAFFIC_CAR_COLORS;
  const pool = filtered.length > 0 ? filtered : TRAFFIC_CAR_COLORS;

  let totalWeight = 0;
  for (const c of pool) {
    totalWeight += c.weight;
  }

  let cursor = Math.max(0, Math.min(0.999999, rand())) * totalWeight;
  for (const c of pool) {
    cursor -= c.weight;
    if (cursor <= 0) {
      return c.id;
    }
  }
  return pool[pool.length - 1]!.id;
}

/**
 * Exact body-paint material name matcher for the two VW Golf traffic GLBs.
 * Intentionally avoids substring matching so black plastic/carbon trim materials
 * (`vM_CarPaint_Trim_*`) are never recoloured.
 */
export function isExactTrafficPaintMaterialName(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return lower === 'vm_carpaint_max1' || lower === 'carpaint';
}

/**
 * Exact body-paint material name matcher for the player Porsche 718 Boxster T GLB.
 */
export function isExactPlayerPaintMaterialName(name: string): boolean {
  return name.trim() === 'CarPaint';
}

/**
 * Parses a `#rrggbb` hex string into integer RGB channels (0-255).
 */
export function hexToRgbBytes(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = Number.parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}
