import type { SupabaseClient, User } from '@supabase/supabase-js';
import type {
  CosmeticSlot,
  DriverTitleId,
  ProfileEmblemId,
} from '../progress/cosmeticRewards.ts';
import { isDriverTitleId, isProfileEmblemId } from '../progress/cosmeticRewards.ts';
import { validateNickname } from '../progress/nickname.ts';
import {
  isNativePlatform,
  OAUTH_CALLBACK_URL,
  openAuthCustomTab,
} from '../platform/nativeBridge.ts';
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
 * their real Google/OAuth name, email prefix, or a potentially taken local guest nickname.
 * Nickname selection happens explicitly in `completeProfileOnboarding()`.
 */
export async function ensureUserProfile(
  client: SupabaseClient,
  user: AuthUserSummary,
  _preferredNickname?: string | null,
): Promise<void> {
  void _preferredNickname;
  await client.from('profiles').upsert(
    {
      id: user.id,
      display_name: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id', ignoreDuplicates: true },
  );
}

function mapNicknameError(error: { code?: string; message?: string }, fallback: string): string {
  const msg = error.message ?? '';
  if (
    error.code === '23505' ||
    /idx_profiles_display_name_unique|already taken|duplicate key/i.test(msg)
  ) {
    return 'That nickname is already taken. Please choose another one.';
  }
  return msg || fallback;
}

export interface RemoteProfileMeta {
  displayName: string | null;
  anonTag: string | null;
  showOnLeaderboard: boolean;
  equippedTitleId: DriverTitleId;
  equippedEmblemId: ProfileEmblemId;
  consentAcceptedAt: string | null;
  consentVersion: string | null;
  onboardingCompletedAt: string | null;
}

/** Fetches nickname, random anon fallback tag, visibility, flair & onboarding/consent state. */
export async function fetchProfileMeta(
  client: SupabaseClient,
  userId: string,
): Promise<RemoteProfileMeta | null> {
  const { data, error } = await client
    .from('profiles')
    .select(
      'display_name, anon_tag, show_on_leaderboard, equipped_title_id, equipped_emblem_id, consent_accepted_at, consent_version, onboarding_completed_at',
    )
    .eq('id', userId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as {
    display_name?: string | null;
    anon_tag?: string | null;
    show_on_leaderboard?: boolean;
    equipped_title_id?: string | null;
    equipped_emblem_id?: string | null;
    consent_accepted_at?: string | null;
    consent_version?: string | null;
    onboarding_completed_at?: string | null;
  };
  const check = row.display_name ? validateNickname(row.display_name) : null;
  return {
    displayName: check?.valid ? check.cleaned : null,
    anonTag: row.anon_tag ?? null,
    showOnLeaderboard: row.show_on_leaderboard ?? false,
    equippedTitleId: isDriverTitleId(row.equipped_title_id) ? row.equipped_title_id : 'none',
    equippedEmblemId: isProfileEmblemId(row.equipped_emblem_id) ? row.equipped_emblem_id : 'standard',
    consentAcceptedAt: row.consent_accepted_at ?? null,
    consentVersion: row.consent_version ?? null,
    onboardingCompletedAt: row.onboarding_completed_at ?? null,
  };
}

/**
 * Completes mandatory onboarding (nickname, explicit Public/Private choice, consent)
 * atomically through `public.complete_profile_onboarding`.
 */
export async function completeProfileOnboarding(
  client: SupabaseClient,
  params: { nickname: string; isPublic: boolean; consentVersion?: string },
): Promise<{
  displayName: string;
  anonTag: string | null;
  showOnLeaderboard: boolean;
  consentVersion: string;
  consentAcceptedAt: string;
  onboardingCompletedAt: string;
}> {
  const check = validateNickname(params.nickname);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid nickname.');
  }
  const { data, error } = await client.rpc('complete_profile_onboarding', {
    p_display_name: check.cleaned,
    p_is_public: params.isPublic,
    p_consent_version: params.consentVersion ?? 'v1',
  });
  if (error) {
    throw new Error(mapNicknameError(error, 'Unable to complete profile setup.'));
  }
  const row = data as {
    display_name: string;
    anon_tag: string | null;
    show_on_leaderboard: boolean;
    consent_version: string;
    consent_accepted_at: string;
    onboarding_completed_at: string;
  };
  return {
    displayName: row.display_name,
    anonTag: row.anon_tag ?? null,
    showOnLeaderboard: Boolean(row.show_on_leaderboard),
    consentVersion: row.consent_version,
    consentAcceptedAt: row.consent_accepted_at,
    onboardingCompletedAt: row.onboarding_completed_at,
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

/** Checks whether a nickname is available via the authenticated-only `is_nickname_available` RPC. */
export async function checkNicknameAvailability(
  client: SupabaseClient,
  nickname: string,
): Promise<boolean> {
  const check = validateNickname(nickname);
  if (!check.valid) {
    return false;
  }
  const { data, error } = await client.rpc('is_nickname_available', {
    p_nickname: check.cleaned,
  });
  if (error) {
    // Do not block the user falsely on transient network errors — DB unique index remains authoritative.
    return true;
  }
  return Boolean(data);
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
    throw new Error(mapNicknameError(error, 'Unable to save nickname.'));
  }
  return check.cleaned;
}

/** Sends a passwordless email OTP / magic link via Supabase Auth. */
export async function sendEmailOtp(
  client: SupabaseClient,
  email: string,
  opts?: { shouldCreateUser?: boolean },
): Promise<void> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid email address.');
  }
  const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { error } = await client.auth.signInWithOtp({
    email: cleanEmail,
    options: {
      emailRedirectTo: redirectTo,
      shouldCreateUser: opts?.shouldCreateUser ?? true,
    },
  });
  if (error) {
    if (opts?.shouldCreateUser === false && /signups not allowed/i.test(error.message)) {
      throw new Error('No account found for this email. Use Create Account instead.');
    }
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

/**
 * Initiates Google OAuth 2.0 sign-in.
 * - On web/PWA: redirects the browser back to the current origin.
 * - On native Android/iOS (Capacitor): opens Chrome Custom Tab / SFSafariViewController
 *   returning via deep link `com.justdrive.app://auth/callback`.
 */
export async function signInWithGoogleOAuth(client: SupabaseClient): Promise<void> {
  if (isNativePlatform()) {
    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: OAUTH_CALLBACK_URL,
        skipBrowserRedirect: true,
      },
    });
    if (error) {
      throw new Error(error.message);
    }
    if (!data?.url) {
      throw new Error('Could not start Google Sign-In.');
    }
    await openAuthCustomTab(data.url);
    return;
  }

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

