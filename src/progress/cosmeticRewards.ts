/**
 * Pure TypeScript cosmetic rewards catalogue & equip rules.
 * Grounded in existing rendering primitives: Porsche paint swatches, curated driver titles,
 * and CSS profile emblem flairs. Zero React or Rapier imports.
 */
import type { StorageLike } from '../state/driveRecords.ts';
import {
  DEFAULT_PLAYER_CAR_COLOR,
  PLAYER_CAR_COLOR_MAP,
  type PlayerCarColorId,
} from '../vehicle/vehicleColors.ts';

export type DriverTitleId =
  | 'none'
  | 'night_cruiser'
  | 'timberline'
  | 'summit_line'
  | 'two_horizons'
  | 'redline'
  | 'no_destination'
  | 'endless_horizon'
  | 'seen_in_fog'
  | 'moonwalker';

export type ProfileEmblemId =
  | 'standard'
  | 'bronze_ring'
  | 'alloy_ring'
  | 'amber_ring'
  | 'horizon_bar'
  | 'phantom_halo';

export type CosmeticSlot = 'paint' | 'title' | 'emblem';

export interface DriverTitleReward {
  id: DriverTitleId;
  label: string;
  requiredAchievementId?: string;
}

export interface ProfileEmblemReward {
  id: ProfileEmblemId;
  label: string;
  requiredAchievementIds?: readonly string[];
}

export interface EquippedCosmetics {
  titleId: DriverTitleId;
  emblemId: ProfileEmblemId;
}

export const COSMETICS_STORAGE_KEY = 'just-drive:cosmetics:v1';

export const DRIVER_TITLES: readonly DriverTitleReward[] = [
  { id: 'none', label: 'No Title' },
  { id: 'night_cruiser', label: 'Night Cruiser', requiredAchievementId: 'dist_total_10' },
  { id: 'timberline', label: 'Timberline', requiredAchievementId: 'map_forest_50' },
  { id: 'summit_line', label: 'Summit Line', requiredAchievementId: 'map_mountain_50' },
  { id: 'two_horizons', label: 'Two Horizons', requiredAchievementId: 'map_both_5' },
  { id: 'redline', label: 'Redline Whisper', requiredAchievementId: 'speed_160' },
  { id: 'no_destination', label: 'No Destination', requiredAchievementId: 'run_best_25' },
  { id: 'endless_horizon', label: 'Endless Horizon', requiredAchievementId: 'dist_total_500' },
  { id: 'seen_in_fog', label: 'Seen in the Fog', requiredAchievementId: 'hid_ghost_1' },
  { id: 'moonwalker', label: 'Moonwalker', requiredAchievementId: 'hid_reverse_2000' },
];

export const PROFILE_EMBLEMS: readonly ProfileEmblemReward[] = [
  { id: 'standard', label: 'Standard' },
  { id: 'bronze_ring', label: 'Bronze Ring', requiredAchievementIds: ['dist_first_drive'] },
  { id: 'alloy_ring', label: 'Alloy Ring', requiredAchievementIds: ['dist_total_50'] },
  { id: 'amber_ring', label: 'Amber Reflector', requiredAchievementIds: ['dist_total_100'] },
  {
    id: 'horizon_bar',
    label: 'Horizon Lightbar',
    requiredAchievementIds: ['dist_total_500', 'run_best_100'],
  },
  { id: 'phantom_halo', label: 'Phantom Halo', requiredAchievementIds: ['hid_ghost_3'] },
];

export const DRIVER_TITLE_MAP: Readonly<Record<DriverTitleId, DriverTitleReward>> =
  Object.fromEntries(DRIVER_TITLES.map((t) => [t.id, t])) as Record<DriverTitleId, DriverTitleReward>;

export const PROFILE_EMBLEM_MAP: Readonly<Record<ProfileEmblemId, ProfileEmblemReward>> =
  Object.fromEntries(PROFILE_EMBLEMS.map((e) => [e.id, e])) as Record<ProfileEmblemId, ProfileEmblemReward>;

export function isDriverTitleId(value: unknown): value is DriverTitleId {
  return typeof value === 'string' && value in DRIVER_TITLE_MAP;
}

export function isProfileEmblemId(value: unknown): value is ProfileEmblemId {
  return typeof value === 'string' && value in PROFILE_EMBLEM_MAP;
}

export function isPaintUnlocked(
  colorId: PlayerCarColorId,
  unlockedIds: ReadonlySet<string>,
): boolean {
  const req = PLAYER_CAR_COLOR_MAP[colorId]?.requiredAchievementId;
  return !req || unlockedIds.has(req);
}

export function isTitleUnlocked(
  titleId: DriverTitleId,
  unlockedIds: ReadonlySet<string>,
): boolean {
  const req = DRIVER_TITLE_MAP[titleId]?.requiredAchievementId;
  return !req || unlockedIds.has(req);
}

export function isEmblemUnlocked(
  emblemId: ProfileEmblemId,
  unlockedIds: ReadonlySet<string>,
): boolean {
  const reqs = PROFILE_EMBLEM_MAP[emblemId]?.requiredAchievementIds;
  if (!reqs || reqs.length === 0) return true;
  return reqs.some((id) => unlockedIds.has(id));
}

export function resolveSafePaintColor(
  colorId: PlayerCarColorId,
  unlockedIds: ReadonlySet<string>,
): PlayerCarColorId {
  return isPaintUnlocked(colorId, unlockedIds) ? colorId : DEFAULT_PLAYER_CAR_COLOR;
}

export function resolveSafeTitleId(
  titleId: DriverTitleId,
  unlockedIds: ReadonlySet<string>,
): DriverTitleId {
  return isTitleUnlocked(titleId, unlockedIds) ? titleId : 'none';
}

export function resolveSafeEmblemId(
  emblemId: ProfileEmblemId,
  unlockedIds: ReadonlySet<string>,
): ProfileEmblemId {
  return isEmblemUnlocked(emblemId, unlockedIds) ? emblemId : 'standard';
}

export function getTitleRewardForAchievement(achievementId: string): DriverTitleReward | null {
  return DRIVER_TITLES.find((t) => t.requiredAchievementId === achievementId) ?? null;
}

export function getEmblemsForAchievement(achievementId: string): ProfileEmblemReward[] {
  return PROFILE_EMBLEMS.filter((e) => e.requiredAchievementIds?.includes(achievementId));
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

export function loadEquippedCosmetics(
  storage: StorageLike | null = getDefaultStorage(),
): EquippedCosmetics {
  if (!storage) {
    return { titleId: 'none', emblemId: 'standard' };
  }
  try {
    const raw = storage.getItem(COSMETICS_STORAGE_KEY);
    if (!raw) return { titleId: 'none', emblemId: 'standard' };
    const parsed = JSON.parse(raw) as Partial<EquippedCosmetics>;
    return {
      titleId: isDriverTitleId(parsed.titleId) ? parsed.titleId : 'none',
      emblemId: isProfileEmblemId(parsed.emblemId) ? parsed.emblemId : 'standard',
    };
  } catch {
    return { titleId: 'none', emblemId: 'standard' };
  }
}

export function saveEquippedCosmetics(
  cosmetics: EquippedCosmetics,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(COSMETICS_STORAGE_KEY, JSON.stringify(cosmetics));
  } catch {
    // Ignore storage quota/permission errors.
  }
}
