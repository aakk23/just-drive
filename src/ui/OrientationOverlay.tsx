/**
 * Best-effort horizontal lock for mobile browsers that support the Screen Orientation API.
 * On browsers that restrict locking (e.g. iOS Safari tabs), the CSS portrait overlay
 * guides the user to rotate their device.
 */
async function requestLandscapeFullscreen(): Promise<void> {
  try {
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    }
  } catch {
    // Fullscreen may be blocked or unsupported.
  }

  try {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
      | undefined;
    await orientation?.lock?.('landscape');
  } catch {
    // Orientation lock is best-effort only.
  }
}

export function OrientationOverlay() {
  return (
    <div
      className="orientation-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Rotate device to landscape"
      data-testid="orientation-overlay"
    >
      <div className="orientation-card">
        <div className="orientation-icon" aria-hidden="true">
          <svg viewBox="0 0 72 72" width="66" height="66" fill="none">
            <rect
              x="24"
              y="18"
              width="24"
              height="36"
              rx="4.5"
              stroke="currentColor"
              strokeWidth="2.1"
              className="orientation-phone"
            />
            <circle cx="36" cy="49" r="1.8" fill="currentColor" className="orientation-phone" />
            <path
              d="M59 24a24 24 0 0 1-5 24"
              stroke="#ff3126"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M60 18l-1 7-7-1"
              stroke="#ff3126"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <h2>Rotate Your Device</h2>
        <div className="jd-lightbar-line orientation-bar" aria-hidden="true" />
        <p>Just Drive is designed for landscape view with steering wheel &amp; pedal controls.</p>
        <button
          type="button"
          className="orientation-btn"
          onClick={() => void requestLandscapeFullscreen()}
        >
          Switch to Landscape
        </button>
      </div>
    </div>
  );
}
