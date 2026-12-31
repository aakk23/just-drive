import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { formatDistanceKm } from '../../state/driveRecords.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { CloseIcon } from '../Icons.tsx';

function formatSyncTime(iso: string | null): string {
  if (!iso) return 'Not yet synced';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return 'Not yet synced';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function AccountMenu() {
  const {
    accountMenuOpen,
    closeAccountMenu,
    user,
    accountState,
    syncStatus,
    syncNow,
    signOut,
    deleteAccount,
  } = useAuth();
  const records = useGameStore((s) => s.records);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retainLocal, setRetainLocal] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!accountMenuOpen || !user) {
    return null;
  }

  const stateLabel =
    accountState === 'offline_authenticated' || syncStatus.state === 'offline'
      ? 'Offline'
      : syncStatus.state === 'syncing'
        ? 'Syncing…'
        : syncStatus.state === 'error'
          ? 'Sync Error'
          : syncStatus.pendingCount > 0
            ? `${syncStatus.pendingCount} pending`
            : 'Synced';

  const handleDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(retainLocal);
      setConfirmDelete(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-backdrop" role="dialog" aria-modal="true" aria-label="Account" data-testid="account-menu">
      <div className="auth-card">
        <div className="auth-head">
          <div>
            <h2 className="auth-title">{user.displayName || 'Driver'}</h2>
            <p className="auth-sub">{user.email}</p>
          </div>
          <button
            type="button"
            className="setup-close-btn"
            onClick={() => {
              setConfirmDelete(false);
              setError(null);
              closeAccountMenu();
            }}
            aria-label="Close"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="auth-stats">
          <div>
            <span>Total</span>
            <strong>{formatDistanceKm(records.totalDistanceMeters)}</strong>
          </div>
          <div>
            <span>Best Drive</span>
            <strong>{formatDistanceKm(records.bestRunMeters)}</strong>
          </div>
          <div>
            <span>Sessions</span>
            <strong>{records.totalDrives}</strong>
          </div>
        </div>

        <div className="auth-sync-row">
          <div>
            <span className="auth-sync-label">Cloud Status</span>
            <strong>{stateLabel}</strong>
          </div>
          <span className="auth-sync-time">{formatSyncTime(syncStatus.lastSyncedAt)}</span>
        </div>

        {(error || syncStatus.lastError) && (
          <div className="auth-error">{error || syncStatus.lastError}</div>
        )}

        {!confirmDelete ? (
          <div className="auth-actions">
            <button
              type="button"
              className="auth-btn-primary"
              onClick={() => void syncNow()}
              disabled={busy || syncStatus.state === 'syncing'}
              data-testid="account-sync-now"
            >
              Sync Now
            </button>
            <button
              type="button"
              className="auth-btn-ghost"
              onClick={() => void signOut()}
              disabled={busy}
              data-testid="account-sign-out"
            >
              Sign Out
            </button>
            <button
              type="button"
              className="auth-btn-ghost auth-btn-full"
              style={{ gridColumn: '1 / -1' }}
              onClick={() => {
                closeAccountMenu();
                useGameStore.getState().setStatsOpen(true);
              }}
              disabled={busy}
              data-testid="account-open-stats"
            >
              View Full Driver Stats
            </button>
            <button
              type="button"
              className="auth-btn-danger-ghost"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
              data-testid="account-delete-open"
            >
              Delete Account
            </button>
          </div>
        ) : (
          <div className="auth-delete-box" data-testid="account-delete-confirm">
            <p>
              This permanently deletes your cloud profile, sessions, and authentication identity.
            </p>
            <label className="auth-check">
              <input
                type="checkbox"
                checked={retainLocal}
                onChange={(e) => setRetainLocal(e.target.checked)}
              />
              <span>Keep a local guest copy of my progress on this device</span>
            </label>
            <div className="auth-row">
              <button
                type="button"
                className="auth-btn-ghost"
                onClick={() => setConfirmDelete(false)}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="auth-btn-danger"
                onClick={() => void handleDelete()}
                disabled={busy}
                data-testid="account-delete-submit"
              >
                {busy ? 'Deleting…' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
