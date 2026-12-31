import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { handleOAuthCallbackUrl } from '../../src/auth/authService.ts';

function mockClient(overrides?: {
  exchangeError?: string | null;
  sessionError?: string | null;
}): SupabaseClient {
  return {
    auth: {
      exchangeCodeForSession: vi.fn(async () => ({
        data: {},
        error: overrides?.exchangeError ? new Error(overrides.exchangeError) : null,
      })),
      setSession: vi.fn(async () => ({
        data: {},
        error: overrides?.sessionError ? new Error(overrides.sessionError) : null,
      })),
    },
  } as unknown as SupabaseClient;
}

describe('handleOAuthCallbackUrl (native Android deep-link callback)', () => {
  it('ignores non-matching URLs', async () => {
    const client = mockClient();
    const res = await handleOAuthCallbackUrl(client, 'https://just-drive-red.vercel.app/?code=abc');
    expect(res).toEqual({ handled: false, error: null });
    expect(client.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('exchanges PKCE authorization codes cleanly', async () => {
    const client = mockClient();
    const res = await handleOAuthCallbackUrl(client, 'com.justdrive.app://auth/callback?code=pkce-123');
    expect(res).toEqual({ handled: true, error: null });
    expect(client.auth.exchangeCodeForSession).toHaveBeenCalledWith('pkce-123');
  });

  it('surfaces OAuth cancellation / error descriptions', async () => {
    const client = mockClient();
    const res = await handleOAuthCallbackUrl(
      client,
      'com.justdrive.app://auth/callback?error=access_denied&error_description=User%20cancelled',
    );
    expect(res).toEqual({ handled: true, error: 'User cancelled' });
    expect(client.auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('handles expired/invalid PKCE codes gracefully', async () => {
    const client = mockClient({ exchangeError: 'Code expired' });
    const res = await handleOAuthCallbackUrl(client, 'com.justdrive.app://auth/callback?code=old');
    expect(res).toEqual({ handled: true, error: 'Code expired' });
  });

  it('supports implicit hash tokens as fallback', async () => {
    const client = mockClient();
    const res = await handleOAuthCallbackUrl(
      client,
      'com.justdrive.app://auth/callback#access_token=at&refresh_token=rt',
    );
    expect(res).toEqual({ handled: true, error: null });
    expect(client.auth.setSession).toHaveBeenCalledWith({
      access_token: 'at',
      refresh_token: 'rt',
    });
  });
});
