import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { DRIVER_TITLE_MAP } from '../../progress/cosmeticRewards.ts';
import {
  MAX_NICKNAME_LEN,
  getSafeDisplayNickname,
  maskEmail,
} from '../../progress/nickname.ts';
import { formatDistanceKm } from '../../state/driveRecords.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { CloseIcon, PenIcon } from '../Icons.tsx';
import { EmblemCrest } from '../EmblemCrest.tsx';
import { useNicknameAvailability } from './useNicknameAvailability.ts';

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
    setLeaderboardVisibility,
    syncNow,
    signOut,
    deleteAccount,
  } = useAuth();
  const records = useGameStore((s) => s.records);
  const nickname = useGameStore((s) => s.nickname);
  const anonTag = useGameStore((s) => s.anonTag);
  const showOnLeaderboard = useGameStore((s) => s.showOnLeaderboard);
  const equipped = useGameStore((s) => s.equippedCosmetics);

  const [nickInput, setNickInput] = useState(nickname ?? '');
  const [nickEditing, setNickEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retainLocal, setRetainLocal] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nickAvailability = useNicknameAvailability(nickInput, {
    currentNickname: nickname,
    active: accountMenuOpen && nickEditing,
  });

  if (!accountMenuOpen || !user) {
    return null;
  }

  const displayLabel = nickname
    ? getSafeDisplayNickname(nickname, true)
    : anonTag
      ? `Driver #${anonTag}`
      : getSafeDisplayNickname(null, true);
  const equippedTitleLabel =
    equipped.titleId !== 'none' ? DRIVER_TITLE_MAP[equipped.titleId]?.label : null;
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
    try {
      const cleaned = await saveNickname(nickInput);
      setNickInput(cleaned);
      setNickEditing(false);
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
        <header className="auth-profile-head">
          <div className="auth-head auth-head-center">
            <span className="bento-kicker">Driver Profile</span>
            <button
              type="button"
              className="setup-close-btn auth-head-close"
              onClick={() => {
                setConfirmDelete(false);
                setNickEditing(false);
                setError(null);
                closeAccountMenu();
              }}
              aria-label="Close"
            >
              <CloseIcon size={15} />
            </button>
          </div>
          {!nickEditing ? (
            <div className="auth-name-row">
              <EmblemCrest emblemId={equipped.emblemId} initial={displayLabel} size={32} />
              <h2 className="auth-display-name" data-testid="account-nickname-display">
                {displayLabel}
              </h2>
              <button
                type="button"
                className="auth-icon-btn"
                onClick={() => {
                  setNickInput(nickname ?? '');
                  setError(null);
                  setNickEditing(true);
                }}
                aria-label="Edit nickname"
                title="Edit nickname"
                data-testid="account-edit-nickname"
              >
                <PenIcon size={13} />
              </button>
            </div>
          ) : (
            <form
              className="auth-nick-form auth-nick-form-inline"
              onSubmit={(e) => void handleSaveNickname(e)}
            >
              <input
                type="text"
                maxLength={MAX_NICKNAME_LEN}
                placeholder="Choose nickname"
                value={nickInput}
                onChange={(e) => {
                  setNickInput(e.target.value);
                  setError(null);
                }}
                disabled={busy}
                data-testid="account-nickname-input"
                autoFocus
              />
              <button
                type="submit"
                className="auth-btn-accent auth-btn-sm"
                disabled={busy || nickAvailability === 'taken' || nickAvailability === 'checking'}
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
          {nickEditing && nickAvailability === 'checking' && (
            <span className="auth-inline-hint is-muted">Checking availability…</span>
          )}
          {nickEditing && nickAvailability === 'available' && (
            <span className="auth-inline-hint is-ok">Nickname available</span>
          )}
          {nickEditing && nickAvailability === 'taken' && (
            <span className="auth-inline-hint" role="alert">
              This nickname already exists. Please choose another one.
            </span>
          )}
          {nickEditing && error && (
            <span className="auth-inline-hint" role="alert">{error}</span>
          )}
          {equippedTitleLabel && (
            <p className="stats-hero-title" style={{ marginTop: 0 }}>
              {equippedTitleLabel}
            </p>
          )}
          {masked && (
            <p className="auth-masked-email" data-testid="account-email-masked">
              {masked}
            </p>
          )}
        </header>

        <div className="jd-lightbar-line auth-lightbar-left" aria-hidden="true" />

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

        <div className="auth-surface-row">
          <span className="auth-sync-state">
            <span className="bento-kicker">Profile</span>
            <strong>{showOnLeaderboard ? 'Public' : 'Private'}</strong>
          </span>
          <button
            type="button"
            className={`auth-toggle-btn${showOnLeaderboard ? ' is-on' : ''}`}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              void setLeaderboardVisibility(!showOnLeaderboard)
                .catch((err) =>
                  setError(err instanceof Error ? err.message : 'Unable to update visibility.'),
                )
                .finally(() => setBusy(false));
            }}
            data-testid="account-leaderboard-toggle"
          >
            {showOnLeaderboard ? 'Public' : 'Private'}
          </button>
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