export interface OAuthCallbackOutcome {
  handled: boolean;
  error: string | null;
}

/**
 * Handles a native deep-link OAuth callback (`com.justdrive.app://auth/callback?...`).
 * Supports PKCE `?code=...`, implicit `#access_token=...`, and provider error/cancel responses.
 */
export async function handleOAuthCallbackUrl(
  client: SupabaseClient,
  rawUrl: string,
): Promise<OAuthCallbackOutcome> {
  if (!rawUrl.startsWith(`${OAUTH_CALLBACK_URL}`)) {
    return { handled: false, error: null };
  }
  try {
    const parsed = new URL(rawUrl);
    const hashParams = new URLSearchParams(parsed.hash.startsWith('#') ? parsed.hash.slice(1) : '');
    const errDesc =
      parsed.searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      parsed.searchParams.get('error') ||
      hashParams.get('error');
    if (errDesc) {
      return { handled: true, error: decodeURIComponent(errDesc) };
    }

    const code = parsed.searchParams.get('code');
    if (code) {
      const { error } = await client.auth.exchangeCodeForSession(code);
      return { handled: true, error: error ? error.message : null };
    }

    const accessToken = hashParams.get('access_token');
    const refreshToken = hashParams.get('refresh_token');
    if (accessToken && refreshToken) {
      const { error } = await client.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      return { handled: true, error: error ? error.message : null };
    }

    return { handled: true, error: null };
  } catch (err) {
    return {
      handled: true,
      error: err instanceof Error ? err.message : 'Unable to complete sign-in.',
    };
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
