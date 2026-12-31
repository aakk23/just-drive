import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar } from '@capacitor/status-bar';

export type HapticKind = 'light' | 'medium' | 'heavy';

export const OAUTH_DEEP_LINK_SCHEME = 'com.justdrive.app';
export const OAUTH_CALLBACK_URL = `${OAUTH_DEEP_LINK_SCHEME}://auth/callback`;

/**
 * Returns true when running inside the Capacitor native shell (Android/iOS).
 * Always returns false in standard web browsers and PWAs.
 */
export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * Returns true when running specifically on the native Android Capacitor shell.
 */
export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/**
 * Triggers tactile haptic feedback.
 * Uses native @capacitor/haptics inside the APK and falls back to navigator.vibrate on mobile web.
 */
export function triggerHaptic(kind: HapticKind = 'light'): void {
  if (isNativePlatform()) {
    const style =
      kind === 'heavy'
        ? ImpactStyle.Heavy
        : kind === 'medium'
          ? ImpactStyle.Medium
          : ImpactStyle.Light;
    void Haptics.impact({ style }).catch(() => {
      // Ignore if device motor is disabled or unavailable.
    });
    return;
  }

  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  try {
    const durationMs = kind === 'heavy' ? 18 : kind === 'medium' ? 12 : 7;
    navigator.vibrate(durationMs);
  } catch {
    // Ignore vibration errors (blocked by user agent or battery saver).
  }
}

/**
 * Opens an external URL in Chrome Custom Tab (Android) / SFSafariViewController (iOS).
 */
export async function openAuthCustomTab(url: string): Promise<void> {
  await Browser.open({
    url,
    presentationStyle: 'fullscreen',
    windowName: '_blank',
  });
}

/**
 * Closes any currently open Chrome Custom Tab / in-app auth browser.
 */
export async function closeAuthCustomTab(): Promise<void> {
  if (!isNativePlatform()) {
    return;
  }
  try {
    await Browser.close();
  } catch {
    // Browser may already have been closed by the user or OS.
  }
}

/**
 * Hides native status bar for immersive landscape play (no-op on web).
 */
export async function enterImmersiveMode(): Promise<void> {
  if (!isNativePlatform()) {
    return;
  }
  try {
    await StatusBar.hide();
  } catch {
    // Ignore unsupported platform/emulator status bar failures.
  }
}

/**
 * Subscribes to native hardware back button, app background/foreground transitions,
 * and deep-link OAuth callbacks. Returns a cleanup function.
 */
export function registerNativeLifecycleListeners(handlers: {
  onBackButton: () => void;
  onPauseBackground: () => void;
  onResumeForeground?: () => void;
}): () => void {
  if (!isNativePlatform()) {
    return () => {};
  }

  let disposed = false;
  const removers: Array<() => void> = [];

  void CapApp.addListener('backButton', () => {
    if (!disposed) {
      handlers.onBackButton();
    }
  }).then((h) => {
    if (disposed) {
      void h.remove();
    } else {
      removers.push(() => void h.remove());
    }
  });

  void CapApp.addListener('appStateChange', ({ isActive }) => {
    if (disposed) return;
    if (!isActive) {
      handlers.onPauseBackground();
    } else {
      void enterImmersiveMode();
      handlers.onResumeForeground?.();
    }
  }).then((h) => {
    if (disposed) {
      void h.remove();
    } else {
      removers.push(() => void h.remove());
    }
  });

  return () => {
    disposed = true;
    for (const fn of removers) {
      fn();
    }
  };
}

/**
 * Exits the native Android app cleanly (used after confirming exit from root menu/back button).
 */
export function exitNativeApp(): void {
  if (isNativeAndroid()) {
    void CapApp.exitApp();
  }
}

/**
 * Subscribes to incoming deep-link URLs (`com.justdrive.app://...`) including cold-start launch URL.
 */
export function registerDeepLinkListener(onUrl: (url: string) => void): () => void {
  if (!isNativePlatform()) {
    return () => {};
  }

  let disposed = false;
  let removeHandle: (() => void) | null = null;

  void CapApp.getLaunchUrl()
    .then((launch) => {
      if (!disposed && launch?.url) {
        onUrl(launch.url);
      }
    })
    .catch(() => {});

  void CapApp.addListener('appUrlOpen', ({ url }) => {
    if (!disposed && url) {
      onUrl(url);
    }
  }).then((h) => {
    if (disposed) {
      void h.remove();
    } else {
      removeHandle = () => void h.remove();
    }
  });

  return () => {
    disposed = true;
    removeHandle?.();
  };
}

/**
 * Subscribes to browserFinished (fires when the user cancels/closes the Chrome Custom Tab).
 */
export function registerBrowserFinishedListener(onFinished: () => void): () => void {
  if (!isNativePlatform()) {
    return () => {};
  }

  let disposed = false;
  let removeHandle: (() => void) | null = null;

  void Browser.addListener('browserFinished', () => {
    if (!disposed) {
      onFinished();
    }
  }).then((h) => {
    if (disposed) {
      void h.remove();
    } else {
      removeHandle = () => void h.remove();
    }
  });

  return () => {
    disposed = true;
    removeHandle?.();
  };
}
