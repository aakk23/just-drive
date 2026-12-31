import { useAuth } from '../../auth/AuthProvider.tsx';

export function AccountChip() {
  const { accountState, user, syncStatus, openLogin, openAccountMenu } = useAuth();

  const isSignedIn = accountState === 'authenticated' || accountState === 'offline_authenticated';
  const label = isSignedIn
    ? user?.displayName || user?.email?.split('@')[0] || 'Account'
    : 'Guest';

  const dotClass = !isSignedIn
    ? 'account-dot-guest'
    : syncStatus.state === 'syncing'
      ? 'account-dot-syncing'
      : syncStatus.state === 'offline' || accountState === 'offline_authenticated'
        ? 'account-dot-offline'
        : syncStatus.state === 'error'
          ? 'account-dot-error'
          : 'account-dot-synced';

  return (
    <button
      type="button"
      className="poster-pill account-chip"
      onClick={isSignedIn ? openAccountMenu : openLogin}
      data-testid="account-chip"
      title={isSignedIn ? 'Account & cloud sync' : 'Sign in to sync progress'}
    >
      <span className={`account-dot ${dotClass}`} aria-hidden="true" />
      <span className="account-chip-label">{label}</span>
    </button>
  );
}
