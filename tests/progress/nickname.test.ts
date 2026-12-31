import { describe, expect, it } from 'vitest';
import {
  NICKNAME_STORAGE_KEY,
  getSafeDisplayNickname,
  loadLocalNickname,
  maskEmail,
  saveLocalNickname,
  validateNickname,
} from '../../src/progress/nickname.ts';
import { mapSupabaseUser } from '../../src/auth/authService.ts';
import type { StorageLike } from '../../src/state/driveRecords.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('nickname privacy, validation, and persistence', () => {
  it('validates clean nicknames and rejects emails, short names, or unsupported symbols', () => {
    expect(validateNickname('  Night   Rider_01  ')).toEqual({
      valid: true,
      cleaned: 'Night Rider_01',
    });
    expect(validateNickname('a').valid).toBe(false);
    expect(validateNickname('a'.repeat(25)).valid).toBe(false);
    expect(validateNickname('alex@gmail.com').valid).toBe(false);
    expect(validateNickname('bad!name').valid).toBe(false);
  });

  it('masks account email addresses and never exposes OAuth name or email in mapSupabaseUser', () => {
    expect(maskEmail('aakkash@gmail.com')).toBe('a***@gmail.com');
    expect(maskEmail('no-at-sign')).toBeNull();
    expect(maskEmail(null)).toBeNull();

    const mapped = mapSupabaseUser({
      id: 'u-123',
      email: 'realperson@example.com',
      user_metadata: { full_name: 'Real Full Name', name: 'Real Name' },
    } as never);
    expect(mapped?.displayName).toBeNull();
    expect(getSafeDisplayNickname(mapped?.displayName, true)).toBe('Driver');
    expect(getSafeDisplayNickname(mapped?.displayName, false)).toBe('Guest');
    expect(getSafeDisplayNickname('Apex', true)).toBe('Apex');
  });

  it('persists, loads, and clears local nicknames cleanly', () => {
    const store = createMemoryStorage();
    saveLocalNickname('MidnightFox', store);
    expect(loadLocalNickname(store)).toBe('MidnightFox');

    store.setItem(NICKNAME_STORAGE_KEY, 'not@allowed');
    expect(loadLocalNickname(store)).toBeNull();

    saveLocalNickname(null, store);
    expect(loadLocalNickname(store)).toBeNull();
  });
});
