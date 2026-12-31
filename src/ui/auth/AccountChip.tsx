import { useAuth } from '../../auth/AuthProvider.tsx';
import { getSafeDisplayNickname } from '../../progress/nickname.ts';
import { useGameStore } from '../../state/gameStore.ts';

export function AccountChip() {
  const { accountState, syncStatus, openLogin, openAccountMenu } = useAuth();
  const nickname = useGameStore((s) => s.nickname);

  const isSignedIn = accountState === 'authenticated' || accountState === 'offline_authenticated';
  // Never expose real OAuth name or email address in the HUD/Start Menu.
  const label = getSafeDisplayNickname(nickname, isSignedIn);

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
