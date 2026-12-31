import { create } from 'zustand';
import { apkUpdaterBridge } from './apkUpdaterBridge.ts';
import {
  evaluateUpdateAvailability,
  resolveManifestUrl,
  validateUpdateManifest,
} from './updateManifest.ts';
import type {
  AndroidUpdateManifest,
  DownloadProgress,
  InstalledAppInfo,
  UpdaterPreferences,
  UpdateStatus,
} from './updateTypes.ts';

const PREFS_STORAGE_KEY = 'just-drive:android-updater:v1';
const CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours between automatic checks
const FETCH_TIMEOUT_MS = 10_000;

function loadPrefs(): UpdaterPreferences {
  const defaults: UpdaterPreferences = {
    autoCheckEnabled: true,
    lastCheckedAt: null,
    dismissedVersionCode: null,
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UpdaterPreferences>;
    return {
      autoCheckEnabled: parsed.autoCheckEnabled !== false,
      lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : null,
      dismissedVersionCode:
        typeof parsed.dismissedVersionCode === 'number' ? parsed.dismissedVersionCode : null,
    };
  } catch {
    return defaults;
  }
}

function savePrefs(prefs: UpdaterPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors.
  }
}

function friendlyDownloadError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  if (/cancelled/i.test(msg)) return 'Download cancelled.';
  if (/checksum|sha-256/i.test(msg)) {
    return 'Integrity verification failed (SHA-256 mismatch). Update was rejected for safety.';
  }
  if (/size mismatch/i.test(msg)) {
    return 'Downloaded file was incomplete or corrupted. Please try again.';
  }
  if (/storage/i.test(msg)) {
    return 'Not enough free storage on your device to download this update.';
  }
  if (/permitted|invalid url/i.test(msg)) {
    return 'Update download URL was blocked by security validation.';
  }
  if (/network|interrupted|timed out|offline|http/i.test(msg)) {
    return 'Unable to reach the update server. Check your connection and try again.';
  }
  return msg || 'Update failed. Your current version is unaffected.';
}

interface AndroidUpdaterState {
  supported: boolean;
  installed: InstalledAppInfo | null;
  status: UpdateStatus;
  manifest: AndroidUpdateManifest | null;
  mandatory: boolean;
  modalOpen: boolean;
  progress: DownloadProgress;
  downloadedFilePath: string | null;
  errorMessage: string | null;
  prefs: UpdaterPreferences;
  hydrate: () => Promise<void>;
  setAutoCheckEnabled: (enabled: boolean) => void;
  checkForUpdates: (opts?: { manual?: boolean; bypassCooldown?: boolean }) => Promise<void>;
  startDownload: () => Promise<void>;
  cancelDownload: () => Promise<void>;
  installReadyApk: () => Promise<void>;
  openPermissionSettings: () => Promise<void>;
  dismissLater: () => void;
  openModal: () => void;
}

const initialPrefs = loadPrefs();
let unsubscribeProgress: (() => void) | null = null;
let inFlightCheck: Promise<void> | null = null;

