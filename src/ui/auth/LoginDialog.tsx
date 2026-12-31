import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { CloseIcon } from '../Icons.tsx';

export function LoginDialog() {
  const {
    loginOpen,
    closeLogin,
    openCreateAccount,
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

  if (!loginOpen) {
    return null;
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await sendOtp(email, false);
      setStep('code');
      setNotice('Check your email for your 6-digit sign-in code.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send sign-in code.');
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
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      setBusy(false);
    }
  };

  return (
    <div
      className="auth-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Sign in"
      data-testid="login-dialog"
    >
      <div className="bento-tile auth-card auth-poster-card">
        <button
          type="button"
          className="setup-close-btn auth-close-corner"
          onClick={closeLogin}
          aria-label="Close"
        >
          <CloseIcon size={15} />
        </button>

        <header className="auth-poster-head">
          <span className="bento-kicker auth-poster-kicker">Welcome Back</span>
          <h2 className="auth-poster-title">Sign In</h2>
          <div className="jd-lightbar-line auth-lightbar" aria-hidden="true" />
          <p className="auth-sub auth-sub-center">
            Sync your drives, awards, and settings across devices.
          </p>
        </header>

        {!configured && (
          <div className="auth-notice" data-testid="auth-unconfigured-notice">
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
                data-testid="login-email-input"
              />
            </label>
            <button
              type="submit"
              className="auth-btn-accent auth-btn-full"
              disabled={busy || !configured}
              data-testid="login-send-otp"
            >
              {busy ? 'Sending…' : 'Send Code'}
            </button>
          </form>
        ) : (
          <form className="auth-form" onSubmit={(e) => void handleVerify(e)}>
            <label className="auth-field">
              <span className="bento-kicker">6-Digit Code</span>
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
                data-testid="login-otp-input"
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
                data-testid="login-verify-otp"
              >
                {busy ? 'Verifying…' : 'Verify'}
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
          data-testid="login-google-btn"
        >
          Continue with Google
        </button>

        <div className="auth-switch-row">
          <span>New driver?</span>
          <button
            type="button"
            className="auth-switch-link"
            onClick={() => {
              setError(null);
              setNotice(null);
              setStep('email');
              openCreateAccount();
            }}
            data-testid="login-to-create-account"
          >
            Create Account
          </button>
        </div>

        <button type="button" className="auth-link-dismiss" onClick={closeLogin}>
          Continue as Guest
        </button>
      </div>
    </div>
  );
}
