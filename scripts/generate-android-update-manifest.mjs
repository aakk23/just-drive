import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Generates an android-update.json manifest from a signed APK file.
 * Usage:
 *   node scripts/generate-android-update-manifest.mjs \
 *     android/app/build/outputs/apk/release/app-release.apk \
 *     0.1.0 2 \
 *     https://github.com/aakk23/just-drive/releases/download/v0.1.0/just-drive-0.1.0.apk \
 *     "Removed blue touch highlights" "Disabled button vibration"
 */
const [, , apkPath, version, versionCodeRaw, downloadUrl, ...notes] = process.argv;

if (!apkPath || !version || !versionCodeRaw || !downloadUrl) {
  console.error(
    'Usage: node scripts/generate-android-update-manifest.mjs <apkPath> <version> <versionCode> <downloadUrl> [note1] [note2] ...',
  );
  process.exit(1);
}

const abs = path.resolve(apkPath);
const buf = readFileSync(abs);
const sha256 = createHash('sha256').update(buf).digest('hex');
const fileSize = statSync(abs).size;
const versionCode = Number.parseInt(versionCodeRaw, 10);

if (!Number.isInteger(versionCode) || versionCode < 1) {
  console.error('versionCode must be a positive integer.');
  process.exit(1);
}

const manifest = {
  version,
  versionCode,
  minimumSupportedVersionCode: 1,
  releaseDate: new Date().toISOString().slice(0, 10),
  downloadUrl,
  sha256,
  fileSize,
  mandatory: false,
  releaseNotes: notes.length > 0 ? notes : ['Bug fixes and improvements'],
};

console.log(JSON.stringify(manifest, null, 2));
