import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { CloseIcon } from '../Icons.tsx';

/**
 * Dedicated Create Account HUD separated from Sign In.
 * After verifying email (or continuing via Google), new accounts always pass through
 * the mandatory ProfileSetupDialog (nickname, Public/Private status, consent).
 */
export function CreateAccountDialog() {
  const {
    createAccountOpen,
    closeCreateAccount,
    openLogin,
    configured,
    sendOtp,
    verifyOtp,
    signInGoogle,
  } = useAuth();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!createAccountOpen) {
    return null;
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await sendOtp(email, true);
      setStep('code');
      setNotice('We sent a 6-digit verification code to your email.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send verification code.');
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
      setError(err instanceof Error ? err.message : 'Google sign-up failed.');
      setBusy(false);
    }
  };

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Create account"
      data-testid="create-account-dialog"
    >
      <div className="bento-tile auth-card auth-poster-card">
        <button
          type="button"
          className="setup-close-btn auth-close-corner"
          onClick={closeCreateAccount}
          aria-label="Close"
        >
          <CloseIcon size={15} />
        </button>

        <header className="auth-poster-head">
          <span className="bento-kicker auth-poster-kicker">New Driver</span>
          <h2 className="auth-poster-title auth-title-compact">Create Account</h2>
          <div className="jd-lightbar-line auth-lightbar" aria-hidden="true" />
          <p className="auth-sub auth-sub-center">
            Verify your email first, then choose your nickname, profile visibility, and consent.
          </p>
        </header>

        {!configured && (
          <div className="auth-notice" data-testid="signup-unconfigured-notice">
            Cloud sync is not configured for this build yet. Progress is saved locally.
          </div>
        )}

        {error && <div className="auth-error">{error}</div>}
        {notice && <div className="auth-notice">{notice}</div>}

        {step === 'email' ? (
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
                data-testid="signup-email-input"
              />
            </label>
            <button
              type="submit"
              className="auth-btn-accent auth-btn-full"
              disabled={busy || !configured}
              data-testid="signup-send-otp"
            >
              {busy ? 'Sending…' : 'Verify Email'}
            </button>
          </form>
        ) : (
          <form className="auth-form" onSubmit={(e) => void handleVerify(e)}>
            <label className="auth-field">
              <span className="bento-kicker">6-Digit Verification Code</span>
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
                data-testid="signup-otp-input"
                autoFocus
              />
            </label>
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
                data-testid="signup-verify-otp"
              >
                {busy ? 'Verifying…' : 'Continue'}
              </button>
            </div>
          </form>
        )}

        <div className="auth-divider"><span>or</span></div>

        <button
          type="button"
          className="auth-btn-ghost auth-btn-full"
          onClick={() => void handleGoogle()}
          disabled={busy || !configured}
          data-testid="signup-google-btn"
        >
          Sign up with Google
        </button>

        <p className="auth-visibility-note">
          Your email and real account name are never shown publicly in Just Drive.
        </p>

        <div className="auth-switch-row">
          <span>Already registered?</span>
          <button
            type="button"
            className="auth-switch-link"
            onClick={() => {
              setError(null);
              setNotice(null);
              setStep('email');
              openLogin();
            }}
            data-testid="create-account-to-login"
          >
            Sign In
          </button>
        </div>
      </div>
    </div>
  );
}
