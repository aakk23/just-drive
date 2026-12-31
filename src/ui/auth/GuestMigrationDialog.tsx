import { useAuth } from '../../auth/AuthProvider.tsx';

export function GuestMigrationDialog() {
  const {
    migrationPrompt,
    migrationBusy,
    migrationError,
    runGuestMigration,
    dismissMigration,
  } = useAuth();

  if (!migrationPrompt) {
    return null;
  }

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Import guest progress"
      data-testid="guest-migration-dialog"
    >
      <div className="bento-tile auth-card auth-poster-card">
        <header className="auth-poster-head">
          <span className="bento-kicker auth-poster-kicker">Guest Progress</span>
          <h2 className="auth-poster-title">Import Drives</h2>
          <div className="jd-lightbar-line auth-lightbar" aria-hidden="true" />
        </header>

        <div className="auth-stats auth-stats-2">
          <div>
            <span>Sessions</span>
            <strong>{migrationPrompt.pendingGuestSessions}</strong>
          </div>
          <div>
            <span>Distance</span>
            <strong>{migrationPrompt.guestKm.toFixed(2)} km</strong>
          </div>
        </div>

        <p className="auth-sub auth-sub-center">
          Merges safely into your account by unique session ID without duplicating distance.
        </p>

        {migrationError && <div className="auth-error">{migrationError}</div>}

        <div className="auth-row auth-row-stretch">
          <button
            type="button"
            className="auth-btn-ghost"
            onClick={dismissMigration}
            disabled={migrationBusy}
            data-testid="migration-skip"
          >
            Not Now
          </button>
          <button
            type="button"
            className="auth-btn-accent"
            onClick={() => void runGuestMigration()}
            disabled={migrationBusy}
            data-testid="migration-confirm"
          >
            {migrationBusy ? 'Merging…' : 'Merge Progress'}
          </button>
        </div>
      </div>
    </div>
  );
}