export const useAndroidUpdaterStore = create<AndroidUpdaterState>((set, get) => ({
  supported: apkUpdaterBridge.isSupported(),
  installed: null,
  status: 'idle',
  manifest: null,
  mandatory: false,
  modalOpen: false,
  progress: { downloadedBytes: 0, totalBytes: 0, percent: 0 },
  downloadedFilePath: null,
  errorMessage: null,
  prefs: initialPrefs,

  hydrate: async () => {
    if (!apkUpdaterBridge.isSupported()) {
      return;
    }
    const info = await apkUpdaterBridge.getAppInfo().catch(() => null);
    if (info) {
      set({ installed: info });
    }
    // Remove stale temp APKs on fresh launch after a successful upgrade.
    void apkUpdaterBridge.cleanupUpdates();
    if (get().prefs.autoCheckEnabled) {
      await get().checkForUpdates({ manual: false });
    }
  },

  setAutoCheckEnabled: (enabled) => {
    const nextPrefs: UpdaterPreferences = { ...get().prefs, autoCheckEnabled: enabled };
    savePrefs(nextPrefs);
    set({ prefs: nextPrefs });
  },

  checkForUpdates: async (opts) => {
    if (!apkUpdaterBridge.isSupported()) {
      return;
    }
    if (inFlightCheck) {
      return inFlightCheck;
    }
    const manual = opts?.manual === true;
    const bypassCooldown = opts?.bypassCooldown === true || manual;
    const { prefs } = get();

    if (!manual && !prefs.autoCheckEnabled) {
      return;
    }
    if (!bypassCooldown && prefs.lastCheckedAt) {
      const elapsed = Date.now() - Date.parse(prefs.lastCheckedAt);
      if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < CHECK_COOLDOWN_MS) {
        return;
      }
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (manual) {
        set({
          status: 'error',
          errorMessage: 'No internet connection. Try again when online.',
        });
      }
      return;
    }

    const task = (async () => {
      set({ status: 'checking', errorMessage: null });
      const installed = get().installed ?? (await apkUpdaterBridge.getAppInfo().catch(() => null));
      if (!installed) {
        set({
          status: manual ? 'error' : 'idle',
          errorMessage: manual ? 'Could not read installed app version.' : null,
        });
        return;
      }
      set({ installed });

      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const manifestUrl = resolveManifestUrl();
        const res = await fetch(manifestUrl, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const raw = (await res.json()) as unknown;
        const parsed = validateUpdateManifest(raw);
        if (!parsed.valid) {
          throw new Error(parsed.error);
        }

        const nowIso = new Date().toISOString();
        const nextPrefs: UpdaterPreferences = { ...get().prefs, lastCheckedAt: nowIso };
        savePrefs(nextPrefs);

        const evaluation = evaluateUpdateAvailability(installed.versionCode, parsed.manifest);
        if (!evaluation.updateAvailable) {
          set({
            prefs: nextPrefs,
            manifest: parsed.manifest,
            mandatory: false,
            status: 'up_to_date',
            errorMessage: null,
            modalOpen: false,
          });
          return;
        }

        const dismissedSame =
          !evaluation.mandatory &&
          !manual &&
          nextPrefs.dismissedVersionCode === parsed.manifest.versionCode;

        set({
          prefs: nextPrefs,
          manifest: parsed.manifest,
          mandatory: evaluation.mandatory,
          status: 'available',
          errorMessage: null,
          modalOpen: !dismissedSame,
        });
      } catch (err) {
        if (manual) {
          set({
            status: 'error',
            errorMessage:
              err instanceof Error && err.name === 'AbortError'
                ? 'Update check timed out. Please try again.'
                : 'Unable to check for updates right now.',
          });
        } else {
          // Automatic background checks fail silently so offline play is uninterrupted.
          set({ status: 'idle', errorMessage: null });
        }
      } finally {
        window.clearTimeout(timer);
      }
    })();

    inFlightCheck = task.finally(() => {
      inFlightCheck = null;
    });
    return inFlightCheck;
  },

  startDownload: async () => {
    const { manifest, status } = get();
    if (!apkUpdaterBridge.isSupported() || !manifest || status === 'downloading') {
      return;
    }

    set({
      status: 'downloading',
      errorMessage: null,
      downloadedFilePath: null,
      modalOpen: true,
      progress: { downloadedBytes: 0, totalBytes: manifest.fileSize, percent: 0 },
    });

    unsubscribeProgress?.();
    unsubscribeProgress = apkUpdaterBridge.onDownloadProgress((progress) => {
      set({
        progress,
        status: progress.percent >= 100 && get().status === 'downloading' ? 'verifying' : get().status,
      });
    });

    try {
      const safeVer = manifest.version.replace(/[^a-zA-Z0-9._-]/g, '_');
      const result = await apkUpdaterBridge.downloadAndVerify({
        url: manifest.downloadUrl,
        expectedSha256: manifest.sha256,
        expectedFileSize: manifest.fileSize,
        fileName: `just-drive-${safeVer}.apk`,
      });
      set({
        status: 'ready_to_install',
        downloadedFilePath: result.filePath,
        progress: {
          downloadedBytes: result.sizeBytes,
          totalBytes: result.sizeBytes,
          percent: 100,
        },
        errorMessage: null,
      });
    } catch (err) {
      const msg = friendlyDownloadError(err);
      const isCancel = /cancelled/i.test(msg);
      set({
        status: isCancel ? 'available' : 'error',
        downloadedFilePath: null,
        errorMessage: isCancel ? null : msg,
      });
    } finally {
      unsubscribeProgress?.();
      unsubscribeProgress = null;
    }
  },

  cancelDownload: async () => {
    if (get().status !== 'downloading') return;
    await apkUpdaterBridge.cancelDownload();
  },

  installReadyApk: async () => {
    const { downloadedFilePath } = get();
    if (!downloadedFilePath || !apkUpdaterBridge.isSupported()) {
      return;
    }
    try {
      const result = await apkUpdaterBridge.installApk(downloadedFilePath);
      if (result === 'permission_required') {
        set({ status: 'permission_required', errorMessage: null });
      } else {
        set({ status: 'installer_launched', errorMessage: null });
      }
    } catch (err) {
      set({
        status: 'error',
        errorMessage: friendlyDownloadError(err),
      });
    }
  },

  openPermissionSettings: async () => {
    await apkUpdaterBridge.openInstallPermissionSettings();
  },

  dismissLater: () => {
    const { mandatory, manifest, status, prefs } = get();
    if (mandatory || status === 'downloading') {
      return;
    }
    const nextPrefs: UpdaterPreferences =
      manifest && manifest.versionCode > 0
        ? { ...prefs, dismissedVersionCode: manifest.versionCode }
        : prefs;
    savePrefs(nextPrefs);
    set({ modalOpen: false, prefs: nextPrefs });
  },

  openModal: () => {
    if (get().manifest) {
      set({ modalOpen: true });
    }
  },
}));
