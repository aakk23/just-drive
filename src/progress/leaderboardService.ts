import { getSupabaseClient } from '../services/supabase.ts';
import type {
  LeaderboardBoardId,
  LeaderboardResponse,
  LeaderboardWindowId,
} from './leaderboardTypes.ts';

const CACHE_TTL_MS = 60_000;

interface CacheEntry {
  fetchedAt: number;
  data: LeaderboardResponse;
}

const cache = new Map<string, CacheEntry>();

export function clearLeaderboardCache(): void {
  cache.clear();
}

export async function fetchLeaderboard(
  board: LeaderboardBoardId,
  windowId: LeaderboardWindowId,
  opts?: { force?: boolean; limit?: number },
): Promise<LeaderboardResponse> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Rankings are unavailable in offline-only builds.');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Connect to the internet to view rankings.');
  }

  const key = `${board}:${windowId}`;
  const cached = cache.get(key);
  if (!opts?.force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  const { data, error } = await client.rpc('get_leaderboard', {
    p_board: board,
    p_window: windowId,
    p_limit: opts?.limit ?? 50,
  });

  if (error) {
    throw new Error(error.message || 'Unable to load rankings.');
  }

  const parsed = data as LeaderboardResponse;
  cache.set(key, { fetchedAt: Date.now(), data: parsed });
  return parsed;
}
