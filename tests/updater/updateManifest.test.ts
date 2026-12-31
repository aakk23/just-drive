import { describe, expect, it } from 'vitest';
import {
  evaluateUpdateAvailability,
  formatBytesMb,
  isPermittedUpdateUrl,
  isValidSha256,
  validateUpdateManifest,
} from '../../src/updater/updateManifest.ts';

const VALID_SHA = 'a'.repeat(64);
const VALID_MANIFEST = {
  version: '1.1.0',
  versionCode: 2,
  minimumSupportedVersionCode: 1,
  releaseDate: '2027-01-15',
  downloadUrl: 'https://github.com/aakk23/just-drive/releases/download/v1.1.0/just-drive-1.1.0.apk',
  sha256: VALID_SHA,
  fileSize: 11_500_000,
  mandatory: false,
  releaseNotes: ['Removed blue touch highlight', 'Disabled button vibration'],
};

describe('updateManifest validation & version checks', () => {
  it('accepts a valid HTTPS GitHub Releases manifest', () => {
    const res = validateUpdateManifest(VALID_MANIFEST);
    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.manifest.version).toBe('1.1.0');
      expect(res.manifest.versionCode).toBe(2);
      expect(res.manifest.sha256).toBe(VALID_SHA);
      expect(res.manifest.releaseNotes).toHaveLength(2);
    }
  });

  it('rejects HTTP, unknown hosts, and malformed URLs', () => {
    expect(isPermittedUpdateUrl('http://github.com/aakk23/just-drive/releases/app.apk')).toBe(false);
    expect(isPermittedUpdateUrl('https://evil.example.com/just-drive.apk')).toBe(false);
    expect(isPermittedUpdateUrl('file:///sdcard/just-drive.apk')).toBe(false);
    expect(isPermittedUpdateUrl('https://objects.githubusercontent.com/some/asset.apk')).toBe(true);
    expect(isPermittedUpdateUrl('https://release-assets.githubusercontent.com/some/asset.apk')).toBe(true);

    const res = validateUpdateManifest({
      ...VALID_MANIFEST,
      downloadUrl: 'https://evil.example.com/app.apk',
    });
    expect(res.valid).toBe(false);
  });

  it('rejects invalid SHA-256 digests, bad versionCode, and oversized APKs', () => {
    expect(isValidSha256('abc')).toBe(false);
    expect(isValidSha256('z'.repeat(64))).toBe(false);
    expect(isValidSha256(VALID_SHA)).toBe(true);

    expect(validateUpdateManifest({ ...VALID_MANIFEST, sha256: 'short' }).valid).toBe(false);
    expect(validateUpdateManifest({ ...VALID_MANIFEST, versionCode: 0 }).valid).toBe(false);
    expect(validateUpdateManifest({ ...VALID_MANIFEST, versionCode: 1.5 }).valid).toBe(false);
    expect(validateUpdateManifest({ ...VALID_MANIFEST, fileSize: 0 }).valid).toBe(false);
    expect(validateUpdateManifest({ ...VALID_MANIFEST, fileSize: 500_000_000 }).valid).toBe(false);
    expect(validateUpdateManifest(null).valid).toBe(false);
  });

  it('evaluates up-to-date, optional, and mandatory minimum-version updates', () => {
    const parsed = validateUpdateManifest(VALID_MANIFEST);
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;

    expect(evaluateUpdateAvailability(2, parsed.manifest)).toEqual({
      updateAvailable: false,
      mandatory: false,
    });
    expect(evaluateUpdateAvailability(3, parsed.manifest)).toEqual({
      updateAvailable: false,
      mandatory: false,
    });
    expect(evaluateUpdateAvailability(1, parsed.manifest)).toEqual({
      updateAvailable: true,
      mandatory: false,
    });
    expect(
      evaluateUpdateAvailability(1, { ...parsed.manifest, minimumSupportedVersionCode: 2 }),
    ).toEqual({
      updateAvailable: true,
      mandatory: true,
    });
    expect(evaluateUpdateAvailability(1, { ...parsed.manifest, mandatory: true })).toEqual({
      updateAvailable: true,
      mandatory: true,
    });
  });

  it('formats APK sizes cleanly in MB', () => {
    expect(formatBytesMb(0)).toBe('0.0 MB');
    expect(formatBytesMb(11 * 1024 * 1024)).toBe('11.0 MB');
  });
});
