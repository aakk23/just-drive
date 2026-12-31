/**
 * Pure TypeScript Phase 1 catalog of standard achievements & hidden awards.
 * Zero React, Rapier, or simulation dependencies.
 */

export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'midnight';

export type AchievementCategory =
  | 'distance'
  | 'endurance'
  | 'exploration'
  | 'consistency'
  | 'velocity'
  | 'secret';

export type AchievementVisibility = 'visible' | 'hinted_secret' | 'true_secret';

/**
 * Explicit trust provenance for each unlock:
 * - `local_only`: earned in guest mode on this device (IndexedDB).
 * - `session_derived`: recomputed in Postgres from `drive_sessions` rows.
 * - `metric_reported`: recomputed in Postgres from client-reported `player_metrics`.
 */
export type AchievementTrustSource = 'local_only' | 'session_derived' | 'metric_reported';

export type CloudTrustSource = Exclude<AchievementTrustSource, 'local_only'>;

export type AchievementMetricKind =
  | 'total_distance_km'
  | 'best_drive_km'
  | 'forest_distance_km'
  | 'mountain_pass_distance_km'
  | 'both_maps_min_km'
  | 'eligible_sessions'
  | 'top_speed_kmh'
  | 'ghost_encounters'
  | 'reverse_distance_m'
  | 'rail_crashes'
  | 'car_crashes'
  | 'total_crashes';

export interface AchievementDefinition {
  id: string;
  category: AchievementCategory;
  title: string;
  description: string;
  hint?: string;
  visibility: AchievementVisibility;
  isHidden: boolean;
  tier: AchievementTier;
  cloudTrustSource: CloudTrustSource;
  metric: AchievementMetricKind;
  target: number;
  unit: string;
}

export interface AchievementEvaluationInput {
  totalDistanceKm: number;
  bestDriveKm: number;
  forestDistanceKm: number;
  mountainPassDistanceKm: number;
  eligibleSessions: number;
  topSpeedKmh: number;
  ghostEncounters: number;
  reverseDistanceMeters: number;
  railCrashes: number;
  carCrashes: number;
}

export interface UnlockedAchievementRecord {
  id: string; // Mirrors achievementId for IndexedDB keyPath compatibility
  achievementId: string;
  tier: AchievementTier;
  isHidden: boolean;
  trustSource: AchievementTrustSource;
  unlockedAt: string; // ISO-8601 UTC
}

export const TIER_ORDER: readonly AchievementTier[] = ['bronze', 'silver', 'gold', 'midnight'];

export const TIER_COLORS: Record<AchievementTier, string> = {
  bronze: '#c98a5b',
  silver: '#b8c4d4',
  gold: '#f0b44c',
  midnight: '#ff3126',
};

