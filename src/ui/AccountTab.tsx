import { useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { summarizeAwards } from '../progress/achievements.ts';
import { DRIVER_TITLE_MAP } from '../progress/cosmeticRewards.ts';
import {
  MAX_NICKNAME_LEN,
  getSafeDisplayNickname,
  maskEmail,
} from '../progress/nickname.ts';
import { formatDistanceKm } from '../state/driveRecords.ts';
import { useGameStore } from '../state/gameStore.ts';
import { PLAYER_CAR_COLOR_MAP } from '../vehicle/vehicleColors.ts';
import { EmblemCrest } from './EmblemCrest.tsx';
import { getEmblemPlateClass } from './emblemCrestUtils.ts';
import { EyeIcon, GoogleIcon, PenIcon, ShieldIcon, SyncIcon } from './Icons.tsx';
import { useNicknameAvailability } from './auth/useNicknameAvailability.ts';

function formatSyncTime(iso: string | null): string {
  if (!iso) return 'Not yet synced';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return 'Not yet synced';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function AccountTab() {
  const {
    user,
    accountState,
    configured,
    syncStatus,
    sendOtp,
    verifyOtp,
    signInGoogle,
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
  const unlocked = useGameStore((s) => s.unlockedAchievements);
  const playerCarColor = useGameStore((s) => s.playerCarColor);

  // Guest auth state
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  // Signed-in state
  const [nickEditing, setNickEditing] = useState(false);
  const [nickInput, setNickInput] = useState(nickname ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [retainLocal, setRetainLocal] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nickAvailability = useNicknameAvailability(nickInput, {
    currentNickname: nickname,
    active: Boolean(user && nickEditing),
  });

  const awardsSummary = summarizeAwards(new Set(unlocked.map((r) => r.achievementId)));

  // ---- GUEST / SIGNED-OUT VIEW ----
  if (!user) {
    const isSignup = authMode === 'signup';
    const handleSend = async (e: React.FormEvent) => {
      e.preventDefault();
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        await sendOtp(email, isSignup);
        setStep('code');
        setNotice(
          isSignup
            ? 'We sent a 6-digit verification code to your email.'
            : 'Check your email for your 6-digit sign-in code.',
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send code.');
      } finally {
        setBusy(false);
      }
    };

    const handleVerify = async (e: React.FormEvent) => {
      e.preventDefault();
      setBusy(true);
      setError(null);
      try {
        await verifyOtp(email, code);
        setStep('email');
        setCode('');
        setNotice(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid or expired code.');
      } finally {
        setBusy(false);
      }
    };

    const handleGoogle = async () => {
      setBusy(true);
      setError(null);
      try {
        await signInGoogle();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
        setBusy(false);
      }
    };

    return (
      <div className="acct-guest-grid" data-testid="hub-account-guest">
        <section className="acct-pass-card">
          <div>
            <span className="bento-kicker acct-pass-kicker">Cloud Driver Pass</span>
            <h3 className="acct-pass-title">Own The Night</h3>
            <div className="jd-lightbar-line auth-lightbar-left" aria-hidden="true" />
            <p className="acct-pass-desc">
              Keep your local guest progress and unlock cross-device cloud sync, verified awards,
              and community rankings.
            </p>
          </div>
          <ul className="acct-benefits">
            <li>Sync drives, crests &amp; car paint across devices</li>
            <li>Compete on All-Time &amp; 30-Day boards</li>
            <li>Email &amp; real account name are never shown publicly</li>
          </ul>
          <div className="acct-privacy-foot">
            <ShieldIcon size={13} />
            <span>
              Local progress ({formatDistanceKm(records.totalDistanceMeters)}) merges on sign-in
            </span>
          </div>
        </section>

        <section className="acct-form-card">
          {!configured && (
            <div className="auth-notice">
              Cloud sync is not configured for this build yet. Progress is saved locally.
            </div>
          )}
          {error && <div className="auth-error">{error}</div>}
          {notice && <div className="auth-notice">{notice}</div>}

          {step === 'email' ? (
            <>
              <div className="hub-seg" role="tablist" aria-label="Sign in or create account">
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isSignup}
                  className={`hub-seg-btn${!isSignup ? ' is-active' : ''}`}
                  onClick={() => {
                    setAuthMode('signin');
                    setError(null);
                    setNotice(null);
                  }}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isSignup}
                  className={`hub-seg-btn${isSignup ? ' is-active' : ''}`}
                  onClick={() => {
                    setAuthMode('signup');
                    setError(null);
                    setNotice(null);
                  }}
                >
                  Create Account
                </button>
              </div>

              <form className="auth-form" onSubmit={(e) => void handleSend(e)}>
                <label className="auth-field">
                  <span className="bento-kicker">Email Address</span>
                  <input
                    type="email"
                    required
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={busy || !configured}
                    data-testid="hub-login-email"
                  />
                </label>
                <button
                  type="submit"
                  className="auth-btn-accent auth-btn-full"
                  disabled={busy || !configured}
                  data-testid="hub-login-send"
                >
                  {busy ? 'Sending…' : isSignup ? 'Verify Email' : 'Send 6-Digit Code'}
                </button>
              </form>

              <div className="auth-divider"><span>or</span></div>

              <button
                type="button"
                className="auth-btn-ghost auth-btn-full acct-google-btn"
                onClick={() => void handleGoogle()}
                disabled={busy || !configured}
                data-testid="hub-login-google"
              >
                <GoogleIcon size={14} />
                <span>{isSignup ? 'Sign Up with Google' : 'Continue with Google'}</span>
              </button>
            </>
          ) : (
            <form className="auth-form" onSubmit={(e) => void handleVerify(e)}>
              <div className="acct-otp-head">
                <span className="bento-kicker">6-Digit Code</span>
                <p>Enter the verification code sent to {email}.</p>
              </div>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                placeholder="••••••"
                className="auth-otp-input"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                disabled={busy}
                autoFocus
              />
              <div className="auth-row">
                <button
                  type="button"
                  className="auth-btn-ghost"
                  onClick={() => {
                    setStep('email');
                    setError(null);
                    setNotice(null);
                  }}
                  disabled={busy}
                >
                  Back
                </button>
                <button
                  type="submit"
                  className="auth-btn-accent"
                  disabled={busy || code.length < 6}
                >
                  {busy ? 'Verifying…' : 'Verify'}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    );
  }

  // ---- SIGNED-IN VIEW ----
  const displayLabel = nickname
    ? getSafeDisplayNickname(nickname, true)
    : anonTag
      ? `Driver #${anonTag}`
      : getSafeDisplayNickname(null, true);
  const equippedTitleLabel =
    equipped.titleId !== 'none' ? DRIVER_TITLE_MAP[equipped.titleId]?.label : null;
  const masked = maskEmail(user.email);
  const activePaintHex = PLAYER_CAR_COLOR_MAP[playerCarColor].swatchHex;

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

  const syncDotClass =
    accountState === 'offline_authenticated' || syncStatus.state === 'offline'
      ? 'account-dot-offline'
      : syncStatus.state === 'syncing'
        ? 'account-dot-syncing'
        : syncStatus.state === 'error'
          ? 'account-dot-error'
          : 'account-dot-synced';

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

  return (
    <div className="acct-signed-grid" data-testid="hub-account-signed-in">
      <section className={`acct-id-card ${getEmblemPlateClass(equipped.emblemId)}`}>
        <div className="acct-id-top">
          <EmblemCrest
            emblemId={equipped.emblemId}
            initial={displayLabel}
            size={56}
            paintHex={activePaintHex}
          />
          <div className="acct-id-meta">
            <span className="bento-kicker">Driver Profile</span>
            {!nickEditing ? (
              <div className="auth-name-row">
                <h3 className="acct-display-name">{displayLabel}</h3>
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
                >
                  <PenIcon size={12} />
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
                  autoFocus
                />
                <button
                  type="submit"
                  className="auth-btn-accent auth-btn-sm"
                  disabled={busy || nickAvailability === 'taken' || nickAvailability === 'checking'}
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
              <span className="stats-hero-title" style={{ marginTop: 0 }}>
                {equippedTitleLabel}
              </span>
            )}
            {masked && <span className="auth-masked-email">{masked}</span>}
          </div>
        </div>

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
            <span>Awards</span>
            <strong>
              {awardsSummary.standardUnlocked + awardsSummary.hiddenUnlocked}/
              {awardsSummary.standardTotal + awardsSummary.hiddenTotal}
            </strong>
          </div>
        </div>
      </section>

      <section className="acct-controls-card">
        <div className="auth-surface-row">
          <div className="acct-row-copy">
            <span className="auth-sync-state">
              <span className={`account-dot ${syncDotClass}`} aria-hidden="true" />
              <strong>{stateLabel}</strong>
            </span>
            <span className="auth-sync-time">{formatSyncTime(syncStatus.lastSyncedAt)}</span>
          </div>
          <button
            type="button"
            className="auth-btn-ghost auth-btn-sm acct-sync-btn"
            onClick={() => void syncNow()}
            disabled={busy || syncStatus.state === 'syncing'}
          >
            <SyncIcon size={12} /> Sync Now
          </button>
        </div>

        <div className="auth-surface-row">
          <div className="acct-row-copy">
            <span className="auth-sync-state">
              <EyeIcon size={13} />
              <strong>Ranking Visibility</strong>
            </span>
            <span className="auth-sync-time">
              {showOnLeaderboard ? 'Visible with safe nickname' : 'Hidden from public boards'}
            </span>
          </div>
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
          >
            {showOnLeaderboard ? 'Public' : 'Private'}
          </button>
        </div>

        {(error || syncStatus.lastError) && (
          <div className="auth-error">{error || syncStatus.lastError}</div>
        )}

        {!confirmDelete ? (
          <div className="acct-actions-foot">
            <button
              type="button"
              className="auth-btn-ghost auth-btn-sm"
              onClick={() => void signOut()}
              disabled={busy}
            >
              Sign Out
            </button>
            <button
              type="button"
              className="auth-btn-danger-ghost auth-btn-sm"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
            >
              Delete Account
            </button>
          </div>
        ) : (
          <div className="auth-delete-box">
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
              >
                {busy ? 'Deleting…' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
