export interface AndroidUpdateManifest {
  version: string;
  versionCode: number;
  minimumSupportedVersionCode: number;
  releaseDate: string;
  downloadUrl: string;
  sha256: string;
  fileSize: number;
  mandatory: boolean;
  releaseNotes: string[];
}

export interface InstalledAppInfo {
  packageName: string;
  versionName: string;
  versionCode: number;
}

export interface DownloadProgress {
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'ready_to_install'
  | 'permission_required'
  | 'installer_launched'
  | 'error';

export interface UpdaterPreferences {
  autoCheckEnabled: boolean;
  lastCheckedAt: string | null;
  dismissedVersionCode: number | null;
}
