import type { AndroidUpdateManifest } from './updateTypes.ts';

export const ALLOWED_UPDATE_HOSTS: ReadonlySet<string> = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'just-drive-red.vercel.app',
]);

export const DEFAULT_ANDROID_UPDATE_MANIFEST_URL =
  'https://github.com/aakk23/just-drive/releases/latest/download/android-update.json';

export const SHA256_REGEX = /^[a-f0-9]{64}$/;
export const MAX_RELEASE_NOTES = 12;
export const MAX_APK_BYTES = 250 * 1024 * 1024; // 250 MB safety ceiling

export type ManifestValidationResult =
  | { valid: true; manifest: AndroidUpdateManifest }
  | { valid: false; error: string };

/** Returns true strictly for HTTPS URLs pointing to an explicitly allowlisted host. */
export function isPermittedUpdateUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return false;
    }
    return ALLOWED_UPDATE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isValidSha256(value: unknown): value is string {
  return typeof value === 'string' && SHA256_REGEX.test(value.trim().toLowerCase());
}

/**
 * Pure validator for remote Android APK update manifests.
 * Rejects malformed payloads, non-HTTPS URLs, untrusted hosts, invalid checksums, or absurd sizes.
 */
export function validateUpdateManifest(raw: unknown): ManifestValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Update manifest must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;

  const version = typeof obj.version === 'string' ? obj.version.trim() : '';
  if (!version || version.length > 32) {
    return { valid: false, error: 'Manifest version is missing or invalid.' };
  }

  const versionCode = obj.versionCode;
  if (typeof versionCode !== 'number' || !Number.isInteger(versionCode) || versionCode < 1) {
    return { valid: false, error: 'Manifest versionCode must be a positive integer.' };
  }

  const minRaw = obj.minimumSupportedVersionCode;
  const minimumSupportedVersionCode =
    typeof minRaw === 'number' && Number.isInteger(minRaw) && minRaw >= 0 ? minRaw : 0;

  const downloadUrl = typeof obj.downloadUrl === 'string' ? obj.downloadUrl.trim() : '';
  if (!isPermittedUpdateUrl(downloadUrl)) {
    return { valid: false, error: 'Manifest downloadUrl must use HTTPS on a permitted host.' };
  }

  if (!isValidSha256(obj.sha256)) {
    return { valid: false, error: 'Manifest sha256 must be a 64-character lowercase hex digest.' };
  }
  const sha256 = obj.sha256.trim().toLowerCase();

  const fileSize = obj.fileSize;
  if (
    typeof fileSize !== 'number' ||
    !Number.isFinite(fileSize) ||
    !Number.isInteger(fileSize) ||
    fileSize <= 0 ||
    fileSize > MAX_APK_BYTES
  ) {
    return { valid: false, error: 'Manifest fileSize is missing or out of bounds.' };
  }

  const releaseDate = typeof obj.releaseDate === 'string' ? obj.releaseDate.trim().slice(0, 32) : '';
  const mandatoryFlag = obj.mandatory === true;

  const releaseNotes: string[] = [];
  if (Array.isArray(obj.releaseNotes)) {
    for (const item of obj.releaseNotes) {
      if (typeof item === 'string') {
        const cleaned = item.trim();
        if (cleaned.length > 0 && releaseNotes.length < MAX_RELEASE_NOTES) {
          releaseNotes.push(cleaned.slice(0, 160));
        }
      }
    }
  }

  return {
    valid: true,
    manifest: {
      version,
      versionCode,
      minimumSupportedVersionCode,
      releaseDate,
      downloadUrl,
      sha256,
      fileSize,
      mandatory: mandatoryFlag,
      releaseNotes,
    },
  };
}

export interface UpdateEvaluation {
  updateAvailable: boolean;
  mandatory: boolean;
}

/**
 * Evaluates whether an update should be offered and whether it is mandatory
 * (either explicitly marked mandatory or installed versionCode < minimumSupportedVersionCode).
 */
export function evaluateUpdateAvailability(
  installedVersionCode: number,
  manifest: AndroidUpdateManifest,
): UpdateEvaluation {
  if (manifest.versionCode <= installedVersionCode) {
    return { updateAvailable: false, mandatory: false };
  }
  const belowMinimum =
    manifest.minimumSupportedVersionCode > 0 &&
    installedVersionCode < manifest.minimumSupportedVersionCode;
  return {
    updateAvailable: true,
    mandatory: manifest.mandatory || belowMinimum,
  };
}

export function formatBytesMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0.0 MB';
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function resolveManifestUrl(): string {
  const override = (import.meta.env?.VITE_ANDROID_UPDATE_MANIFEST_URL as string | undefined)?.trim();
  if (override && isPermittedUpdateUrl(override)) {
    return override;
  }
  return DEFAULT_ANDROID_UPDATE_MANIFEST_URL;
}
