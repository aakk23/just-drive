import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isNativeAndroid } from '../platform/nativeBridge.ts';
import type { DownloadProgress, InstalledAppInfo } from './updateTypes.ts';

interface ApkUpdaterPluginInterface {
  getAppInfo(): Promise<InstalledAppInfo>;
  canInstallPackages(): Promise<{ allowed: boolean }>;
  openInstallPermissionSettings(): Promise<void>;
  cancelDownload(): Promise<{ cancelled: boolean }>;
  cleanupUpdates(): Promise<void>;
  fetchManifest(options: { url: string }): Promise<{ statusCode: number; body: string }>;
  downloadAndVerify(options: {
    url: string;
    expectedSha256: string;
    expectedFileSize: number;
    fileName: string;
  }): Promise<{ filePath: string; sha256: string; sizeBytes: number }>;
  installApk(options: {
    filePath: string;
  }): Promise<{ status: 'installer_launched' | 'permission_required' }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (progress: DownloadProgress) => void,
  ): Promise<PluginListenerHandle>;
}

const nativePlugin = registerPlugin<ApkUpdaterPluginInterface>('ApkUpdater');

export const apkUpdaterBridge = {
  isSupported(): boolean {
    return isNativeAndroid();
  },

  async getAppInfo(): Promise<InstalledAppInfo | null> {
    if (!isNativeAndroid()) return null;
    return nativePlugin.getAppInfo();
  },

  async canInstallPackages(): Promise<boolean> {
    if (!isNativeAndroid()) return false;
    const res = await nativePlugin.canInstallPackages();
    return Boolean(res.allowed);
  },

  async openInstallPermissionSettings(): Promise<void> {
    if (!isNativeAndroid()) return;
    await nativePlugin.openInstallPermissionSettings();
  },

  async cancelDownload(): Promise<void> {
    if (!isNativeAndroid()) return;
    await nativePlugin.cancelDownload();
  },

  async cleanupUpdates(): Promise<void> {
    if (!isNativeAndroid()) return;
    await nativePlugin.cleanupUpdates().catch(() => {});
  },

  async fetchManifest(url: string): Promise<{ statusCode: number; body: string }> {
    if (!isNativeAndroid()) {
      throw new Error('APK updates are only supported on Android.');
    }
    return nativePlugin.fetchManifest({ url });
  },

  async downloadAndVerify(options: {
    url: string;
    expectedSha256: string;
    expectedFileSize: number;
    fileName: string;
  }): Promise<{ filePath: string; sha256: string; sizeBytes: number }> {
    if (!isNativeAndroid()) {
      throw new Error('APK updates are only supported on Android.');
    }
    return nativePlugin.downloadAndVerify(options);
  },

  async installApk(filePath: string): Promise<'installer_launched' | 'permission_required'> {
    if (!isNativeAndroid()) {
      throw new Error('APK installation is only supported on Android.');
    }
    const res = await nativePlugin.installApk({ filePath });
    return res.status;
  },

  onDownloadProgress(listener: (progress: DownloadProgress) => void): () => void {
    if (!isNativeAndroid()) {
      return () => {};
    }
    let disposed = false;
    let removeFn: (() => void) | null = null;
    void nativePlugin
      .addListener('downloadProgress', (progress) => {
        if (!disposed) {
          listener(progress);
        }
      })
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          removeFn = () => void handle.remove();
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      removeFn?.();
    };
  },
};