export const ACHIEVEMENT_CATALOG: readonly AchievementDefinition[] = [
  // ---- Standard Achievements (18) ----
  {
    id: 'dist_first_drive',
    category: 'distance',
    title: 'First Mile',
    description: 'Complete 1 km on the night road.',
    visibility: 'visible',
    isHidden: false,
    tier: 'bronze',
    cloudTrustSource: 'session_derived',
    metric: 'total_distance_km',
    target: 1,
    unit: 'km',
  },
  {
    id: 'dist_total_10',
    category: 'distance',
    title: 'Night Cruiser',
    description: 'Drive 10 km total.',
    visibility: 'visible',
    isHidden: false,
    tier: 'bronze',
    cloudTrustSource: 'session_derived',
    metric: 'total_distance_km',
    target: 10,
    unit: 'km',
  },
  {
    id: 'dist_total_50',
    category: 'distance',
    title: 'Midnight Regular',
    description: 'Drive 50 km total.',
    visibility: 'visible',
    isHidden: false,
    tier: 'silver',
    cloudTrustSource: 'session_derived',
    metric: 'total_distance_km',
    target: 50,
    unit: 'km',
  },
  {
    id: 'dist_total_100',
    category: 'distance',
    title: 'Century Club',
    description: 'Drive 100 km total.',
    visibility: 'visible',
    isHidden: false,
    tier: 'gold',
    cloudTrustSource: 'session_derived',
    metric: 'total_distance_km',
    target: 100,
    unit: 'km',
  },
  {
    id: 'dist_total_500',
    category: 'distance',
    title: 'Endless Horizon',
    description: 'Drive 500 km total.',
    visibility: 'visible',
    isHidden: false,
    tier: 'midnight',
    cloudTrustSource: 'session_derived',
    metric: 'total_distance_km',
    target: 500,
    unit: 'km',
  },
  {
    id: 'run_best_5',
    category: 'endurance',
    title: 'Long Stretch',
    description: 'Cover 5 km in one drive.',
    visibility: 'visible',
    isHidden: false,
    tier: 'bronze',
    cloudTrustSource: 'session_derived',
    metric: 'best_drive_km',
    target: 5,
    unit: 'km',
  },
  {
    id: 'run_best_25',
    category: 'endurance',
    title: 'No Destination',
    description: 'Cover 25 km in one drive.',
    visibility: 'visible',
    isHidden: false,
    tier: 'silver',
    cloudTrustSource: 'session_derived',
    metric: 'best_drive_km',
    target: 25,
    unit: 'km',
  },
  {
    id: 'run_best_50',
    category: 'endurance',
    title: 'Dawn Approaching',
    description: 'Cover 50 km in one drive.',
    visibility: 'visible',
    isHidden: false,
    tier: 'gold',
    cloudTrustSource: 'session_derived',
    metric: 'best_drive_km',
    target: 50,
    unit: 'km',
  },
  {
    id: 'run_best_100',
    category: 'endurance',
    title: 'Lost in the Night',
    description: 'Cover 100 km in one drive.',
    visibility: 'visible',
    isHidden: false,
    tier: 'midnight',
    cloudTrustSource: 'session_derived',
    metric: 'best_drive_km',
    target: 100,
    unit: 'km',
  },
  {
    id: 'map_forest_10',
    category: 'exploration',
    title: 'Pine Runner',
    description: 'Drive 10 km on Forest Highway.',
    visibility: 'visible',
    isHidden: false,
    tier: 'bronze',
    cloudTrustSource: 'session_derived',
    metric: 'forest_distance_km',
    target: 10,
    unit: 'km',
  },
  {
    id: 'map_forest_50',
    category: 'exploration',
    title: 'Timberline',
    description: 'Drive 50 km on Forest Highway.',
    visibility: 'visible',
    isHidden: false,
    tier: 'silver',
    cloudTrustSource: 'session_derived',
    metric: 'forest_distance_km',
    target: 50,
    unit: 'km',
  },
  {
    id: 'map_mountain_10',
    category: 'exploration',
    title: 'Switchback',
    description: 'Drive 10 km on Mountain Pass.',
    visibility: 'visible',
    isHidden: false,
    tier: 'bronze',
    cloudTrustSource: 'session_derived',
    metric: 'mountain_pass_distance_km',
    target: 10,
    unit: 'km',
  },
  {
    id: 'map_mountain_50',
    category: 'exploration',
    title: 'Summit Line',
    description: 'Drive 50 km on Mountain Pass.',
    visibility: 'visible',
    isHidden: false,
    tier: 'silver',
    cloudTrustSource: 'session_derived',
    metric: 'mountain_pass_distance_km',
    target: 50,
    unit: 'km',
  },
  {
    id: 'map_both_5',
    category: 'exploration',
    title: 'Two Horizons',
    description: 'Drive at least 5 km on both maps.',
    visibility: 'visible',
    isHidden: false,
    tier: 'silver',
    cloudTrustSource: 'session_derived',
    metric: 'both_maps_min_km',
    target: 5,
    unit: 'km',
  },
  {
    id: 'sessions_5',
    category: 'consistency',
    title: 'Keys Ready',
    description: 'Log 5 drives of at least 100 m.',
    visibility: 'visible',
    isHidden: false,
    tier: 'bronze',
    cloudTrustSource: 'session_derived',
    metric: 'eligible_sessions',
    target: 5,
    unit: 'drives',
  },
  {
    id: 'sessions_25',
    category: 'consistency',
    title: 'Insomniac',
    description: 'Log 25 drives of at least 100 m.',
    visibility: 'visible',
    isHidden: false,
    tier: 'gold',
    cloudTrustSource: 'session_derived',
    metric: 'eligible_sessions',
    target: 25,
    unit: 'drives',
  },
  {
    id: 'speed_120',
    category: 'velocity',
    title: 'Highway Pace',
    description: 'Reach 120 km/h.',
    visibility: 'visible',
    isHidden: false,
    tier: 'bronze',
    cloudTrustSource: 'metric_reported',
    metric: 'top_speed_kmh',
    target: 120,
    unit: 'km/h',
  },
  {
    id: 'speed_160',
    category: 'velocity',
    title: 'Redline Whisper',
    description: 'Reach 160 km/h using Boost.',
    visibility: 'visible',
    isHidden: false,
    tier: 'silver',
    cloudTrustSource: 'metric_reported',
    metric: 'top_speed_kmh',
    target: 160,
    unit: 'km/h',
  },

  // ---- Hidden Awards (8) ----
  {
    id: 'hid_ghost_1',
    category: 'secret',
    title: 'She Saw You',
    description: 'You drove too far the wrong way… and met what waits in the fog.',
    visibility: 'true_secret',
    isHidden: true,
    tier: 'midnight',
    cloudTrustSource: 'metric_reported',
    metric: 'ghost_encounters',
    target: 1,
    unit: 'encounters',
  },
  {
    id: 'hid_ghost_3',
    category: 'secret',
    title: 'Repeat Visitor',
    description: 'Three times you turned around into the dark. Why?',
    visibility: 'true_secret',
    isHidden: true,
    tier: 'midnight',
    cloudTrustSource: 'metric_reported',
    metric: 'ghost_encounters',
    target: 3,
    unit: 'encounters',
  },
  {
    id: 'hid_reverse_500',
    category: 'secret',
    title: 'Rearview Explorer',
    hint: 'Not every road is meant to be faced forward.',
    description: 'Drove 500 m in reverse.',
    visibility: 'hinted_secret',
    isHidden: true,
    tier: 'bronze',
    cloudTrustSource: 'metric_reported',
    metric: 'reverse_distance_m',
    target: 500,
    unit: 'm',
  },
  {
    id: 'hid_reverse_2000',
    category: 'secret',
    title: 'Moonwalk',
    description: 'Drove 2 km in reverse.',
    visibility: 'true_secret',
    isHidden: true,
    tier: 'gold',
    cloudTrustSource: 'metric_reported',
    metric: 'reverse_distance_m',
    target: 2000,
    unit: 'm',
  },
  {
    id: 'hid_top_183',
    category: 'secret',
    title: 'Limiter Kiss',
    hint: 'Push the boost until there is nothing left to give.',
    description: 'Reached 183+ km/h on Boost.',
    visibility: 'hinted_secret',
    isHidden: true,
    tier: 'gold',
    cloudTrustSource: 'metric_reported',
    metric: 'top_speed_kmh',
    target: 183,
    unit: 'km/h',
  },
  {
    id: 'hid_rail_10',
    category: 'secret',
    title: 'Spark Collector',
    hint: 'The steel guardrails know your paint well.',
    description: 'Crashed into guardrails 10 times.',
    visibility: 'hinted_secret',
    isHidden: true,
    tier: 'bronze',
    cloudTrustSource: 'metric_reported',
    metric: 'rail_crashes',
    target: 10,
    unit: 'crashes',
  },
  {
    id: 'hid_car_5',
    category: 'secret',
    title: 'Trading Paint',
    hint: "Midnight traffic isn't always forgiving.",
    description: 'Collided with 5 traffic vehicles.',
    visibility: 'hinted_secret',
    isHidden: true,
    tier: 'bronze',
    cloudTrustSource: 'metric_reported',
    metric: 'car_crashes',
    target: 5,
    unit: 'crashes',
  },
  {
    id: 'hid_chaos_25',
    category: 'secret',
    title: 'Wrecking Crew',
    description: '25+ combined crashes with traffic and guardrails.',
    visibility: 'true_secret',
    isHidden: true,
    tier: 'silver',
    cloudTrustSource: 'metric_reported',
    metric: 'total_crashes',
    target: 25,
    unit: 'crashes',
  },
];

export const ACHIEVEMENT_MAP: Readonly<Record<string, AchievementDefinition>> =
  Object.fromEntries(ACHIEVEMENT_CATALOG.map((a) => [a.id, a]));

export const STANDARD_ACHIEVEMENT_COUNT = ACHIEVEMENT_CATALOG.filter((a) => !a.isHidden).length;
export const HIDDEN_ACHIEVEMENT_COUNT = ACHIEVEMENT_CATALOG.filter((a) => a.isHidden).length;
