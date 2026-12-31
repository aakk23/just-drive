import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { CloseIcon } from '../Icons.tsx';

export function LoginDialog() {
  const { loginOpen, closeLogin, configured, sendOtp, verifyOtp, signInGoogle } = useAuth();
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
      await sendOtp(email);
      setStep('code');
      setNotice('Check your email for the 6-digit code or magic link.');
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
    <div className="auth-backdrop" role="dialog" aria-modal="true" aria-label="Sign in" data-testid="login-dialog">
      <div className="auth-card">
        <div className="auth-head">
          <div>
            <h2 className="auth-title">Sync Your Drives</h2>
            <p className="auth-sub">Play as a guest anytime, or sign in to back up progress across devices.</p>
          </div>
          <button type="button" className="setup-close-btn" onClick={closeLogin} aria-label="Close">
            <CloseIcon size={15} />
          </button>
        </div>

        {!configured && (
          <div className="auth-notice" data-testid="auth-unconfigured-notice">
            Cloud sync is not configured for this build yet. Your progress is saved locally in this browser.
          </div>
        )}

        {error && <div className="auth-error">{error}</div>}
        {notice && <div className="auth-notice">{notice}</div>}

        {step === 'email' ? (
          <form className="auth-form" onSubmit={(e) => void handleSend(e)}>
            <label className="auth-field">
              <span>Email</span>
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
              className="auth-btn-primary"
              disabled={busy || !configured}
              data-testid="login-send-otp"
            >
              {busy ? 'Sending…' : 'Send Email Code'}
            </button>
          </form>
        ) : (
          <form className="auth-form" onSubmit={(e) => void handleVerify(e)}>
            <label className="auth-field">
              <span>6-digit code sent to {email}</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                disabled={busy}
                data-testid="login-otp-input"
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
                Change Email
              </button>
              <button
                type="submit"
                className="auth-btn-primary"
                disabled={busy || code.length < 6}
                data-testid="login-verify-otp"
              >
                {busy ? 'Verifying…' : 'Verify Code'}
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

        <button type="button" className="auth-link-dismiss" onClick={closeLogin}>
          Continue as Guest
        </button>
      </div>
    </div>
  );
}
