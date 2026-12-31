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
      <div className="auth-card">
        <h2 className="auth-title">Import Local Progress?</h2>
        <p className="auth-sub">
          Found <strong>{migrationPrompt.pendingGuestSessions}</strong> guest{' '}
          {migrationPrompt.pendingGuestSessions === 1 ? 'session' : 'sessions'} (
          <strong>{migrationPrompt.guestKm.toFixed(2)} km</strong>) saved on this device.
          Importing merges safely with your account without duplicating distance.
        </p>

        {migrationError && <div className="auth-error">{migrationError}</div>}

        <div className="auth-row">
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
            className="auth-btn-primary"
            onClick={() => void runGuestMigration()}
            disabled={migrationBusy}
            data-testid="migration-confirm"
          >
            {migrationBusy ? 'Merging…' : 'Merge Into Account'}
          </button>
        </div>
      </div>
    </div>
  );
}
