export type HapticKind = 'light' | 'medium' | 'heavy';

interface CapacitorLike {
  isNativePlatform?: () => boolean;
}

/**
 * Returns true when running inside the Capacitor native shell (Android/iOS).
 * Always returns false in standard web browsers and PWAs without requiring @capacitor/core yet.
 */
export function isNativePlatform(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const cap = (window as unknown as { Capacitor?: CapacitorLike }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

/**
 * Lightweight haptic pulse helper.
 * Uses navigator.vibrate on supported mobile browsers; Phase 3 upgrades native builds to @capacitor/haptics.
 */
export function triggerHaptic(kind: HapticKind = 'light'): void {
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
