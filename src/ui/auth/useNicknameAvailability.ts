import { useEffect, useState } from 'react';
import { checkNicknameAvailability } from '../../auth/authService.ts';
import { validateNickname } from '../../progress/nickname.ts';
import { getSupabaseClient } from '../../services/supabase.ts';

export type NicknameAvailabilityStatus = 'idle' | 'checking' | 'available' | 'taken';

const DEBOUNCE_MS = 320;

/**
 * Debounced live uniqueness check against `public.is_nickname_available`.
 * Skips network calls for unchanged nicknames or invalid format; DB unique index remains authoritative.
 */
export function useNicknameAvailability(
  value: string,
  opts?: { currentNickname?: string | null; active?: boolean },
): NicknameAvailabilityStatus {
  const active = opts?.active ?? true;
  const currentNorm = opts?.currentNickname?.trim().toLowerCase() ?? '';
  const trimmed = value.trim();
  const check = trimmed.length > 0 ? validateNickname(trimmed) : null;
  const shouldCheck =
    active &&
    Boolean(check?.valid) &&
    check!.cleaned.toLowerCase() !== currentNorm;

  const [result, setResult] = useState<{
    key: string;
    status: Exclude<NicknameAvailabilityStatus, 'idle'>;
  } | null>(null);

  const key = shouldCheck ? check!.cleaned.toLowerCase() : '';

  useEffect(() => {
    if (!shouldCheck || !key) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setResult({ key, status: 'checking' });
      void checkNicknameAvailability(client, key).then((available) => {
        if (!cancelled) {
          setResult({ key, status: available ? 'available' : 'taken' });
        }
      });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, shouldCheck]);

  if (!shouldCheck || !key) {
    return 'idle';
  }
  if (!result || result.key !== key) {
    return 'checking';
  }
  return result.status;
}
