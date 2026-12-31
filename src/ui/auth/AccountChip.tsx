import { useAuth } from '../../auth/AuthProvider.tsx';
import { getSafeDisplayNickname } from '../../progress/nickname.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { PLAYER_CAR_COLOR_MAP } from '../../vehicle/vehicleColors.ts';
import { EmblemCrest } from '../EmblemCrest.tsx';

export function AccountChip() {
  const { accountState, syncStatus } = useAuth();
  const nickname = useGameStore((s) => s.nickname);
  const equipped = useGameStore((s) => s.equippedCosmetics);
  const playerCarColor = useGameStore((s) => s.playerCarColor);
  const unreadAwardsCount = useGameStore((s) => s.unreadAwardsCount);
  const openStatsTab = useGameStore((s) => s.openStatsTab);

  const isSignedIn = accountState === 'authenticated' || accountState === 'offline_authenticated';
  // Never expose real OAuth name or email address in the HUD/Start Menu.
  const label = getSafeDisplayNickname(nickname, isSignedIn);
  const activePaintHex = PLAYER_CAR_COLOR_MAP[playerCarColor].swatchHex;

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
      className="poster-pill account-chip account-chip-hub"
      onClick={() => openStatsTab(isSignedIn ? 'overview' : 'account')}
      data-testid="account-chip"
      title={isSignedIn ? 'Open Driver Hub' : 'Sign in to sync progress'}
    >
      <EmblemCrest
        emblemId={isSignedIn ? equipped.emblemId : 'standard'}
        initial={label}
        size={22}
        paintHex={isSignedIn ? activePaintHex : null}
      />
      <span className="account-chip-label">{label}</span>
      <span className={`account-dot ${dotClass}`} aria-hidden="true" />
      {unreadAwardsCount > 0 && (
        <span className="poster-stats-dot" aria-label={`${unreadAwardsCount} new awards`} />
      )}
    </button>
  );
}
