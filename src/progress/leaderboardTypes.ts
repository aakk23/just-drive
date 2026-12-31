export type LeaderboardBoardId =
  | 'total_distance'
  | 'best_drive'
  | 'forest_distance'
  | 'mountain_pass_distance';

export type LeaderboardWindowId = 'all' | '30d';

export interface LeaderboardEntry {
  rank: number;
  display_name: string;
  title_id: string;
  emblem_id: string;
  car_color: string;
  is_you: boolean;
  value_km: number;
}

export interface LeaderboardResponse {
  board: LeaderboardBoardId;
  window: LeaderboardWindowId;
  disclaimer: string;
  updated_at: string;
  entries: LeaderboardEntry[];
  my_entry: LeaderboardEntry | null;
  total_ranked: number;
}

export const LEADERBOARD_BOARDS: readonly { id: LeaderboardBoardId; label: string }[] = [
  { id: 'total_distance', label: 'Total' },
  { id: 'best_drive', label: 'Best' },
  { id: 'forest_distance', label: 'Forest' },
  { id: 'mountain_pass_distance', label: 'Mountain' },
];
