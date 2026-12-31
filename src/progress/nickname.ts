import type { StorageLike } from '../state/driveRecords.ts';

export const NICKNAME_STORAGE_KEY = 'just-drive:nickname:v1';
export const MIN_NICKNAME_LEN = 2;
export const MAX_NICKNAME_LEN = 20;

const ALLOWED_NICKNAME_PATTERN = /^[A-Za-z0-9 _-]+$/;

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

export function validateNickname(raw: string): {
  valid: boolean;
  cleaned: string;
  error?: string;
} {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (cleaned.length < MIN_NICKNAME_LEN) {
    return {
      valid: false,
      cleaned,
      error: `Nickname must be at least ${MIN_NICKNAME_LEN} characters.`,
    };
  }
  if (cleaned.length > MAX_NICKNAME_LEN) {
    return {
      valid: false,
      cleaned,
      error: `Nickname must be ${MAX_NICKNAME_LEN} characters or fewer.`,
    };
  }
  if (cleaned.includes('@')) {
    return {
      valid: false,
      cleaned,
      error: 'Please do not use an email address as your nickname.',
    };
  }
  if (!ALLOWED_NICKNAME_PATTERN.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      error: 'Use letters, numbers, spaces, hyphens, or underscores only.',
    };
  }
  return { valid: true, cleaned };
}

/**
 * Masks an email address (`alex@gmail.com` -> `a***@gmail.com`) so real account
 * emails are never exposed directly in-game or on screenshots/streams.
 */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (!domain) return null;
  return `${local[0]}***@${domain}`;
}

export function loadLocalNickname(
  storage: StorageLike | null = getDefaultStorage(),
): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(NICKNAME_STORAGE_KEY);
    if (!raw) return null;
    const res = validateNickname(raw);
    return res.valid ? res.cleaned : null;
  } catch {
    return null;
  }
}

export function saveLocalNickname(
  nickname: string | null,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    if (!nickname) {
      storage.removeItem?.(NICKNAME_STORAGE_KEY);
      storage.setItem(NICKNAME_STORAGE_KEY, '');
      return;
    }
    const res = validateNickname(nickname);
    if (res.valid) {
      storage.setItem(NICKNAME_STORAGE_KEY, res.cleaned);
    }
  } catch {
    // Ignore storage quota/permission errors.
  }
}

/**
 * Safe in-game display label: NEVER falls back to real OAuth name or email prefix.
 */
export function getSafeDisplayNickname(nickname: string | null | undefined, signedIn: boolean): string {
  const clean = nickname ? validateNickname(nickname) : null;
  if (clean?.valid) return clean.cleaned;
  return signedIn ? 'Driver' : 'Guest';
}
