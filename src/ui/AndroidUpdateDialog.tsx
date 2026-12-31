import { useGameStore } from '../state/gameStore.ts';
import { useAndroidUpdaterStore } from '../updater/apkUpdateService.ts';
import { formatBytesMb } from '../updater/updateManifest.ts';

/**
 * Android-only in-app APK update modal styled in Horizon Lightbar / Obsidian Glass.
 * Never interrupts active driving unless a mandatory update is required.
 */
export function AndroidUpdateDialog() {
  const started = useGameStore((s) => s.started);
  const assetsReady = useGameStore((s) => s.assetsReady);
  const supported = useAndroidUpdaterStore((s) => s.supported);
  const modalOpen = useAndroidUpdaterStore((s) => s.modalOpen);
  const installed = useAndroidUpdaterStore((s) => s.installed);
  const manifest = useAndroidUpdaterStore((s) => s.manifest);
  const mandatory = useAndroidUpdaterStore((s) => s.mandatory);
  const status = useAndroidUpdaterStore((s) => s.status);
  const progress = useAndroidUpdaterStore((s) => s.progress);
  const errorMessage = useAndroidUpdaterStore((s) => s.errorMessage);
  const startDownload = useAndroidUpdaterStore((s) => s.startDownload);
  const cancelDownload = useAndroidUpdaterStore((s) => s.cancelDownload);
  const installReadyApk = useAndroidUpdaterStore((s) => s.installReadyApk);
  const openPermissionSettings = useAndroidUpdaterStore((s) => s.openPermissionSettings);
  const dismissLater = useAndroidUpdaterStore((s) => s.dismissLater);

  if (!supported || !modalOpen || !manifest || !assetsReady) {
    return null;
  }
  // Never interrupt an active driving session with an optional update prompt.
  if (started && !mandatory) {
    return null;
  }

  const currentLabel = installed ? `v${installed.versionName} (${installed.versionCode})` : '—';
  const latestLabel = `v${manifest.version} (${manifest.versionCode})`;
  const totalBytes = progress.totalBytes > 0 ? progress.totalBytes : manifest.fileSize;

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Just Drive Update"
      data-testid="android-update-dialog"
    >
      <div className="bento-tile auth-card auth-poster-card update-dialog-card">
        <div className="update-dialog-head">
          <span className="bento-kicker">
            {mandatory ? 'Required Update' : 'Update Available'}
          </span>
          <h2 className="update-dialog-title">Just Drive {manifest.version}</h2>
          <div className="jd-lightbar-line update-dialog-bar" aria-hidden="true" />
        </div>

        <div className="update-meta-grid">
          <div>
            <span className="update-meta-label">Installed</span>
            <strong>{currentLabel}</strong>
          </div>
          <div>
            <span className="update-meta-label">Latest</span>
            <strong>{latestLabel}</strong>
          </div>
          <div>
            <span className="update-meta-label">Size</span>
            <strong>{formatBytesMb(manifest.fileSize)}</strong>
          </div>
        </div>

        {mandatory && (
          <p className="update-note-copy">
            This version is required to continue playing safely. Your local progress and account data will be preserved.
          </p>
        )}

        {manifest.releaseNotes.length > 0 && status !== 'downloading' && status !== 'verifying' && (
          <div className="update-notes-box">
            <span className="update-meta-label">What&apos;s New</span>
            <ul className="update-notes-list">
              {manifest.releaseNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>
        )}

        {(status === 'downloading' || status === 'verifying') && (
          <div className="update-progress-wrap">
            <div className="update-progress-head">
              <span>{status === 'verifying' ? 'Verifying SHA-256…' : 'Downloading APK…'}</span>
              <strong>{progress.percent}%</strong>
            </div>
            <div className="update-progress-track">
              <div className="update-progress-fill" style={{ width: `${progress.percent}%` }} />
            </div>
            <div className="update-progress-sub">
              {formatBytesMb(progress.downloadedBytes)} / {formatBytesMb(totalBytes)}
            </div>
          </div>
        )}

        {status === 'permission_required' && (
          <p className="update-note-copy is-warn">
            Allow <strong>Just Drive</strong> to install updates in Android Settings, then return and tap Install Update.
          </p>
        )}

        {status === 'ready_to_install' && (
          <p className="update-note-copy is-ok">
            Update verified (SHA-256 OK). Your progress and saved data stay intact.
          </p>
        )}

        {status === 'installer_launched' && (
          <p className="update-note-copy">
            Confirm the installation in Android&apos;s installer prompt.
          </p>
        )}

        {errorMessage && (
          <p className="update-note-copy is-err" role="alert">
            {errorMessage}
          </p>
        )}

        <div className="update-dialog-actions">
          {(status === 'available' || status === 'error') && (
            <button
              type="button"
              className="auth-btn-accent"
              onClick={() => void startDownload()}
            >
              {status === 'error' ? 'Retry Update' : 'Update Now'}
            </button>
          )}

          {status === 'downloading' && (
            <button
              type="button"
              className="auth-btn-ghost"
              onClick={() => void cancelDownload()}
            >
              Cancel Download
            </button>
          )}

          {(status === 'ready_to_install' || status === 'installer_launched') && (
            <button
              type="button"
              className="auth-btn-accent"
              onClick={() => void installReadyApk()}
            >
              Install Update
            </button>
          )}

          {status === 'permission_required' && (
            <>
              <button
                type="button"
                className="auth-btn-accent"
                onClick={() => void openPermissionSettings()}
              >
                Open Settings
              </button>
              <button
                type="button"
                className="auth-btn-ghost"
                onClick={() => void installReadyApk()}
              >
                Install Update
              </button>
            </>
          )}

          {!mandatory && status !== 'downloading' && status !== 'verifying' && (
            <button type="button" className="auth-btn-ghost" onClick={dismissLater}>
              Later
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
