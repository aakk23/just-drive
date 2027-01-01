import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { MAX_NICKNAME_LEN, validateNickname } from '../../progress/nickname.ts';
import { useNicknameAvailability } from './useNicknameAvailability.ts';

/**
 * Mandatory post-auth profile onboarding HUD.
 * Blocks dismissal until the driver chooses:
 *  1. A validated public-safe nickname (2–20 chars, no email/`@`).
 *  2. Explicit profile visibility (`Public` or `Private`, no silent default).
 *  3. Explicit consent checkbox for cloud storage & chosen visibility.
 */
export function ProfileSetupDialog() {
  const { onboardingOpen, user, completeOnboarding, signOut } = useAuth();
  const [nickname, setNickname] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private' | null>(null);
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const availability = useNicknameAvailability(nickname, {
    active: Boolean(onboardingOpen && user),
  });

  if (!onboardingOpen || !user) {
    return null;
  }

  const nickCheck = nickname.trim().length > 0 ? validateNickname(nickname) : null;
  const canSubmit =
    Boolean(nickCheck?.valid) &&
    availability !== 'taken' &&
    availability !== 'checking' &&
    visibility !== null &&
    consented &&
    !busy;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateNickname(nickname);
    if (!check.valid) {
      setError(check.error || 'Enter a valid nickname.');
      return;
    }
    if (visibility === null) {
      setError('Please select Public or Private profile status.');
      return;
    }
    if (!consented) {
      setError('Please confirm consent to continue.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await completeOnboarding(check.cleaned, visibility === 'public');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Complete profile setup"
      data-testid="profile-setup-dialog"
    >
      <div className="bento-tile auth-card auth-poster-card auth-onboarding-card">
        <header className="auth-poster-head">
          <span className="bento-kicker auth-poster-kicker">Required Setup</span>
          <h2 className="auth-poster-title">Driver Profile</h2>
          <div className="jd-lightbar-line auth-lightbar" aria-hidden="true" />
          <p className="auth-sub auth-sub-center">
            Set your in-game identity, privacy status, and consent before continuing.
          </p>
        </header>

        {error && <div className="auth-error">{error}</div>}

        <form className="auth-form" onSubmit={(e) => void handleSubmit(e)}>
          <label className="auth-field">
            <div className="auth-field-head">
              <span className="bento-kicker">Nickname *</span>
              <span className="auth-char-count">
                {nickname.trim().length}/{MAX_NICKNAME_LEN}
              </span>
            </div>
            <input
              type="text"
              required
              maxLength={MAX_NICKNAME_LEN}
              placeholder="e.g. NightRider"
              value={nickname}
              onChange={(e) => {
                setNickname(e.target.value);
                setError(null);
              }}
              disabled={busy}
              data-testid="onboarding-nickname-input"
              autoFocus
            />
            {nickCheck && !nickCheck.valid && (
              <span className="auth-inline-hint">{nickCheck.error}</span>
            )}
            {nickCheck?.valid && availability === 'checking' && (
              <span className="auth-inline-hint is-muted">Checking availability…</span>
            )}
            {nickCheck?.valid && availability === 'available' && (
              <span className="auth-inline-hint is-ok">Nickname available</span>
            )}
            {nickCheck?.valid && availability === 'taken' && (
              <span className="auth-inline-hint" role="alert">
                This nickname already exists. Please choose another one.
              </span>
            )}
          </label>

          <div className="auth-field">
            <span className="bento-kicker">Profile Status *</span>
            <div
              className="auth-visibility-grid"
              role="radiogroup"
              aria-label="Profile visibility"
            >
              <button
                type="button"
                role="radio"
                aria-checked={visibility === 'public'}
                className={`auth-vis-card${visibility === 'public' ? ' is-active' : ''}`}
                onClick={() => {
                  setVisibility('public');
                  setError(null);
                }}
                disabled={busy}
                data-testid="onboarding-status-public"
              >
                <strong>Public</strong>
                <span>Shown on community rankings using your safe nickname.</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={visibility === 'private'}
                className={`auth-vis-card${visibility === 'private' ? ' is-active' : ''}`}
                onClick={() => {
                  setVisibility('private');
                  setError(null);
                }}
                disabled={busy}
                data-testid="onboarding-status-private"
              >
                <strong>Private</strong>
                <span>Hidden from rankings. Cloud backup &amp; awards still sync.</span>
              </button>
            </div>
          </div>

          <label className="auth-consent-box">
            <input
              type="checkbox"
              checked={consented}
              onChange={(e) => {
                setConsented(e.target.checked);
                setError(null);
              }}
              disabled={busy}
              data-testid="onboarding-consent-check"
            />
            <span>
              I agree to store my driving progress, settings, awards, and nickname for cloud sync,
              and understand my email and real account name are never shown publicly. You can change
              visibility or delete your account anytime.
            </span>
          </label>

          <button
            type="submit"
            className="auth-btn-accent auth-btn-full"
            disabled={!canSubmit}
            data-testid="onboarding-submit"
          >
            {busy ? 'Saving…' : 'Complete Setup'}
          </button>
        </form>

        <button
          type="button"
          className="auth-link-dismiss"
          onClick={() => void signOut()}
          disabled={busy}
          data-testid="onboarding-sign-out"
        >
          Sign Out
        </button>
      </div>
    </div>
  );
}
