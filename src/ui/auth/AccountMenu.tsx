import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider.tsx';
import {
  MAX_NICKNAME_LEN,
  getSafeDisplayNickname,
  maskEmail,
} from '../../progress/nickname.ts';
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
    saveNickname,
    syncNow,
    signOut,
    deleteAccount,
  } = useAuth();
  const records = useGameStore((s) => s.records);
  const nickname = useGameStore((s) => s.nickname);

  const [nickInput, setNickInput] = useState(nickname ?? '');
  const [nickEditing, setNickEditing] = useState(false);
  const [nickSaved, setNickSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retainLocal, setRetainLocal] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!accountMenuOpen || !user) {
    return null;
  }

  const displayLabel = getSafeDisplayNickname(nickname, true);
  const masked = maskEmail(user.email);

  const stateLabel =
    accountState === 'offline_authenticated' || syncStatus.state === 'offline'
      ? 'Offline'
      : syncStatus.state === 'syncing'
        ? 'Syncing…'
        : syncStatus.state === 'error'
          ? 'Error'
          : syncStatus.pendingCount > 0
            ? `${syncStatus.pendingCount} pending`
            : 'Synced';

  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNickSaved(false);
    try {
      const cleaned = await saveNickname(nickInput);
      setNickInput(cleaned);
      setNickEditing(false);
      setNickSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save nickname.');
    } finally {
      setBusy(false);
    }
  };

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

  const syncDotClass =
    accountState === 'offline_authenticated' || syncStatus.state === 'offline'
      ? 'account-dot-offline'
      : syncStatus.state === 'syncing'
        ? 'account-dot-syncing'
        : syncStatus.state === 'error'
          ? 'account-dot-error'
          : 'account-dot-synced';

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Account"
      data-testid="account-menu"
    >
      <div className="bento-tile auth-card">
        <header className="auth-head">
          <div>
            <span className="bento-kicker">Driver Profile</span>
            <h2 className="auth-display-name" data-testid="account-nickname-display">
              {displayLabel}
            </h2>
            {masked && (
              <p className="auth-masked-email" data-testid="account-email-masked">
                {masked}
              </p>
            )}
          </div>
          <button
            type="button"
            className="setup-close-btn"
            onClick={() => {
              setConfirmDelete(false);
              setNickEditing(false);
              setNickSaved(false);
              setError(null);
              closeAccountMenu();
            }}
            aria-label="Close"
          >
            <CloseIcon size={15} />
          </button>
        </header>

        <div className="jd-lightbar-line auth-lightbar-left" aria-hidden="true" />

        {!nickEditing ? (
          <div className="auth-surface-row">
            <span className="bento-kicker">
              {nickSaved ? 'Nickname Saved' : 'In-Game Nickname'}
            </span>
            <button
              type="button"
              className="poster-stats-btn"
              onClick={() => {
                setNickInput(nickname ?? '');
                setNickSaved(false);
                setError(null);
                setNickEditing(true);
              }}
              data-testid="account-edit-nickname"
            >
              {nickname ? 'Change' : 'Set'}
            </button>
          </div>
        ) : (
          <form className="auth-nick-form" onSubmit={(e) => void handleSaveNickname(e)}>
            <input
              type="text"
              maxLength={MAX_NICKNAME_LEN}
              placeholder="Choose nickname"
              value={nickInput}
              onChange={(e) => setNickInput(e.target.value)}
              disabled={busy}
              data-testid="account-nickname-input"
              autoFocus
            />
            <button
              type="submit"
              className="auth-btn-accent auth-btn-sm"
              disabled={busy}
              data-testid="account-nickname-save"
            >
              Save
            </button>
            <button
              type="button"
              className="auth-btn-ghost auth-btn-sm"
              onClick={() => {
                setNickEditing(false);
                setError(null);
              }}
              disabled={busy}
            >
              Cancel
            </button>
          </form>
        )}

        <div className="auth-stats">
          <div>
            <span>Total</span>
            <strong>{formatDistanceKm(records.totalDistanceMeters)}</strong>
          </div>
          <div>
            <span>Best</span>
            <strong>{formatDistanceKm(records.bestRunMeters)}</strong>
          </div>
          <div>
            <span>Drives</span>
            <strong>{records.totalDrives}</strong>
          </div>
        </div>

        <div className="auth-surface-row">
          <span className="auth-sync-state">
            <span className={`account-dot ${syncDotClass}`} aria-hidden="true" />
            <span className="bento-kicker">Cloud</span>
            <strong>{stateLabel}</strong>
          </span>
          <span className="auth-sync-time">{formatSyncTime(syncStatus.lastSyncedAt)}</span>
        </div>

        {(error || syncStatus.lastError) && (
          <div className="auth-error">{error || syncStatus.lastError}</div>
        )}

        {!confirmDelete ? (
          <div className="auth-actions">
            <button
              type="button"
              className="auth-btn-accent"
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
              className="auth-btn-ghost auth-btn-span"
              onClick={() => {
                closeAccountMenu();
                useGameStore.getState().setStatsOpen(true);
              }}
              disabled={busy}
              data-testid="account-open-stats"
            >
              Driver Stats
            </button>
            <button
              type="button"
              className="auth-btn-danger-ghost auth-btn-span"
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
              Permanently deletes your cloud profile, sessions, metrics, and sign-in identity.
            </p>
            <label className="auth-check">
              <input
                type="checkbox"
                checked={retainLocal}
                onChange={(e) => setRetainLocal(e.target.checked)}
              />
              <span>Keep local guest progress on this device</span>
            </label>
            <div className="auth-row">
              <button
                type="button"
                className="auth-btn-ghost auth-btn-sm"
                onClick={() => setConfirmDelete(false)}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="auth-btn-danger auth-btn-sm"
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
