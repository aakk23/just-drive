export const MAX_SYNC_RETRIES = 5;
export const BASE_RETRY_DELAY_MS = 2000;
export const MAX_RETRY_DELAY_MS = 60_000;

/**
 * Bounded exponential backoff with modest cap so failed uploads never spin or spam Supabase.
 */
export function computeBackoffMs(retryCount: number): number {
  const safe = Math.max(0, Math.floor(retryCount));
  return Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * Math.pow(2, safe));
}

export function shouldRetrySync(retryCount: number): boolean {
  return retryCount < MAX_SYNC_RETRIES;
}
