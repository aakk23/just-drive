import type { SupabaseClient, User } from '@supabase/supabase-js';
import type {
  CosmeticSlot,
  DriverTitleId,
  ProfileEmblemId,
} from '../progress/cosmeticRewards.ts';
import { isDriverTitleId, isProfileEmblemId } from '../progress/cosmeticRewards.ts';
import { validateNickname } from '../progress/nickname.ts';
import type { AuthUserSummary } from './authTypes.ts';

/**
 * Intentionally excludes OAuth real name / raw email from in-game `displayName` so
 * private account details are never shown publicly or during stats/gameplay screens.
 */
export function mapSupabaseUser(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email ?? null,
    displayName: null,
  };
}

/**
 * Ensures a row exists in `public.profiles` for the signed-in user without storing
 * their real Google/OAuth name or email prefix as their public nickname.
 */
export async function ensureUserProfile(
  client: SupabaseClient,
  user: AuthUserSummary,
  preferredNickname?: string | null,
): Promise<void> {
  const safeNick = preferredNickname ? validateNickname(preferredNickname) : null;
  await client.from('profiles').upsert(
    {
      id: user.id,
      display_name: safeNick?.valid ? safeNick.cleaned : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id', ignoreDuplicates: true },
  );
}

export interface RemoteProfileMeta {
  displayName: string | null;
  anonTag: string | null;
  showOnLeaderboard: boolean;
  equippedTitleId: DriverTitleId;
  equippedEmblemId: ProfileEmblemId;
}

/** Fetches nickname, random anon fallback tag, leaderboard opt-out & equipped flair. */
export async function fetchProfileMeta(
  client: SupabaseClient,
  userId: string,
): Promise<RemoteProfileMeta | null> {
  const { data, error } = await client
    .from('profiles')
    .select('display_name, anon_tag, show_on_leaderboard, equipped_title_id, equipped_emblem_id')
    .eq('id', userId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as {
    display_name?: string | null;
    anon_tag?: string | null;
    show_on_leaderboard?: boolean;
    equipped_title_id?: string | null;
    equipped_emblem_id?: string | null;
  };
  const check = row.display_name ? validateNickname(row.display_name) : null;
  return {
    displayName: check?.valid ? check.cleaned : null,
    anonTag: row.anon_tag ?? null,
    showOnLeaderboard: row.show_on_leaderboard ?? true,
    equippedTitleId: isDriverTitleId(row.equipped_title_id) ? row.equipped_title_id : 'none',
    equippedEmblemId: isProfileEmblemId(row.equipped_emblem_id) ? row.equipped_emblem_id : 'standard',
  };
}

/** Updates `profiles.show_on_leaderboard` opt-out preference. */
export async function updateLeaderboardVisibility(
  client: SupabaseClient,
  userId: string,
  visible: boolean,
): Promise<void> {
  const { error } = await client
    .from('profiles')
    .update({ show_on_leaderboard: visible, updated_at: new Date().toISOString() })
    .eq('id', userId);
  if (error) {
    throw new Error(error.message || 'Unable to update leaderboard visibility.');
  }
}

/** Equips a cosmetic reward through the validated `equip_cosmetic` Postgres RPC. */
export async function equipRemoteCosmetic(
  client: SupabaseClient,
  slot: CosmeticSlot,
  rewardId: string,
): Promise<void> {
  const { error } = await client.rpc('equip_cosmetic', {
    p_slot: slot,
    p_reward_id: rewardId,
  });
  if (error) {
    throw new Error(error.message || 'Unable to equip reward.');
  }
}

/** Fetches the player's custom nickname (`profiles.display_name`) from Supabase. */
export async function fetchRemoteNickname(
  client: SupabaseClient,
  userId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from('profiles')
    .select('display_name')
    .eq('id', userId)
    .maybeSingle();
  if (error || !data) return null;
  const raw = (data as { display_name?: string | null }).display_name;
  if (!raw) return null;
  const check = validateNickname(raw);
  return check.valid ? check.cleaned : null;
}

/** Updates the player's custom nickname in `public.profiles`. */
export async function updateRemoteNickname(
  client: SupabaseClient,
  userId: string,
  nickname: string,
): Promise<string> {
  const check = validateNickname(nickname);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid nickname.');
  }
  const { error } = await client.from('profiles').upsert(
    {
      id: userId,
      display_name: check.cleaned,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' },
  );
  if (error) {
    throw new Error(error.message || 'Unable to save nickname.');
  }
  return check.cleaned;
}

/** Sends a passwordless email OTP / magic link via Supabase Auth. */
export async function sendEmailOtp(client: SupabaseClient, email: string): Promise<void> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { error } = await client.auth.signInWithOtp({
    email: cleanEmail,
    options: {
      emailRedirectTo: redirectTo,
      shouldCreateUser: true,
    },
  });
  if (error) {
    throw new Error(error.message);
  }
}

/** Verifies the 6-digit passwordless email OTP code. */
export async function verifyEmailOtp(
  client: SupabaseClient,
  email: string,
  token: string,
): Promise<void> {
  const { error } = await client.auth.verifyOtp({
    email: email.trim(),
    token: token.trim(),
    type: 'email',
  });
  if (error) {
    throw new Error(error.message);
  }
}

/** Initiates Google OAuth 2.0 sign-in returning to the current origin. */
export async function signInWithGoogleOAuth(client: SupabaseClient): Promise<void> {
  const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
    },
  });
  if (error) {
    throw new Error(error.message);
  }
}

/** Permanently deletes the authenticated user via the server-side `delete-account` Edge Function. */
export async function deleteRemoteAccount(client: SupabaseClient): Promise<void> {
  const { data, error } = await client.functions.invoke('delete-account', {
    method: 'POST',
  });
  if (error) {
    throw new Error(error.message || 'Unable to delete account right now.');
  }
  const parsed = data as { deleted?: boolean; error?: string } | null;
  if (parsed?.error) {
    throw new Error(parsed.error);
  }
}
