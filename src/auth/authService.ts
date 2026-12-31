import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { AuthUserSummary } from './authTypes.ts';

export function mapSupabaseUser(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const rawName =
    typeof meta.full_name === 'string'
      ? meta.full_name
      : typeof meta.name === 'string'
        ? meta.name
        : null;
  return {
    id: user.id,
    email: user.email ?? null,
    displayName: rawName,
  };
}

/**
 * Ensures a row exists in `public.profiles` for the signed-in user.
 * Uses RLS-guarded upsert keyed by `auth.uid()` (no SECURITY DEFINER trigger required).
 */
export async function ensureUserProfile(
  client: SupabaseClient,
  user: AuthUserSummary,
): Promise<void> {
  await client.from('profiles').upsert(
    {
      id: user.id,
      display_name: user.displayName ?? user.email?.split('@')[0] ?? 'Driver',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id', ignoreDuplicates: true },
  );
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
